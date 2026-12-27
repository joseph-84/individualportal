"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getVaultAction } from "@/app/actions/vault";
import { decryptPrivate, encryptPrivate, loadDeviceKey, clearDeviceKeys, type PrivateKind, type WrappedVault } from "@/lib/vault-crypto";
import { VaultDialog, type VaultDialogMode } from "./VaultDialog";

interface Vault {
  userId: string;
  unlocked: boolean;
  /** Asks for the passphrase (or first-time setup) if needed. False when the user cancels. */
  requestUnlock: () => Promise<boolean>;
  openChangePassphrase: () => Promise<boolean>;
  lockDevice: () => Promise<void>;
  encrypt: (kind: PrivateKind, value: unknown) => Promise<string>;
  decrypt: <T>(kind: PrivateKind, blob: string) => Promise<T>;
  /** Already-decrypted value for a blob, if any; `revision` changes whenever one is added. */
  peek: (blob: string) => unknown;
  revision: number;
}

const VaultContext = createContext<Vault | null>(null);

export function useVault(): Vault {
  const v = useContext(VaultContext);
  if (!v) throw new Error("useVault must be used within VaultProvider");
  return v;
}

export function VaultProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [unlocked, setUnlocked] = useState(false);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<{ mode: VaultDialogMode; vault: WrappedVault | null } | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const cache = useRef(new Map<string, unknown>());
  const waiting = useRef<((ok: boolean) => void)[]>([]);

  const setKey = useCallback((key: CryptoKey | null) => {
    keyRef.current = key;
    if (!key) cache.current.clear();
    setUnlocked(!!key);
  }, []);

  useEffect(() => {
    loadDeviceKey(userId).then(
      (key) => key && setKey(key),
      () => {} // no IndexedDB (private window): stays locked, the passphrase still works per page load
    );
  }, [userId, setKey]);

  const openDialog = useCallback(async (mode: "unlock" | "change") => {
    const vault = await getVaultAction();
    return new Promise<boolean>((resolve) => {
      waiting.current.push(resolve);
      setDialog({ mode: vault ? mode : "setup", vault });
    });
  }, []);

  const closeDialog = (key: CryptoKey | null) => {
    if (key) setKey(key);
    setDialog(null);
    waiting.current.splice(0).forEach((resolve) => resolve(!!key));
  };

  const value = useMemo<Vault>(() => {
    const remember = (blob: string, v: unknown) => {
      cache.current.set(blob, v);
      setRevision((r) => r + 1);
    };
    const requireKey = () => {
      if (!keyRef.current) throw new Error("비공개 항목이 잠겨 있습니다.");
      return keyRef.current;
    };
    return {
      userId,
      unlocked,
      revision,
      requestUnlock: async () => !!keyRef.current || openDialog("unlock"),
      openChangePassphrase: () => openDialog("change"),
      lockDevice: async () => {
        await clearDeviceKeys();
        setKey(null);
      },
      encrypt: async (kind, v) => {
        const blob = await encryptPrivate(requireKey(), userId, kind, v);
        remember(blob, v);
        return blob;
      },
      decrypt: async <T,>(kind: PrivateKind, blob: string) => {
        if (cache.current.has(blob)) return cache.current.get(blob) as T;
        const v = await decryptPrivate<T>(requireKey(), userId, kind, blob);
        remember(blob, v);
        return v;
      },
      peek: (blob) => cache.current.get(blob),
    };
  }, [userId, unlocked, revision, openDialog, setKey]);

  return (
    <VaultContext.Provider value={value}>
      {children}
      {dialog && <VaultDialog userId={userId} mode={dialog.mode} vault={dialog.vault} onClose={closeDialog} />}
    </VaultContext.Provider>
  );
}

/** Fills Private items with their decrypted fields. Until that is possible an item is `locked`
 * and still shows the server's placeholder, so it must not be offered for editing. */
export function usePrivateItems<T extends { privateData: string | null }, V>(kind: PrivateKind, items: T[]): (T & Partial<V> & { private: boolean; locked: boolean })[] {
  const { unlocked, revision, peek, decrypt } = useVault();

  useEffect(() => {
    if (!unlocked) return;
    for (const { privateData } of items) {
      if (privateData && peek(privateData) === undefined) decrypt(kind, privateData).catch(() => {}); // unreadable: stays locked
    }
    // peek/decrypt change identity with every revision; new blobs arrive through `items`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, unlocked, kind]);

  return useMemo(
    () =>
      items.map((item) => {
        const value = item.privateData && unlocked ? (peek(item.privateData) as V | undefined) : undefined;
        return { ...item, ...(value ?? ({} as V)), private: !!item.privateData, locked: !!item.privateData && !value };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, unlocked, revision]
  );
}

type RenderHtml = typeof import("@/lib/render-html");
/** The sanitizer is only needed in the browser for Private content, so it loads on demand. */
export function useHtmlRenderer(needed: boolean): RenderHtml | null {
  const [mod, setMod] = useState<RenderHtml | null>(null);
  useEffect(() => {
    if (needed) import("@/lib/render-html").then(setMod);
  }, [needed]);
  return mod;
}
