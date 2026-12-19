import { describe, expect, it } from "vitest";
import { createSecureCredentialStore, type SecureStorePort } from "../secure-credential-store";

describe("secure credential store", () => {
  it("stores, retrieves, and removes credentials through the injected secure storage port", async () => {
    const values = new Map<string, string>();
    const port: SecureStorePort = {
      getItemAsync: async (key) => values.get(key) ?? null,
      setItemAsync: async (key, value) => { values.set(key, value); },
      deleteItemAsync: async (key) => { values.delete(key); },
    };
    const store = createSecureCredentialStore(port);

    await store.set("lastfm.session", "user supplied secret");
    expect(await store.get("lastfm.session")).toBe("user supplied secret");
    await store.remove("lastfm.session");
    expect(await store.get("lastfm.session")).toBeNull();
  });
});
