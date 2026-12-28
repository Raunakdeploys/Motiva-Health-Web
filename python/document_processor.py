#!/usr/bin/env python3
"""
MOTIVA Python 3 Document Processing & Clinical Text Analysis Helper.

Stdlib-only helper invoked by Node.js via execFile (stdin JSON -> stdout JSON).
Zero shell interpolation, bounded input sizes, deterministic output.

Commands (passed as JSON {"action": ..., ...} on stdin):
  - "health": returns runtime metadata.
  - "analyze_text": normalizes clinical text, classifies IMRaD sections,
    splits sentences safely, extracts quantitative metrics, DOI/PMID/PMCID,
    and flags caveat / hedging language cues.
  - "extract_pdf": best-effort pure-Python text stream extractor for
    non-scanned PDFs (FlateDecode streams + literal/hex PDF strings).
"""

import base64
import json
import re
import sys
import zlib
from typing import Any, Dict, List, Tuple

MAX_TEXT_CHARS = 500_000
MAX_PDF_BYTES = 20 * 1024 * 1024

SECTION_PATTERNS: List[Tuple[str, re.Pattern]] = [
    ("Abstract", re.compile(r"^\s*(?:structured\s+)?abstract\b|^\s*summary\b", re.I)),
    ("Introduction", re.compile(r"^\s*(?:\d+\.?\s*)?(?:introduction|background)\b", re.I)),
    ("Methods", re.compile(r"^\s*(?:\d+\.?\s*)?(?:materials?\s+and\s+)?methods?|methodology|study\s+design|participants?\b", re.I)),
    ("Results", re.compile(r"^\s*(?:\d+\.?\s*)?(?:results?|findings?|outcomes?)\b", re.I)),
    ("Discussion", re.compile(r"^\s*(?:\d+\.?\s*)?discussion\b", re.I)),
    ("Limitations", re.compile(r"^\s*(?:\d+\.?\s*)?(?:strengths?\s+and\s+)?limitations?\b", re.I)),
    ("Conclusion", re.compile(r"^\s*(?:\d+\.?\s*)?conclusions?|implications?\b", re.I)),
    ("References", re.compile(r"^\s*(?:references|bibliography|acknowledg(?:e)?ments|funding)\b", re.I)),
]

ABBREVIATIONS = (
    "Dr.", "Mr.", "Mrs.", "Ms.", "Prof.", "Fig.", "Tab.", "Eq.", "No.",
    "Vol.", "vs.", "e.g.", "i.e.", "et al.", "cf.", "approx.", "St.", "Ref.",
)

DOI_RE = re.compile(r"\b10\.\d{4,9}/[-._;()/:A-Z0-9]+\b", re.I)
PMID_RE = re.compile(r"\bPMID[:\s]*(\d{6,9})\b", re.I)
PMCID_RE = re.compile(r"\b(PMC\d{6,9})\b", re.I)

METRIC_PATTERNS = [
    ("percentage", re.compile(r"(?:[+-−]?\d+(?:\.\d+)?)\s*%")),
    ("p_value", re.compile(r"\bp\s*[<=>≤≥]\s*0?\.\d+", re.I)),
    ("confidence_interval", re.compile(r"95%\s*CI[:\s,]*\(?[+-−]?\d+(?:\.\d+)?\s*(?:to|,|–|-)\s*[+-−]?\d+(?:\.\d+)?\)?", re.I)),
    ("sample_size", re.compile(r"\bn\s*=\s*[\d,]{1,8}\b", re.I)),
    ("unit_value", re.compile(r"\b\d+(?:\.\d+)?\s*(?:kg|g/kg|mg/dL|mmol/L|kcal(?:/day)?|weeks?|months?|years?)\b", re.I)),
]

CAVEAT_CUES = [
    "limitation", "limited by", "observational", "association", "associated with",
    "correlation", "not establish", "cannot conclude", "may", "might", "could",
    "short-term", "small sample", "further research", "needed", "uncertain",
    "conflicting", "post hoc", "subgroup", "exploratory", "heterogeneity",
    "funding", "conflict of interest", "generalizab",
]

STUDY_DESIGN_PATTERNS: List[Tuple[str, re.Pattern]] = [
    ("Meta-analysis / Systematic Review", re.compile(r"\b(meta-analysis|systematic review|PRISMA)\b", re.I)),
    ("Randomized Controlled Trial", re.compile(r"\b(randomized|randomised|double-blind|placebo-controlled|RCT)\b", re.I)),
    ("Cohort Study", re.compile(r"\b(prospective cohort|retrospective cohort|longitudinal cohort)\b", re.I)),
    ("Cross-sectional Study", re.compile(r"\bcross-sectional\b", re.I)),
    ("Case-control Study", re.compile(r"\bcase-control\b", re.I)),
    ("Clinical Guideline / Consensus", re.compile(r"\b(guideline|consensus statement|position statement)\b", re.I)),
]


