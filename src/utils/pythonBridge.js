import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_SCRIPT_PATH = path.resolve(__dirname, '../../python/document_processor.py');

let cachedPythonInfo = null;

/**
 * Invoke python/document_processor.py safely via execFile + stdin JSON.
 * Never uses a shell string; enforces strict timeout and output buffer bounds.
 */
export function runPythonHelper(payload, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const child = execFile(
      'python3',
      [PYTHON_SCRIPT_PATH],
      {
        timeout: timeoutMs,
        maxBuffer: 12 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            ok: false,
            error: stderr?.trim() || error.message || 'Python helper execution failed.',
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout || '{}');
          resolve(parsed);
        } catch {
          resolve({ ok: false, error: 'Python helper returned invalid JSON.' });
        }
      }
    );

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE if process exits early
      });
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    }
  });
}

export async function getPythonHealth() {
  if (cachedPythonInfo && cachedPythonInfo.ok) return cachedPythonInfo;
  const result = await runPythonHelper({ action: 'health' }, 4_000);
  if (result.ok) cachedPythonInfo = result;
  return result;
}

export function analyzeDocumentWithPython(text, maxSentences = 20) {
  return runPythonHelper({ action: 'analyze_text', text, maxSentences }, 12_000);
}

export function extractPdfWithPython(fileBase64, maxSentences = 20) {
  return runPythonHelper({ action: 'extract_pdf', fileBase64, maxSentences }, 20_000);
}
