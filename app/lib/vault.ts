import {createHash} from "node:crypto";
import path from "node:path";

export const root = path.join(process.cwd(), "data", "vault");
export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const valid = (s: string) => /^[a-f0-9]{64}$/.test(s);

