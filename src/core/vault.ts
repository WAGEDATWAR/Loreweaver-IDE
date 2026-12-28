import { Capacitor, registerPlugin } from '@capacitor/core';

interface KeyVaultPlugin {
  set(options: { name: string; value: string }): Promise<void>;
  get(options: { name: string }): Promise<{ value: string | null }>;
  remove(options: { name: string }): Promise<void>;
  list(): Promise<{ names: string[] }>;
}

const nativeVault = registerPlugin<KeyVaultPlugin>('KeyVault');

/** Web fallback is memory-only: keys vanish on reload, never persisted. */
const memoryVault = new Map<string, string>();

export const vaultIsNative = (): boolean => Capacitor.isNativePlatform();

export async function vaultSet(name: string, value: string): Promise<void> {
  if (vaultIsNative()) await nativeVault.set({ name, value });
  else memoryVault.set(name, value);
}

export async function vaultGet(name: string): Promise<string | null> {
  if (vaultIsNative()) return (await nativeVault.get({ name })).value;
  return memoryVault.get(name) ?? null;
}

export async function vaultRemove(name: string): Promise<void> {
  if (vaultIsNative()) await nativeVault.remove({ name });
  else memoryVault.delete(name);
}

export async function vaultList(): Promise<string[]> {
  if (vaultIsNative()) return (await nativeVault.list()).names;
  return [...memoryVault.keys()];
}

export const providerKeyName = (providerId: string): string => `provider:${providerId}`;
