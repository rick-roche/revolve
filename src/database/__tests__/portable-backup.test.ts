import { describe, expect, it } from "vitest";
import { createPortableBackup, parsePortableBackup } from "../portable-backup";

// Deterministic test port: detects data changes without pulling native modules into Vitest.
const sha256 = async (text: string) => {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(text)) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
};

describe("portable backup", () => {
  const state = {
    identities: [{ identity_id: "a", entity_type: "album", created_at: "today", tombstoned_at: null, canonical_name: "Album", added_at: null, added_at_source: null, query_rank: 1 }],
    favourites: [], listening_history: [], playlists: [], playlist_items: [], home_sections: [],
    app_settings: [{ key: "home.limit", value_json: "10", updated_at: "today" }],
  };

  it("round-trips an integrity-checked versioned archive", async () => {
    const archive = await createPortableBackup(state, sha256);
    expect(await parsePortableBackup(archive, sha256)).toEqual(state);
  });

  it("rejects tampered archives before restore", async () => {
    const archive = await createPortableBackup(state, sha256);
    const changed = archive.replace('"home.limit"', '"sonos.connection"');
    await expect(parsePortableBackup(changed, sha256)).rejects.toThrow(/checksum/i);
  });

  it("rejects unsupported schema and oversized input", async () => {
    await expect(parsePortableBackup('{"version":99}', sha256)).rejects.toThrow(/version/i);
    await expect(parsePortableBackup("x".repeat(10_000_001), sha256)).rejects.toThrow(/limit/i);
  });

  it("never exports connection settings", async () => {
    const backup = await createPortableBackup({ ...state, app_settings: [...state.app_settings, { key: "sonos.connection", value_json: "secret", updated_at: "today" }] }, sha256);
    expect(await parsePortableBackup(backup, sha256)).toEqual(state);
  });
});