def classify_section(line: str, current: str) -> str:
    stripped = line.strip()
    if not stripped or len(stripped) > 80:
        return current
    for label, pattern in SECTION_PATTERNS:
        if pattern.search(stripped):
            return label
    return current


def split_sentences(text: str) -> List[str]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    sentinel = "\x00"
    protected = clean
    for abbr in ABBREVIATIONS:
        protected = re.sub(re.escape(abbr), abbr.replace(".", sentinel), protected, flags=re.I)
    # Protect decimal numbers (e.g. 39.2%, 0.05)
    protected = re.sub(r"(\d)\.(\d)", rf"\1{sentinel}\2", protected)
    raw = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9(\"'\[])", protected)
    return [s.replace(sentinel, ".").strip() for s in raw if len(s.strip()) >= 12]


def extract_metrics(text: str) -> List[Dict[str, str]]:
    found: List[Dict[str, str]] = []
    seen = set()
    for kind, pattern in METRIC_PATTERNS:
        for match in pattern.finditer(text):
            val = match.group(0).strip()
            key = (kind, val.lower())
            if key in seen:
                continue
            seen.add(key)
            found.append({"type": kind, "value": val})
            if len(found) >= 40:
                return found
    return found


def detect_study_design(text: str) -> str:
    for label, pattern in STUDY_DESIGN_PATTERNS:
        if pattern.search(text):
            return label
    return "Unspecified / Review"


def analyze_text(payload: Dict[str, Any]) -> Dict[str, Any]:
    raw_text = str(payload.get("text") or "")[:MAX_TEXT_CHARS]
    max_sentences = min(int(payload.get("maxSentences") or 20), 60)

    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    sections: Dict[str, List[str]] = {}
    current_section = "Body"
    for line in lines:
        detected = classify_section(line, current_section)
        if detected != current_section:
            current_section = detected
            continue
        sections.setdefault(current_section, []).append(line)

    sentences = split_sentences(raw_text)
    lower_text = raw_text.lower()
    caveat_hits = [cue for cue in CAVEAT_CUES if cue in lower_text]

    dois = list(dict.fromkeys(m.group(0).rstrip(".,;)") for m in DOI_RE.finditer(raw_text)))[:10]
    pmids = list(dict.fromkeys(m.group(1) for m in PMID_RE.finditer(raw_text)))[:10]
    pmcids = list(dict.fromkeys(m.group(1).upper() for m in PMCID_RE.finditer(raw_text)))[:10]

    # Rank candidate factual passages (favor Results/Abstract/Limitations with metrics)
    candidates: List[Dict[str, Any]] = []
    for section_name, sec_lines in sections.items():
        if section_name == "References":
            continue
        sec_text = " ".join(sec_lines)
        for sent in split_sentences(sec_text):
            if len(sent) < 40 or len(sent) > 520:
                continue
            metrics = extract_metrics(sent)
            has_caveat = any(c in sent.lower() for c in CAVEAT_CUES)
            score = len(metrics) * 3
            if section_name in ("Results", "Abstract", "Conclusion"):
                score += 2
            if section_name == "Limitations" or has_caveat:
                score += 1
            if score > 0:
                candidates.append({
                    "section": section_name,
                    "text": sent,
                    "score": score,
                    "metrics": metrics,
                    "hasCaveatCue": has_caveat,
                })

    candidates.sort(key=lambda item: item["score"], reverse=True)
    top_passages = candidates[:max_sentences]

    return {
        "ok": True,
        "engine": "python3-stdlib",
        "pythonVersion": sys.version.split()[0],
        "wordCount": len(raw_text.split()),
        "sentenceCount": len(sentences),
        "sectionsFound": list(sections.keys()),
        "studyDesignHint": detect_study_design(raw_text[:8000]),
        "identifiers": {
            "dois": dois,
            "pmids": pmids,
            "pmcids": pmcids,
        },
        "metrics": extract_metrics(raw_text),
        "caveatCues": caveat_hits,
        "topPassages": top_passages,
    }


