import { lookup } from "node:dns/promises";
import { request } from "node:https";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

const MAX_REDIRECTS = 3;
const DEFAULT_PORT = 443;
const USER_AGENT = "BUDDY/0.7 (+https://github.com/sudomarc/Buddy)";

export interface WebFetchOptions {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  signal?: AbortSignal;
}

export interface WebFetchResult {
  type: "web";
  url: string;
  status: number;
  contentType: string;
  content: string;
  bytes: number;
  truncated: boolean;
}

interface ResolvedTarget {
  address: string;
  family: 4 | 6;
}

function isIpv4Private(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a = 0, b = 0] = parts;
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && parts[2] === 100)
    || (a === 203 && b === 0 && parts[2] === 113)
    || a >= 224;
}

function parseIpv6Hextets(address: string): number[] | undefined {
  const normalized = address.toLowerCase().split("%")[0] ?? address.toLowerCase();
  const halves = normalized.split("::");
  if (halves.length > 2) return undefined;
  const toHextets = (part: string): string[] => {
    if (part === "") return [];
    const pieces = part.split(":");
    const last = pieces.at(-1);
    if (last !== undefined && last.includes(".")) {
      if (!isIP(last)) return [];
      const octets = last.split(".").map(Number);
      const [a = 0, b = 0, c = 0, d = 0] = octets;
      pieces.splice(-1, 1, ((a << 8) | b).toString(16), ((c << 8) | d).toString(16));
    }
    return pieces;
  };
  const head = toHextets(halves[0] ?? "");
  const tail = halves.length === 2 ? toHextets(halves[1] ?? "") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return undefined;
  if (missing < 0) return undefined;
  const zeros = Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0");
  const all = [...head, ...zeros, ...tail];
  if (all.length !== 8) return undefined;
  const values = all.map((part) => Number.parseInt(part, 16));
  if (values.some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff)) return undefined;
  return values;
}

function isIpv6Private(address: string): boolean {
  const hextets = parseIpv6Hextets(address);
  if (!hextets) return true;
  const [first = 0, second = 0, third = 0, fourth = 0, fifth = 0, sixth = 0, seventh = 0, eighth = 0] = hextets;
  if (hextets.every((value) => value === 0)) return true; // ::
  if (hextets.slice(0, 7).every((value) => value === 0) && eighth === 1) return true; // ::1
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (first === 0x2001 && second === 0x0db8) return true; // documentation
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) addresses.
  if (first === 0 && second === 0 && third === 0 && fourth === 0 && fifth === 0 && (sixth === 0xffff || sixth === 0)) {
    const ipv4 = [seventh >> 8, seventh & 0xff, eighth >> 8, eighth & 0xff].join(".");
    return isIpv4Private(ipv4);
  }
  return false;
}

/** Returns true for loopback, private, link-local, multicast and reserved addresses. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isIpv4Private(address);
  if (family === 6) return isIpv6Private(address);
  return true;
}

/** Validates the URL shape. Host resolution is checked separately. */
export function validateWebUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("web_fetch requires an absolute HTTPS URL.");
  }
  if (url.protocol !== "https:") throw new Error("web_fetch accepts HTTPS URLs only.");
  if (url.username || url.password) throw new Error("web_fetch refuses URLs containing credentials.");
  if (url.port !== "" && url.port !== String(DEFAULT_PORT)) {
    throw new Error("web_fetch only connects to the standard HTTPS port (443).");
  }
  if (!url.hostname) throw new Error("web_fetch requires a hostname.");
  return url;
}

/** Resolves a hostname and refuses if any resolved address is not public. */
export async function resolvePublicHost(hostname: string): Promise<ResolvedTarget> {
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error("web_fetch refuses local, private or reserved addresses.");
    return { address: hostname, family: isIP(hostname) === 6 ? 6 : 4 };
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error("web_fetch could not resolve the hostname.");
  }
  if (records.length === 0) throw new Error("web_fetch could not resolve the hostname.");
  for (const record of records) {
    if (record.family !== 4 && record.family !== 6) throw new Error("web_fetch resolved an unsupported address.");
    if (isPrivateAddress(record.address)) throw new Error("web_fetch refuses local, private or reserved addresses.");
  }
  const first = records[0];
  if (!first) throw new Error("web_fetch could not resolve the hostname.");
  return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

