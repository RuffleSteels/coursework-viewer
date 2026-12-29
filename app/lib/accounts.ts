import "server-only";
import { currentLink, policy } from "./sharing";
import { vaultExists } from "./vault-store";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { equal, hashPassword } from "./access";

const ACCOUNTS_DIR = join(process.cwd(), "data", "accounts");
const USERS_FILE = join(ACCOUNTS_DIR, "users.json");
const PUBLIC_FILE = join(ACCOUNTS_DIR, "public.json");
const CODES_FILE = join(ACCOUNTS_DIR, "codes.json");

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  emailVerified?: boolean;
  passwordHash: string;
  createdAt: string;
}

interface VerificationCodeRecord {
  purpose: "signup" | "reset" | "email-change";
  email: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export interface SavedUpload {
  id: string;
  title: string;
  fileName: string;
  kind: "pptx" | "pdf";
  size: number;
  createdAt: string;
  viewLink: string;
  shareLink?: string | null;
  ownerLink?: string;
  deleteToken?: string;
  isPublic?: boolean;
}

export interface PublicUpload {
  id: string;
  title: string;
  fileName: string;
  kind: "pptx" | "pdf";
  size: number;
  createdAt: string;
  viewLink: string;
  authorName: string;
  ownerUserId?: string;
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeUsername(raw: string) {
  return raw.trim().toLowerCase();
}

export function isValidUsername(username: string) {
  return USERNAME_RE.test(username) && username !== "admin";
}

export function normalizeEmail(raw: string) {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string) {
  return email.length <= 254 && EMAIL_RE.test(email);
}

async function ensureDir() {
  await mkdir(ACCOUNTS_DIR, { recursive: true, mode: 0o700 });
}

async function readUsers(): Promise<UserRecord[]> {
  try {
    const raw = await readFile(USERS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeUsers(users: UserRecord[]) {
  await ensureDir();
  const tmp = USERS_FILE + "." + randomBytes(8).toString("hex") + ".tmp";
  await writeFile(tmp, JSON.stringify(users, null, 2), { mode: 0o600 });
  await rename(tmp, USERS_FILE);
}

export async function createUser(
  rawUsername: string,
  password: string,
  displayName?: string,
  rawEmail?: string,
  emailVerified = false
): Promise<UserRecord> {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    throw new Error("Username must be 3–32 characters (letters, numbers, ., _, -) and cannot be 'admin'.");
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new Error("Password must be between 8 and 128 characters.");
  }

  const email = rawEmail ? normalizeEmail(rawEmail) : undefined;
  if (email && !isValidEmail(email)) {
    throw new Error("Please enter a valid email address.");
  }

  const users = await readUsers();
  if (users.some((u) => u.username === username)) {
    throw new Error("That username is already taken.");
  }
  if (email && users.some((u) => u.email === email)) {
    throw new Error("An account with that email already exists.");
  }

  const record: UserRecord = {
    id: randomUUID(),
    username,
    displayName: (displayName || username).trim().slice(0, 64) || username,
    ...(email ? { email, emailVerified } : {}),
    passwordHash: await hashPassword(password),
    createdAt: new Date().toISOString(),
  };

  users.push(record);
  await writeUsers(users);
  return record;
}

export async function verifyUser(rawIdentifier: string, password: string): Promise<UserRecord | null> {
  const ident = rawIdentifier.trim().toLowerCase();
  if (!ident || !password) return null;
  const users = await readUsers();
  const user = users.find((u) => u.username === ident || (u.email && u.email === ident));
  if (!user) return null;
  const [salt] = user.passwordHash.split(".");
  if (!salt) return null;
  const candidate = await hashPassword(password, salt);
  return equal(candidate, user.passwordHash) ? user : null;
}

export async function getUserById(id: string): Promise<UserRecord | null> {
  const users = await readUsers();
  return users.find((u) => u.id === id) || null;
}

export async function getUserByEmail(rawEmail: string): Promise<UserRecord | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const users = await readUsers();
  return users.find((u) => u.email === email) || null;
}

export async function getUserByUsername(rawUsername: string): Promise<UserRecord | null> {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const users = await readUsers();
  return users.find((u) => u.username === username) || null;
}

// ── 6-digit Email Verification & Password Reset Codes ──────────────────────

function hashCode(purpose: string, email: string, code: string) {
  const secret = process.env.NEXTAUTH_SECRET || "dev-secret";
  return createHash("sha256").update(`cw-code-v1:${secret}:${purpose}:${email}:${code}`).digest("hex");
}

async function readCodes(): Promise<VerificationCodeRecord[]> {
  try {
    const raw = await readFile(CODES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const now = Date.now();
    return Array.isArray(parsed) ? parsed.filter((c) => c && c.expiresAt > now) : [];
  } catch {
    return [];
  }
}

async function writeCodes(codes: VerificationCodeRecord[]) {
  await ensureDir();
  const tmp = CODES_FILE + "." + randomBytes(8).toString("hex") + ".tmp";
  await writeFile(tmp, JSON.stringify(codes, null, 2), { mode: 0o600 });
  await rename(tmp, CODES_FILE);
}

export async function createVerificationCode(
  purpose: "signup" | "reset" | "email-change",
  rawEmail: string
): Promise<string> {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    throw new Error("Please enter a valid email address.");
  }
  const code = String(randomInt(100000, 1000000));
  const codes = (await readCodes()).filter((c) => !(c.purpose === purpose && c.email === email));
  codes.push({
    purpose,
    email,
    codeHash: hashCode(purpose, email, code),
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
    attempts: 0,
  });
  await writeCodes(codes);
  return code;
}

export async function verifyCode(
  purpose: "signup" | "reset" | "email-change",
  rawEmail: string,
  rawCode: string,
  consume = true
): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.trim().replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return false;

  const codes = await readCodes();
  const idx = codes.findIndex((c) => c.purpose === purpose && c.email === email);
  if (idx === -1) return false;
  const rec = codes[idx];
  if (rec.attempts >= 5) {
    codes.splice(idx, 1);
    await writeCodes(codes);
    return false;
  }

  const expected = hashCode(purpose, email, code);
  if (!equal(expected, rec.codeHash)) {
    rec.attempts += 1;
    await writeCodes(codes);
    return false;
  }

  if (consume) {
    codes.splice(idx, 1);
    await writeCodes(codes);
  }
  return true;
}

// ── Account Profile, Password & Deletion ───────────────────────────────────

export async function updateUserProfile(
  userId: string,
  patch: { username?: string; displayName?: string; email?: string; emailVerified?: boolean }
): Promise<UserRecord> {
  const users = await readUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error("Account not found.");

  const current = users[idx];
  let nextUsername = current.username;
  if (patch.username !== undefined) {
    const candidate = normalizeUsername(patch.username);
    if (!isValidUsername(candidate)) {
      throw new Error("Username must be 3–32 characters (letters, numbers, ., _, -) and cannot be 'admin'.");
    }
    if (candidate !== current.username && users.some((u) => u.username === candidate && u.id !== userId)) {
      throw new Error("That username is already taken.");
    }
    nextUsername = candidate;
  }

  let nextDisplayName = current.displayName;
  if (patch.displayName !== undefined) {
    nextDisplayName = patch.displayName.trim().slice(0, 64) || nextUsername;
  }

  let nextEmail = current.email;
  let nextVerified = current.emailVerified;
  if (patch.email !== undefined) {
    const candidate = normalizeEmail(patch.email);
    if (!isValidEmail(candidate)) {
      throw new Error("Please enter a valid email address.");
    }
    if (candidate !== current.email && users.some((u) => u.email === candidate && u.id !== userId)) {
      throw new Error("That email is already linked to another account.");
    }
    nextEmail = candidate;
    nextVerified = patch.emailVerified ?? current.emailVerified ?? false;
  }

  const updated: UserRecord = {
    ...current,
    username: nextUsername,
    displayName: nextDisplayName,
    ...(nextEmail ? { email: nextEmail, emailVerified: nextVerified } : {}),
  };
  users[idx] = updated;
  await writeUsers(users);

  // Keep public uploads authorName in sync if displayName changed
  if (nextDisplayName !== current.displayName) {
    const pub = await getPublicUploads();
    let touched = false;
    for (const item of pub) {
      if (item.ownerUserId === userId) {
        item.authorName = nextDisplayName;
        touched = true;
      }
    }
    if (touched) await writePublicUploads(pub);
  }

  return updated;
}

export async function changeUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    throw new Error("New password must be between 8 and 128 characters.");
  }
  const users = await readUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error("Account not found.");

