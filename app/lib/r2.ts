import "server-only";
import { createHash, createHmac } from "node:crypto";

const REGION = "auto";
const SERVICE = "s3";

function config() {
  const endpoint = (process.env.R2_ENDPOINT || "").replace(/\/+$/, "");
  const bucket = (process.env.R2_BUCKET || "").replace(/^\/+|\/+$/g, "");
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || "";
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

export function r2Enabled(): boolean {
  return config() !== null;
}

export function r2PublicUrl(key: string, version?: number | string): string | null {
  const base = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
  if (!base) return null;
  const suffix = version !== undefined && version !== "" ? `?v=${encodeURIComponent(String(version))}` : "";
  return `${base}/${encodeKey(key)}${suffix}`;
}

function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeKey(key: string): string {
  return key.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

function encodeRfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

async function signedFetch(
  method: string,
  path: string,
  opts: {
    query?: Record<string, string>;
    headers?: Record<string, string>;
    body?: Uint8Array | ReadableStream<Uint8Array> | null;
    payloadHash?: string;
  } = {}
): Promise<Response> {
  const cfg = config();
  if (!cfg) throw new Error("R2 is not configured");

  const url = new URL(`${cfg.endpoint}${path}`);
  const queryEntries = Object.entries(opts.query || {}).sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of queryEntries) url.searchParams.set(k, v);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = opts.payloadHash ??
    (opts.body instanceof Uint8Array ? sha256Hex(opts.body) : opts.body ? "UNSIGNED-PAYLOAD" : sha256Hex(""));

  const headerMap: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(opts.headers || {})) {
    headerMap[k.toLowerCase()] = v.trim();
  }

  const sortedHeaders = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedHeaders.map((k) => `${k}:${headerMap[k]}\n`).join("");
  const signedHeaders = sortedHeaders.join(";");
  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");
  const canonicalRequest = [
    method,
    url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac("AWS4" + cfg.secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, SERVICE);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const fetchHeaders = new Headers();
  for (const [k, v] of Object.entries(headerMap)) {
    if (k !== "host") fetchHeaders.set(k, v);
  }
  fetchHeaders.set(
    "Authorization",
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  );

  const init: RequestInit & { duplex?: "half" } = {
    method,
    headers: fetchHeaders,
    cache: "no-store",
  };
  if (opts.body) {
    init.body = opts.body as BodyInit;
    if (!(opts.body instanceof Uint8Array)) init.duplex = "half";
  }

  return fetch(url.toString(), init);
}

function objectPath(key: string): string {
  const cfg = config()!;
  return `/${cfg.bucket}/${encodeKey(key)}`;
}

export async function r2Head(key: string): Promise<{ size: number; etag: string; lastModified: number } | null> {
  const res = await signedFetch("HEAD", objectPath(key));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 HEAD ${key} failed (${res.status})`);
  const size = Number(res.headers.get("content-length") || "0");
  const etag = (res.headers.get("etag") || "").replace(/"/g, "");
  const lm = res.headers.get("last-modified");
  return { size, etag, lastModified: lm ? Date.parse(lm) || Date.now() : Date.now() };
}

export async function r2Get(key: string): Promise<Buffer | null> {
  const res = await signedFetch("GET", objectPath(key));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 GET ${key} failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export async function r2GetStream(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  const res = await signedFetch("GET", objectPath(key));
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error(`R2 GET stream ${key} failed (${res.status})`);
  const size = Number(res.headers.get("content-length") || "0");
  return { stream: res.body, size };
}

export async function r2Put(
  key: string,
  body: Uint8Array | ReadableStream<Uint8Array>,
  opts: { contentLength?: number; contentType?: string; ifNoneMatch?: string } = {}
): Promise<boolean> {
  const headers: Record<string, string> = {
    "content-type": opts.contentType || "application/octet-stream",
  };
  if (opts.contentLength !== undefined) headers["content-length"] = String(opts.contentLength);
  if (opts.ifNoneMatch) headers["if-none-match"] = opts.ifNoneMatch;

  const res = await signedFetch("PUT", objectPath(key), {
    headers,
    body,
    payloadHash: body instanceof Uint8Array ? undefined : "UNSIGNED-PAYLOAD",
  });
  if (res.status === 412) return false;
  if (!res.ok) throw new Error(`R2 PUT ${key} failed (${res.status})`);
  return true;
}

export async function r2Copy(srcKey: string, dstKey: string): Promise<"ok" | "enoent"> {
  const cfg = config()!;
  const res = await signedFetch("PUT", objectPath(dstKey), {
    headers: {
      "x-amz-copy-source": `/${cfg.bucket}/${encodeKey(srcKey)}`,
    },
  });
  if (res.status === 404) return "enoent";
  if (!res.ok) throw new Error(`R2 COPY ${srcKey} -> ${dstKey} failed (${res.status})`);
  return "ok";
}

export async function r2Delete(key: string): Promise<void> {
  const res = await signedFetch("DELETE", objectPath(key));
  if (res.status !== 404 && !res.ok) throw new Error(`R2 DELETE ${key} failed (${res.status})`);
}

function unescapeXml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export async function r2List(prefix: string): Promise<Array<{ key: string; size: number; lastModified: number }>> {
  const cfg = config()!;
  const out: Array<{ key: string; size: number; lastModified: number }> = [];
  let token: string | undefined;
  while (true) {
    const query: Record<string, string> = { "list-type": "2", prefix };
    if (token) query["continuation-token"] = token;
    const res = await signedFetch("GET", `/${cfg.bucket}`, { query });
    if (!res.ok) throw new Error(`R2 LIST ${prefix} failed (${res.status})`);
    const xml = await res.text();
    const itemRe = /<Contents>([\s\S]*?)<\/Contents>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml))) {
      const block = m[1];
      const keyM = /<Key>([\s\S]*?)<\/Key>/.exec(block);
      const sizeM = /<Size>(\d+)<\/Size>/.exec(block);
      const lmM = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block);
      if (keyM) {
        out.push({
          key: unescapeXml(keyM[1]),
          size: sizeM ? Number(sizeM[1]) : 0,
          lastModified: lmM ? Date.parse(lmM[1]) || 0 : 0,
        });
      }
    }
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
    const nextM = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml);
    if (truncated && nextM) token = unescapeXml(nextM[1]);
    else break;
  }
  return out;
}

export async function r2DeletePrefix(prefix: string): Promise<void> {
  const items = await r2List(prefix);
  await Promise.all(items.map((item) => r2Delete(item.key)));
}

export function r2PresignGet(key: string, expiresSec = 180): string | null {
  const cfg = config();
  if (!cfg) return null;

  const url = new URL(`${cfg.endpoint}/${cfg.bucket}/${encodeKey(key)}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`;

  const queryParams: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSec),
    "X-Amz-SignedHeaders": "host",
  };
  const sorted = Object.entries(queryParams).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = sorted
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalRequest = [
    "GET",
    url.pathname,
    canonicalQuery,
    `host:${url.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac("AWS4" + cfg.secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, SERVICE);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  return `${url.origin}${url.pathname}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
