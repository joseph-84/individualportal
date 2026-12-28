import crypto from "node:crypto";

/** Field-level encryption of personal content at rest (AES-256-GCM). The key is derived per
 * owner from DATA_ENCRYPTION_KEY, which lives only in the server's environment, so a database
 * dump alone reveals nothing. Whoever controls the server can still decrypt; content that must
 * be hidden from them too uses Private items (lib/vault-crypto.ts) instead. */

export const ENCRYPTED_PREFIX = "enc:v1:";

export const ENCRYPTED_FIELDS = {
  todo: ["title", "description", "project", "tag", "repeat"],
  favorite: ["title", "url", "folder"],
  stickyNote: ["title", "content"],
  integration: ["accessToken", "refreshToken", "accountEmail"],
  driveAccount: ["email", "accessToken", "refreshToken"],
  driveRoot: ["name"],
} as const;
export type EncryptedModel = keyof typeof ENCRYPTED_FIELDS;

type Row = Record<string, unknown>;

let cachedMaster: { raw: string; key: Buffer } | null = null;
function masterKey(): Buffer {
  const raw = process.env.DATA_ENCRYPTION_KEY || "";
  if (cachedMaster?.raw === raw) return cachedMaster.key;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 random bytes in base64 (openssl rand -base64 32)");
  cachedMaster = { raw, key };
  return key;
}

/** Throws when DATA_ENCRYPTION_KEY is missing or malformed. */
export function assertDataKey(): void {
  masterKey();
}

function ownerKey(owner: string): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", masterKey(), "", `portal-data:${owner}`, 32));
}

/** Integrations are not owned by a user row, so they share one system key. */
function ownerOf(model: EncryptedModel, ...sources: (Row | undefined)[]): string | null {
  if (model === "integration") return "system";
  const owner = sources.map((s) => s?.ownerId).find((o) => typeof o === "string");
  return owner ? `user:${owner}` : null;
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

function encryptValue(key: Buffer, context: string, value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ENCRYPTED_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function decryptValue(key: Buffer, context: string, value: string): string {
  const buf = Buffer.from(value.slice(ENCRYPTED_PREFIX.length), "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

/** Returns a copy of `data` with its sensitive fields encrypted. Throws rather than letting a
 * write through in plaintext when the owner is unknown. */
export function encryptData(model: EncryptedModel, data: Row, where?: Row): Row {
  const out = { ...data };
  const fields = ENCRYPTED_FIELDS[model].filter((f) => out[f] !== undefined && out[f] !== null);
  if (fields.length === 0) return out;
  const owner = ownerOf(model, data, where);
  if (!owner) throw new Error(`Refusing to write ${model} without ownerId: cannot pick an encryption key`);
  const key = ownerKey(owner);
  for (const f of fields) {
    if (typeof out[f] !== "string") throw new Error(`Unsupported value for encrypted field ${model}.${f}`);
    out[f] = encryptValue(key, `${model}.${f}`, out[f]);
  }
  return out;
}

/** Decrypts a row (or rows) read from the database in place. Values without the prefix are
 * rows that predate encryption and are returned as-is. */
export function decryptResult(model: EncryptedModel, result: unknown): unknown {
  if (Array.isArray(result)) {
    for (const r of result) decryptResult(model, r);
    return result;
  }
  if (!result || typeof result !== "object") return result;
  const row = result as Row;
  const fields = ENCRYPTED_FIELDS[model].filter((f) => typeof row[f] === "string" && isEncrypted(row[f] as string));
  if (fields.length) {
    const owner = ownerOf(model, row);
    if (!owner) throw new Error(`Cannot decrypt ${model}: ownerId was not selected`);
    const key = ownerKey(owner);
    for (const f of fields) row[f] = decryptValue(key, `${model}.${f}`, row[f] as string);
  }
  if (model === "todo") {
    decryptResult(model, row.children);
    decryptResult(model, row.parent);
  }
  return row;
}