  const user = users[idx];
  const [salt] = user.passwordHash.split(".");
  if (!salt) throw new Error("Invalid account credentials.");
  const candidate = await hashPassword(currentPassword, salt);
  if (!equal(candidate, user.passwordHash)) {
    throw new Error("Current password is incorrect.");
  }

  users[idx] = { ...user, passwordHash: await hashPassword(newPassword) };
  await writeUsers(users);
}

export async function resetPasswordByEmail(
  rawEmail: string,
  code: string,
  newPassword: string
): Promise<void> {
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    throw new Error("Password must be between 8 and 128 characters.");
  }
  const email = normalizeEmail(rawEmail);
  const ok = await verifyCode("reset", email, code, true);
  if (!ok) {
    throw new Error("Invalid or expired verification code.");
  }
  const users = await readUsers();
  const idx = users.findIndex((u) => u.email === email);
  if (idx === -1) {
    throw new Error("No account found for that email.");
  }
  users[idx] = { ...users[idx], passwordHash: await hashPassword(newPassword) };
  await writeUsers(users);
}

export async function deleteUserAccount(userId: string, password: string): Promise<void> {
  const users = await readUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error("Account not found.");

  const user = users[idx];
  const [salt] = user.passwordHash.split(".");
  if (!salt) throw new Error("Invalid account credentials.");
  const candidate = await hashPassword(password, salt);
  if (!equal(candidate, user.passwordHash)) {
    throw new Error("Incorrect password.");
  }

  // Remove user's public uploads
  const pub = await getPublicUploads();
  const nextPub = pub.filter((p) => p.ownerUserId !== userId);
  if (nextPub.length !== pub.length) {
    await writePublicUploads(nextPub);
  }

  // Delete encrypted upload library file
  await rm(libraryPath(userId), { force: true }).catch(() => {});

  await rm(libraryPath("shared:"+userId), { force: true });

  // Remove user record
  users.splice(idx, 1);
  await writeUsers(users);
}