function isTextualContentType(contentType: string): boolean {
  if (contentType.trim() === "") return true;
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mime.startsWith("text/")
    || mime === "application/json"
    || mime === "application/xml"
    || mime === "application/xhtml+xml"
    || mime.endsWith("+json")
    || mime.endsWith("+xml");
}

function httpsGet(
  url: URL,
  target: ResolvedTarget,
  timeoutMs: number,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ status: number; location?: string; contentType: string; content: string; bytes: number; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, value?: { status: number; location?: string; contentType: string; content: string; bytes: number; truncated: boolean }): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else if (value) resolve(value);
    };
    const onAbort = (): void => {
      req.destroy(new Error("web_fetch aborted."));
    };
    const req = request({
      protocol: "https:",
      hostname: url.hostname,
      port: DEFAULT_PORT,
      path: url.pathname + url.search,
      method: "GET",
      headers: {
        accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5",
        "user-agent": USER_AGENT,
      },
      lookup: ((_hostname: string, lookupOptions: unknown, callback: (...args: unknown[]) => void) => {
        const wantsAll = typeof lookupOptions === "object"
          && lookupOptions !== null
          && (lookupOptions as { all?: unknown }).all === true;
        if (wantsAll) callback(null, [{ address: target.address, family: target.family }]);
        else callback(null, target.address, target.family);
      }) as never,
    }, (response: IncomingMessage) => {
      const status = response.statusCode ?? 0;
      const location = typeof response.headers.location === "string" ? response.headers.location : undefined;
      const contentType = typeof response.headers["content-type"] === "string" ? response.headers["content-type"] : "";
      if (status >= 300 && status < 400) {
        response.resume();
        finish(undefined, { status, ...(location === undefined ? {} : { location }), contentType, content: "", bytes: 0, truncated: false });
        return;
      }
      if (status < 200 || status >= 300) {
        response.resume();
        finish(undefined, { status, contentType, content: "", bytes: 0, truncated: false });
        return;
      }
      if (!isTextualContentType(contentType)) {
        response.resume();
        finish(new Error("web_fetch only returns textual content types."));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      let truncated = false;
      response.on("data", (chunk: Buffer) => {
        const remaining = maxBytes - bytes;
        if (chunk.length > remaining) {
          truncated = true;
          if (remaining > 0) {
            chunks.push(chunk.subarray(0, remaining));
            bytes += remaining;
          }
          response.destroy();
          finish(undefined, {
            status,
            contentType,
            content: Buffer.concat(chunks).toString("utf8"),
            bytes,
            truncated,
          });
          return;
        }
        chunks.push(chunk);
        bytes += chunk.length;
      });
      response.on("end", () => {
        finish(undefined, {
          status,
          contentType,
          content: Buffer.concat(chunks).toString("utf8"),
          bytes,
          truncated,
        });
      });
      response.on("error", (error) => finish(error));
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("web_fetch timed out."));
    });
    req.on("error", (error) => finish(error));
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    }
    req.end();
  });
}

/**
 * Fetches a public HTTPS document as text.
 *
 * Redirects are revalidated and DNS is pinned through a custom lookup so a
 * second resolution cannot silently redirect the request to a private host.
 */
export async function fetchWebText(input: string, options: WebFetchOptions): Promise<WebFetchResult> {
  let url = validateWebUrl(input);
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
    const target = await resolvePublicHost(url.hostname);
    const response = await httpsGet(url, target, options.timeoutMs, options.maxBytes, options.signal);
    if (response.location !== undefined && response.status >= 300 && response.status < 400) {
      if (redirect === maxRedirects) throw new Error("web_fetch exceeded the redirect limit.");
      let next: URL;
      try {
        next = new URL(response.location, url);
      } catch {
        throw new Error("web_fetch received an invalid redirect target.");
      }
      url = validateWebUrl(next.toString());
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error("web_fetch received HTTP status " + response.status + ".");
    }
    return {
      type: "web",
      url: url.toString(),
      status: response.status,
      contentType: response.contentType,
      content: response.content,
      bytes: response.bytes,
      truncated: response.truncated,
    };
  }
  throw new Error("web_fetch exceeded the redirect limit.");
}
