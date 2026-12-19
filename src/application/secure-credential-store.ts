import type { SecureCredentialStore } from "../contracts/ports";

export interface SecureStorePort {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export function createSecureCredentialStore(port: SecureStorePort): SecureCredentialStore {
  return {
    get: (key) => port.getItemAsync(key),
    set: (key, value) => port.setItemAsync(key, value),
    remove: (key) => port.deleteItemAsync(key),
  };
}
