const CONTACT = process.env.RESEARCH_CONTACT_EMAIL || 'research@motiva.health';
export const RESEARCH_USER_AGENT = `MOTIVAResearchAnalyst/1.0 (mailto:${CONTACT})`;

interface FetchOptions {
  timeoutMs?: number;
  /** Hard cap on bytes read from the body to protect container memory. */
  maxBytes?: number;
  headers?: Record<string, string>;
  redirect?: RequestRedirect;
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === 'ip6-localhost' ||
    h === 'ip6-loopback' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 literal checks
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  // IPv6 loopback / unique local / link-local
  if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }
  return false;
}

/**
 * Ensures outbound URLs only target public HTTP/HTTPS hosts and never local/private networks.
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError('Invalid external URL.', 400);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new HttpError('Only HTTP and HTTPS external URLs are allowed.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new HttpError('URLs with embedded credentials are not allowed.', 400);
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new HttpError('Requests to private or local network addresses are blocked.', 400);
  }
  return parsed;
}

export async function fetchText(
  url: string,
  options: FetchOptions = {}
): Promise<{ text: string; finalUrl: string; contentType: string }> {
  const safeUrl = assertSafeExternalUrl(url);
  const { timeoutMs = 12_000, maxBytes = 2_000_000, headers = {}, redirect = 'follow' } = options;

  let currentUrl = safeUrl.toString();
  let response: Response | null = null;
  const maxRedirects = 4;

  for (let hops = 0; hops <= maxRedirects; hops++) {
    const validated = assertSafeExternalUrl(currentUrl);
    response = await fetch(validated.toString(), {
      headers: { 'User-Agent': RESEARCH_USER_AGENT, Accept: '*/*', ...headers },
      redirect: redirect === 'manual' ? 'manual' : 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (
      redirect === 'follow' &&
      [301, 302, 303, 307, 308].includes(response.status)
    ) {
      const location = response.headers.get('location');
      if (!location) break;
      currentUrl = new URL(location, validated).toString();
      continue;
    }
    break;
  }

  if (!response) {
    throw new HttpError('No response received from external host.', 502);
  }
  if (!response.ok) {
    throw new HttpError(`HTTP ${response.status} from ${new URL(currentUrl).hostname}`, response.status);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.body) return { text: '', finalUrl: currentUrl, contentType };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (received >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  text += decoder.decode();
  return { text, finalUrl: currentUrl, contentType };
}

export async function fetchJson<T = any>(url: string, options: FetchOptions = {}): Promise<T> {
  const { text } = await fetchText(url, { ...options, headers: { Accept: 'application/json', ...options.headers } });
  return JSON.parse(text) as T;
}

/** Runs async work with a fixed concurrency so parallel fetches never pile up in memory. */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}
