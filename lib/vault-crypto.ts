/** Browser-side encryption for Private items. Everything here runs on the user's device: the
 * server only ever stores ciphertext and the wrapped (locked) keys, never the passphrase, the
 * recovery key or the data key. Uses WebCrypto only, so it needs https:// or localhost.
 *
 * A random data key encrypts the content. That key is stored twice, wrapped once by a key
 * stretched from the passphrase and once by the recovery key. */

export const PRIVATE_PREFIX = "pv1:";
export const MIN_PASSPHRASE_LENGTH = 12;
const PBKDF2_ITERATIONS = 600_000;

export interface WrappedVault {
  salt: string;
  iterations: number;
  passphraseWrapped: string;
  recoveryWrapped: string;
}

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n)) as Bytes;

function toBase64(bytes: Bytes): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s: string): Bytes {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Bytes;
}

async function seal(key: CryptoKey, context: string, plain: Bytes): Promise<string> {
  const iv = random(12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(context) }, key, plain));
  const out = new Uint8Array(12 + body.length) as Bytes;
  out.set(iv);
  out.set(body, 12);
  return toBase64(out);
}
async function open(key: CryptoKey, context: string, sealed: string): Promise<Bytes> {
  const buf = fromBase64(sealed);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12), additionalData: utf8(context) }, key, buf.subarray(12))) as Bytes;
}

const aesKey = (raw: Bytes) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function passphraseKey(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", utf8(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// 256-bit recovery key as hex in groups of 4, easy to write down and forgiving about separators.
const formatRecoveryKey = (raw: Bytes) => Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().match(/.{4}/g)!.join("-");
function parseRecoveryKey(text: string): Bytes | null {
  const hex = text.replace(/[\s-]/g, "");
  return /^[0-9a-f]{64}$/i.test(hex) ? (Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16)) as Bytes) : null;
}

const wrapContext = (userId: string, by: "passphrase" | "recovery") => `portal-vault:${userId}:${by}`;

async function wrapWithPassphrase(userId: string, rawKey: Bytes, passphrase: string) {
  const salt = random(16);
  const kek = await passphraseKey(passphrase, salt, PBKDF2_ITERATIONS);
  return { salt: toBase64(salt), iterations: PBKDF2_ITERATIONS, passphraseWrapped: await seal(kek, wrapContext(userId, "passphrase"), rawKey) };
}

export async function createVault(userId: string, passphrase: string): Promise<{ vault: WrappedVault; key: CryptoKey; recoveryKey: string }> {
  const rawKey = random(32);
  const recovery = random(32);
  const vault = {
    ...(await wrapWithPassphrase(userId, rawKey, passphrase)),
    recoveryWrapped: await seal(await aesKey(recovery), wrapContext(userId, "recovery"), rawKey),
  };
  return { vault, key: await aesKey(rawKey), recoveryKey: formatRecoveryKey(recovery) };
}

/** `secret` may be the passphrase or the recovery key. Returns null when it matches neither. */
async function unwrap(userId: string, vault: WrappedVault, secret: string): Promise<Bytes | null> {
  const recovery = parseRecoveryKey(secret);
  if (recovery) {
    try {
      return await open(await aesKey(recovery), wrapContext(userId, "recovery"), vault.recoveryWrapped);
    } catch {
      // fall through: a passphrase could in theory look like a recovery key
    }
  }
  try {
    const kek = await passphraseKey(secret, fromBase64(vault.salt), vault.iterations);
    return await open(kek, wrapContext(userId, "passphrase"), vault.passphraseWrapped);
  } catch {
    return null;
  }
}

export async function unlockVault(userId: string, vault: WrappedVault, secret: string): Promise<CryptoKey | null> {
  const raw = await unwrap(userId, vault, secret);
  return raw && aesKey(raw);
}

/** Re-wraps the same data key under a new passphrase; existing items need no re-encryption. */
export async function changePassphrase(userId: string, vault: WrappedVault, secret: string, newPassphrase: string) {
  const raw = await unwrap(userId, vault, secret);
  return raw && { key: await aesKey(raw), wrapped: await wrapWithPassphrase(userId, raw, newPassphrase) };
}

export type PrivateKind = "todo" | "favorite" | "note" | "doc";
const itemContext = (userId: string, kind: PrivateKind) => `portal-item:${userId}:${kind}`;

export async function encryptPrivate(key: CryptoKey, userId: string, kind: PrivateKind, value: unknown): Promise<string> {
  return PRIVATE_PREFIX + (await seal(key, itemContext(userId, kind), utf8(JSON.stringify(value))));
}
export async function decryptPrivate<T>(key: CryptoKey, userId: string, kind: PrivateKind, blob: string): Promise<T> {
  const raw = await open(key, itemContext(userId, kind), blob.slice(PRIVATE_PREFIX.length));
  return JSON.parse(new TextDecoder().decode(raw)) as T;
}

// ---------- this device's copy of the key ----------
// Stored as a non-extractable CryptoKey: usable by this site, but its bytes can't be read out.

function keyStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const openReq = indexedDB.open("portal-vault", 1);
    openReq.onupgradeneeded = () => openReq.result.createObjectStore("keys");
    openReq.onerror = () => reject(openReq.error);
    openReq.onsuccess = () => {
      const db = openReq.result;
      const tx = db.transaction("keys", mode);
      const req = run(tx.objectStore("keys"));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export const loadDeviceKey = (userId: string) => keyStore<CryptoKey | undefined>("readonly", (s) => s.get(userId));
export const saveDeviceKey = (userId: string, key: CryptoKey) => keyStore("readwrite", (s) => s.put(key, userId));
export const clearDeviceKeys = () => keyStore("readwrite", (s) => s.clear());
