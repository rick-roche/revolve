import type { SecureCredentialStore } from "../contracts/ports";

export type LastFmCredentials = { username: string; apiKey: string };

const usernameKey = "lastfm.username";
const apiKeyKey = "lastfm.api_key";

export function createLastFmCredentialManager(store: SecureCredentialStore) {
  return {
    async load(): Promise<LastFmCredentials | null> {
      const [username, apiKey] = await Promise.all([store.get(usernameKey), store.get(apiKeyKey)]);
      const trimmedUsername = username?.trim();
      const trimmedApiKey = apiKey?.trim();
      return trimmedUsername && trimmedApiKey ? { username: trimmedUsername, apiKey: trimmedApiKey } : null;
    },
    async save(credentials: LastFmCredentials): Promise<void> {
      const username = credentials.username.trim();
      const apiKey = credentials.apiKey.trim();
      if (!username) throw new Error("Last.fm username must not be empty.");
      if (!apiKey) throw new Error("Last.fm API key must not be empty.");
      await store.set(usernameKey, username);
      await store.set(apiKeyKey, apiKey);
    },
    async clear(): Promise<void> {
      await Promise.all([store.remove(usernameKey), store.remove(apiKeyKey)]);
    },
  };
}
