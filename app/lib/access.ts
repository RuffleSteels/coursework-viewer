import { getServerSession } from "next-auth";
import { cookies, headers } from "next/headers";
import { createHmac, timingSafeEqual, randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { authOptions } from "./auth";
import { getPresentationMeta, type PresentationMeta } from "./pdf-processor";

const derive = promisify(scrypt);
export async function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = await derive(password, salt, 64) as Buffer;
  return salt + "." + hash.toString("hex");
}

export function equal(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function admin() {
  const session = await getServerSession(authOptions);
  return (session?.user as {role?: string})?.role === "admin";
}

export function grant(meta: PresentationMeta, expires: number) {
  const signature = createHmac("sha256", process.env.NEXTAUTH_SECRET!)
    .update(JSON.stringify([meta.id, meta.passwordHash, expires])).digest("base64url");
  return expires + "." + signature;
}

export async function shared(meta: PresentationMeta) {
  if (!meta.isPublic || !meta.passwordHash) return false;
  const value = (await cookies()).get("viewer-" + meta.id)?.value || "";
  const expires = Number(value.split(".")[0]);
  return expires > Date.now() && equal(value, grant(meta, expires));
}

export async function guard(id?: string, write = true) {
  if (id !== undefined && !/^[a-f0-9]{8}$/.test(id)) return new Response(null, { status: 404 });
  if (write) {
    const origin = (await headers()).get("origin");
    if (origin && origin !== new URL(process.env.NEXTAUTH_URL!).origin)
      return new Response(null, { status: 403 });
  }
  const meta = id && getPresentationMeta(id);
  if (!write && meta && await shared(meta)) return;
  if (!await admin()) return Response.json({error: "Unauthorized"}, {status: 401});
  if (id && !meta) return new Response(null, {status: 404});
}

export function sanitized(meta: PresentationMeta) {
  const copy = {...meta};
  delete copy.password;
  delete copy.passwordHash;
  return copy;
}