def _decode_pdf_literal(raw: bytes) -> str:
    out = bytearray()
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == ord("\\") and i + 1 < n:
            nxt = raw[i + 1]
            if nxt in (ord("("), ord(")"), ord("\\")):
                out.append(nxt)
                i += 2
            elif nxt == ord("n"):
                out.append(10)
                i += 2
            elif nxt == ord("r"):
                out.append(13)
                i += 2
            elif nxt == ord("t"):
                out.append(9)
                i += 2
            elif 48 <= nxt <= 55:
                oct_digits = raw[i + 1:i + 4]
                m = re.match(rb"[0-7]{1,3}", oct_digits)
                if m:
                    out.append(int(m.group(0), 8) & 0xFF)
                    i += 1 + len(m.group(0))
                else:
                    i += 2
            else:
                out.append(nxt)
                i += 2
        else:
            out.append(ch)
            i += 1
    try:
        return out.decode("utf-8")
    except UnicodeDecodeError:
        return out.decode("latin-1", errors="ignore")


def _extract_strings_from_stream(data: bytes) -> List[str]:
    pieces: List[str] = []
    # Match literal strings inside TJ/Tj text operators
    for m in re.finditer(rb"\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|\"|\])", data):
        text = _decode_pdf_literal(m.group(1)).strip()
        if text:
            pieces.append(text)
    if not pieces:
        for m in re.finditer(rb"\(((?:\\.|[^\\()])*)\)", data):
            text = _decode_pdf_literal(m.group(1)).strip()
            if len(text) >= 2 and re.search(r"[A-Za-z0-9]", text):
                pieces.append(text)
    return pieces


def extract_pdf(payload: Dict[str, Any]) -> Dict[str, Any]:
    file_b64 = str(payload.get("fileBase64") or "")
    if not file_b64:
        return {"ok": False, "error": "Missing fileBase64 payload."}
    try:
        pdf_bytes = base64.b64decode(file_b64, validate=False)
    except Exception:
        return {"ok": False, "error": "Invalid base64 encoding."}

    if len(pdf_bytes) > MAX_PDF_BYTES:
        return {"ok": False, "error": "PDF exceeds 20 MB Python fallback limit."}
    if not pdf_bytes.startswith(b"%PDF-"):
        return {"ok": False, "error": "Input is not a valid PDF document."}

    extracted_chunks: List[str] = []
    stream_count = 0
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.S):
        stream_count += 1
        raw_stream = match.group(1)
        if len(raw_stream) > 2_000_000:
            continue
        decoded = None
        try:
            decoded = zlib.decompress(raw_stream)
        except Exception:
            decoded = raw_stream
        if b"BT" in decoded or b"Tj" in decoded or b"TJ" in decoded:
            strings = _extract_strings_from_stream(decoded)
            if strings:
                extracted_chunks.append(" ".join(strings))
        if sum(len(c) for c in extracted_chunks) >= MAX_TEXT_CHARS:
            break

    full_text = "\n\n".join(extracted_chunks)[:MAX_TEXT_CHARS].strip()
    # Filter obvious binary garbage ratios
    printable_ratio = (
        sum(1 for c in full_text if c.isprintable() or c in "\n\r\t") / max(len(full_text), 1)
    )
    if len(full_text) < 40 or printable_ratio < 0.85:
        return {
            "ok": False,
            "engine": "python3-stdlib",
            "streamCount": stream_count,
            "error": "No readable text layer extracted. Upload a text-based PDF or configure GEMINI_API_KEY for OCR.",
        }

    analysis = analyze_text({"text": full_text, "maxSentences": payload.get("maxSentences", 20)})
    analysis["streamCount"] = stream_count
    analysis["text"] = full_text
    return analysis


def main() -> int:
    raw_in = sys.stdin.read(30 * 1024 * 1024)
    if not raw_in.strip():
        sys.stdout.write(json.dumps({"ok": False, "error": "Empty stdin payload."}))
        return 1
    try:
        payload = json.loads(raw_in)
    except json.JSONDecodeError as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": f"Invalid JSON: {exc}"}))
        return 1

    action = str(payload.get("action") or "analyze_text")
    if action == "health":
        result = {"ok": True, "engine": "python3-stdlib", "pythonVersion": sys.version.split()[0]}
    elif action == "analyze_text":
        result = analyze_text(payload)
    elif action == "extract_pdf":
        result = extract_pdf(payload)
    else:
        result = {"ok": False, "error": f"Unknown action: {action}"}

    sys.stdout.write(json.dumps(result))
    return 0 if result.get("ok") else 0


if __name__ == "__main__":
    raise SystemExit(main())
