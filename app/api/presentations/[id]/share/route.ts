import { guard, hashPassword, sanitized } from "@/app/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { updatePresentationMeta } from "@/app/lib/pdf-processor";

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {

  const { id } = await params;
    const denied = await guard(id, true);
    if (denied) return denied;
  const { isPublic, password } = await req.json();

  if (typeof isPublic !== "boolean" || (isPublic && (typeof password !== "string" || password.trim().length < 8 || password.length > 512)))
    return NextResponse.json({error:"Use a password of 8–512 characters"}, {status:400});
  const updatedMeta = updatePresentationMeta(id, {
    isPublic, password: undefined, passwordHash: isPublic ? await hashPassword(password) : undefined
  });

  if (!updatedMeta) {
    return NextResponse.json({ error: "Presentation not found" }, { status: 404 });
  }

  return NextResponse.json(sanitized(updatedMeta));
}
