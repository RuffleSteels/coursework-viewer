import { NextResponse } from "next/server";
import { equal, grant, hashPassword } from "@/app/lib/access";
import { limited } from "@/app/lib/throttle";
import { getPresentationMeta, updatePresentationMeta } from "@/app/lib/pdf-processor";

export async function POST(req: Request, {params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  const meta = getPresentationMeta(id);
  const denied = () => NextResponse.json({error:"Access denied"}, {status:401});
  if (!meta?.isPublic || !req.headers.get("content-type")?.startsWith("application/json")) return denied();
  if (limited(id)) return new Response(null, {status:429});
  if (Number(req.headers.get("content-length")) > 4096) return denied();
  const password = (await req.json().catch(() => null))?.password;
  if (typeof password !== "string" || !password || password.length > 512) return denied();
  const hash = await hashPassword(password, meta.passwordHash?.split(".")[0]);
  const current = getPresentationMeta(id);
  if (!current?.isPublic) return denied();
  if (current.passwordHash ? !equal(current.passwordHash, hash) :
      !current.password || !equal(current.password, password)) return denied();
  // Migrate legacy shares only after verifying the original password.
  if (!current.passwordHash) updatePresentationMeta(id, {password:undefined, passwordHash:hash});
  const response = NextResponse.json({success:true});
  response.cookies.set("viewer-" + id, grant({...current,passwordHash:hash}, Date.now()+86400000),
    {httpOnly:true, sameSite:"lax", secure:process.env.NODE_ENV === "production", path:process.env.NEXT_PUBLIC_BASE_PATH || "/", maxAge:86400});
  return response;
}
