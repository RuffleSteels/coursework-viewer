import "server-only";
import { digest, valid } from "./vault";
import { vaultDeletePrefix, vaultListDir } from "./vault-store";

export function pendingPath(userId: string, objectId: string) {
  if (!valid(objectId)) throw new Error("Invalid upload ID");
  return `staged-${digest(userId)}-${objectId}`;
}

// Only sweep temporary names. A legacy file may still be in use through a shared link.
export async function expirePendingUploads() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const entries = await vaultListDir("");
  for (const entry of entries) {
    if (!/^(staged-[a-f0-9]{64}-[a-f0-9]{64}|pending-[a-f0-9]{32})$/.test(entry.name)) continue;
    if (entry.mtimeMs && entry.mtimeMs < cutoff) {
      await vaultDeletePrefix(entry.name);
    }
  }
}
