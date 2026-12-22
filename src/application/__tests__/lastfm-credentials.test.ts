import { expect, it } from "vitest";
import { createLastFmCredentialManager } from "../lastfm-credentials";

function store(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => { values.set(key, value); },
    remove: async (key: string) => { values.delete(key); },
  };
}

it("loads only complete trimmed credentials", async () => {
  expect(await createLastFmCredentialManager(store()).load()).toBeNull();
  expect(await createLastFmCredentialManager(store({ "lastfm.username": " user " })).load()).toBeNull();
  expect(await createLastFmCredentialManager(store({ "lastfm.username": " user ", "lastfm.api_key": " key " })).load())
    .toEqual({ username: "user", apiKey: "key" });
});

it("trims credentials on save", async () => {
  const backing = store();
  await createLastFmCredentialManager(backing).save({ username: " user ", apiKey: " secret " });
  expect(backing.values.get("lastfm.username")).toBe("user");
  expect(backing.values.get("lastfm.api_key")).toBe("secret");
});

it("rejects blank credentials without leaking the api key", async () => {
  const manager = createLastFmCredentialManager(store());
  await expect(manager.save({ username: " ", apiKey: "secret" })).rejects.toThrow();
  try {
    await manager.save({ username: "user", apiKey: "secret" });
    throw new Error("expected save to reject");
  } catch (error) {
    expect(String(error)).not.toContain("secret");
  }
});

it("clears both credential keys", async () => {
  const backing = store({ "lastfm.username": "user", "lastfm.api_key": "secret" });
  await createLastFmCredentialManager(backing).clear();
  expect(backing.values.size).toBe(0);
});