// Public uploads catalog (stores ONLY read-only viewLink, never ownerLink or deleteToken)
export async function getPublicUploads(): Promise<PublicUpload[]> {
  try {
    const raw = await readFile(PUBLIC_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writePublicUploads(items: PublicUpload[]) {
  await ensureDir();
  const tmp = PUBLIC_FILE + "." + randomBytes(8).toString("hex") + ".tmp";
  await writeFile(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
  await rename(tmp, PUBLIC_FILE);
}

export async function addPublicUpload(entry: Omit<PublicUpload, "id" | "createdAt"> & { id?: string; createdAt?: string }): Promise<PublicUpload> {
  const list = await getPublicUploads();
  const record: PublicUpload = {
    id: entry.id || randomUUID(),
    title: entry.title.trim().slice(0, 140) || entry.fileName.slice(0, 140),
    fileName: entry.fileName.slice(0, 200),
    kind: entry.kind === "pdf" ? "pdf" : "pptx",
    size: Number.isFinite(entry.size) && entry.size >= 0 ? Math.round(entry.size) : 0,
    createdAt: entry.createdAt || new Date().toISOString(),
    viewLink: entry.viewLink,
    authorName: (entry.authorName || "Anonymous").trim().slice(0, 64),
    ownerUserId: entry.ownerUserId,
  };
  const next = list.filter((item) => item.id !== record.id && item.viewLink !== record.viewLink);
  next.unshift(record);
  await writePublicUploads(next.slice(0, 500));
  return record;
}

export async function removePublicUploadById(id: string) {
  const list = await getPublicUploads();
  const next = list.filter((item) => item.id !== id);
  if (next.length !== list.length) {
    await writePublicUploads(next);
  }
}

// Per-user encrypted upload library at rest (AES-256-GCM keyed from NEXTAUTH_SECRET + userId)
function libraryKey(userId: string) {
  const secret = process.env.NEXTAUTH_SECRET || "dev-secret";
  return createHash("sha256").update(`coursework-library-v1:${secret}:${userId}`).digest();
}

function libraryPath(userId: string) {
  const safeId = createHash("sha256").update(userId).digest("hex").slice(0, 32);
  return join(ACCOUNTS_DIR, `library-${safeId}.enc`);
}

export interface SharedUpload {
  id: string;
  title: string;
  fragment: string;
  openedAt: string;
}

export async function getUserUploads(userId: string): Promise<SavedUpload[]> {
  return readLibrary<SavedUpload>(userId);
}

export async function libraryWithAccess(userId: string) {
  const uploads = await getUserUploads(userId);
  return Promise.all(uploads.map(async item => ({
    ...item, shareLink: await currentLink(item.viewLink)
  })));
}

export async function sharedUploads(userId: string) {
  const entries = await readLibrary<SharedUpload>("shared:"+userId);
  const visible = await Promise.all(entries.map(async item => {
    if (!await vaultExists("file-"+item.id)) return false;
    const rule = await policy(item.id);
    if (!rule) return item.fragment.split("/").length === 3;
    if (rule.mode === "locked") return item.fragment === `locked/${item.id}/${rule.wrapped}`;
    return rule.mode === "view" && item.fragment.endsWith("/"+rule.grant);
  }));
  return entries.filter((_,i) => visible[i]);
}

export async function rememberShared(userId: string, item: SharedUpload) {
  const key = "shared:"+userId;
  const previous = await readLibrary<SharedUpload>(key);
  await saveUserUploads(key, [item, ...previous.filter(u => u.id !== item.id)].slice(0, 100));
}

async function readLibrary<T>(userId: string): Promise<T[]> {
  try {
    const raw = await readFile(libraryPath(userId));
    if (raw.length < 29) return [];
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", libraryKey(userId), iv);
    decipher.setAAD(Buffer.from(`library:${userId}`));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(plain);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveUserUploads(userId: string, uploads: (SavedUpload | SharedUpload)[]) {
  await ensureDir();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", libraryKey(userId), iv);
  cipher.setAAD(Buffer.from(`library:${userId}`));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(uploads), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]);
  const target = libraryPath(userId);
  const tmp = target + "." + randomBytes(8).toString("hex") + ".tmp";
  await writeFile(tmp, payload, { mode: 0o600 });
  await rename(tmp, target);
}

export async function addUserUpload(
  userId: string,
  entry: Omit<SavedUpload, "id" | "createdAt"> & { id?: string; createdAt?: string },
  authorName?: string
): Promise<SavedUpload> {
  const uploads = await getUserUploads(userId);
  const record: SavedUpload = {
    id: entry.id || randomUUID(),
    title: entry.title.trim().slice(0, 140) || entry.fileName.slice(0, 140),
    fileName: entry.fileName.slice(0, 200),
    kind: entry.kind === "pdf" ? "pdf" : "pptx",
    size: Number.isFinite(entry.size) && entry.size >= 0 ? Math.round(entry.size) : 0,
    createdAt: entry.createdAt || new Date().toISOString(),
    viewLink: entry.viewLink,
    ownerLink: entry.ownerLink,
    deleteToken: entry.deleteToken,
    isPublic: !!entry.isPublic,
  };
  const filtered = uploads.filter((u) => u.viewLink !== record.viewLink);
  filtered.unshift(record);
  await saveUserUploads(userId, filtered.slice(0, 500));

  if (record.isPublic) {
    await addPublicUpload({
      id: record.id,
      title: record.title,
      fileName: record.fileName,
      kind: record.kind,
      size: record.size,
      createdAt: record.createdAt,
      viewLink: record.viewLink,
      authorName: authorName || "Member",
      ownerUserId: userId,
    });
  }
  return record;
}

export async function setUploadPublic(
  userId: string,
  uploadId: string,
  isPublic: boolean,
  authorName: string
): Promise<SavedUpload | null> {
  const uploads = await getUserUploads(userId);
  const idx = uploads.findIndex((u) => u.id === uploadId);
  if (idx === -1) return null;
  const updated: SavedUpload = { ...uploads[idx], isPublic };
  const shareLink = await currentLink(updated.viewLink);
  if (isPublic && (!shareLink || shareLink.includes("#locked/"))) return null;
  uploads[idx] = updated;
  await saveUserUploads(userId, uploads);

  // If this entry points to a legacy slide deck (/coursework/view/<8-hex-id>), update its meta.json directly
  const legacyMatch = updated.viewLink.match(/\/view\/([a-f0-9]{8})$/);
  if (legacyMatch) {
    const metaPath = join(process.cwd(), "data", "slides", legacyMatch[1], "meta.json");
    try {
      const meta = JSON.parse(await readFile(metaPath, "utf8"));
      meta.isPublic = isPublic;
      await writeFile(metaPath, JSON.stringify(meta));
    } catch {
      // Ignore if legacy deck missing
    }
    return updated;
  }

  if (isPublic) {
    await addPublicUpload({
      id: updated.id,
      title: updated.title,
      fileName: updated.fileName,
      kind: updated.kind,
      size: updated.size,
      createdAt: updated.createdAt,
      viewLink: shareLink!,
      authorName,
      ownerUserId: userId,
    });
  } else {
    await removePublicUploadById(updated.id);
  }
  return { ...updated, shareLink };
}

export async function removeUserUpload(userId: string, uploadId: string): Promise<SavedUpload | null> {
  const uploads = await getUserUploads(userId);
  const target = uploads.find((u) => u.id === uploadId) || null;
  if (!target) return null;
  const next = uploads.filter((u) => u.id !== uploadId);
  await saveUserUploads(userId, next);
  await removePublicUploadById(uploadId);
  return target;
}
