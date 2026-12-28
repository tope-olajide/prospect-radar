export interface SafeHttpOptions {
  allowedSchemes: string[];
  maxBytes: number;
  maxRedirects: number;
}

export async function safeFetch(url: URL, options: SafeHttpOptions & { method?: string; headers?: Record<string, string> }): Promise<string> {
  const redirects: string[] = [];
  let current = url;
  for (let i = 0; i <= options.maxRedirects; i++) {
    let response: Response;
    try {
      const res = await fetch(current.toString(), {
        method: options.method ?? "GET",
        headers: options.headers,
        redirect: "manual",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      response = res;
    } catch (err) {
      throw err;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirects.includes(location)) throw new Error("Unsafe redirect");
      redirects.push(location);
      current = new URL(location, current);
      if (options.allowedSchemes.indexOf(current.protocol.replace(":", "")) === -1) {
        throw new Error("Disallowed scheme in redirect");
      }
      continue;
    }
    const text = await response.text();
    if (Buffer.byteLength(text) > options.maxBytes) throw new Error("Response too large");
    return text;
  }
  throw new Error("Too many redirects");
}

export function validateUrl(url: string, allowedSchemes: string[]): URL | null {
  try {
    const u = new URL(url);
    if (allowedSchemes.indexOf(u.protocol.replace(":", "")) === -1) return null;
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return null;
    return u;
  } catch {
    return null;
  }
}
