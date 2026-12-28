import { PrismaClient } from "@prisma/client";
import { assertDataKey, decryptResult, encryptData, isEncrypted, ENCRYPTED_FIELDS, ENCRYPTED_PREFIX, type EncryptedModel } from "./data-crypto";

type Args = Record<string, any>;

/** Encrypts on the way in and decrypts on the way out, so call sites work with plaintext. The
 * database only sees ciphertext: never filter or sort by a field in ENCRYPTED_FIELDS. */
function encrypted(model: EncryptedModel) {
  return {
    async $allOperations({ args, query }: { args: any; query: (args: any) => Promise<any> }) {
      const next: Args = { ...args };
      const enc = (data: Args) => encryptData(model, data, next.where);
      if (next.data) next.data = Array.isArray(next.data) ? next.data.map(enc) : enc(next.data);
      if (next.create) next.create = enc(next.create);
      if (next.update) next.update = enc(next.update);
      return decryptResult(model, await query(next)) as any;
    },
  };
}

function createClient() {
  const base = new PrismaClient();
  const client = base.$extends({
    query: {
      todo: encrypted("todo"),
      favorite: encrypted("favorite"),
      stickyNote: encrypted("stickyNote"),
      integration: encrypted("integration"),
      driveAccount: encrypted("driveAccount"),
      driveRoot: encrypted("driveRoot"),
    },
  });
  return { base, client };
}

const globalForPrisma = globalThis as unknown as { portalPrisma?: ReturnType<typeof createClient> };
const clients = globalForPrisma.portalPrisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.portalPrisma = clients;

export const prisma = clients.client;

/** Encrypts rows written before encryption existed (or by prisma/seed.ts). Runs at every server
 * start; a no-op once everything is encrypted. Returns how many rows were converted. */
export async function encryptLegacyRows(): Promise<number> {
  assertDataKey();
  // With the wrong key, stop before converting anything: rows under two keys can't be told apart.
  for (const model of Object.keys(ENCRYPTED_FIELDS) as EncryptedModel[]) {
    const table = clients.base[model] as any;
    const row = await table.findFirst({ where: { OR: ENCRYPTED_FIELDS[model].map((f) => ({ [f]: { startsWith: ENCRYPTED_PREFIX } })) } });
    try {
      decryptResult(model, row);
    } catch {
      throw new Error("DATA_ENCRYPTION_KEY does not match the key the stored data was encrypted with. Restore the original key before using the portal.");
    }
  }

  let converted = 0;
  for (const model of Object.keys(ENCRYPTED_FIELDS) as EncryptedModel[]) {
    const table = clients.base[model] as any;
    for (const row of (await table.findMany()) as Args[]) {
      const plain = Object.fromEntries(
        ENCRYPTED_FIELDS[model].filter((f) => row[f] && !isEncrypted(row[f])).map((f) => [f, row[f]])
      );
      if (Object.keys(plain).length === 0) continue;
      // Matching on the old values means a concurrent user edit wins instead of being reverted.
      const res = await table.updateMany({ where: { id: row.id, ...plain }, data: encryptData(model, plain, row) });
      converted += res.count;
    }
  }
  return converted;
}
