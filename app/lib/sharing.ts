import "server-only";
import { digest, valid } from "./vault";
import { vaultExists, vaultRead, vaultWrite } from "./vault-store";

// A missing policy denotes a legacy link. Once changed, never fall back to
// that link. Store no clear file key or password in the policy.
type Policy = { mode: "private" } |
  { mode: "locked"; wrapped: string; proof: string } |
  { mode: "view"; grant: string };

export async function policy(id: string): Promise<Policy | null> {
  if (!valid(id)) throw Error("Invalid object");
  const raw = await vaultRead(`changes-${id}/access`);
  if (!raw) return null;
  return JSON.parse(raw.toString("utf8"));
}

export async function canRead(id: string, token: string) {
  if (valid(token) && digest(token) === id) return true;
  const rule = await policy(id);
  if (!rule) return !token;
  if (!valid(token) || rule.mode === "private") return false;
  return rule.mode === "locked" ? digest(token) === rule.proof : token === rule.grant;
}

export async function currentLink(link: string): Promise<string | null> {
  const [prefix, fragment] = link.split("#");
  const [, id, key] = fragment?.split("/") ?? [];
  if (!id || !valid(id)) return link;
  const rule = await policy(id);
  if (!rule) return link;
  if (rule.mode === "private") return null;
  if (rule.mode === "locked") return prefix + "#locked/" + id + "/" + rule.wrapped;
  return prefix + "#view/" + id + "/" + key + "/" + rule.grant;
}

export async function changeAccess(id: string, fragment: string | null, grant: string) {
  if (!valid(id) || !(await vaultExists(`file-${id}`))) return false;
  let rule: Policy = { mode: "private" };
  if (fragment !== null) {
    if (!valid(grant) || typeof fragment !== "string") return false;
    const [mode, object, payload, token] = fragment.split("/");
    if (id !== object) return false;
    if (mode === "locked" && /^[\w-]{144}$/.test(payload) && fragment === `locked/${id}/${payload}`) {
      rule = { mode, wrapped: payload, proof: digest(grant) };
    } else if (mode === "view" && valid(payload) && token === grant && fragment === `view/${id}/${payload}/${grant}`) {
      rule = { mode, grant };
    } else return false;
  }
  await vaultWrite(`changes-${id}/access`, Buffer.from(JSON.stringify(rule), "utf8"));
  return true;
}

// Serialize library transactions across route bundles in the same server process.
const store = globalThis as typeof globalThis & { vellumWrites?: Promise<void> };
export function libraryWrite<T>(operation: () => Promise<T>) {
  const next = (store.vellumWrites ?? Promise.resolve()).then(operation);
  store.vellumWrites = next.then(() => {}, () => {});
  return next;
}
