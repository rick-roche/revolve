import type { SqlDatabase } from "../database/driver";
import { openAppDatabase } from "../database/expo-driver";
import { isValidSpeakerIPv4 } from "../domain/local-host";

const SETTING_KEY = "sonos.connection";

export interface SavedSonosConnection {
  selectedHost: string | null;
  selectedRoomName: string | null;
  knownHosts: string[];
}

export function readSonosConnection(db: SqlDatabase): SavedSonosConnection {
  const row = db
    .prepare("SELECT value_json FROM app_settings WHERE key = ?")
    .get(SETTING_KEY) as { value_json: string } | undefined;
  if (!row) {
    return { selectedHost: null, selectedRoomName: null, knownHosts: [] };
  }
  try {
    const value: unknown = JSON.parse(row.value_json);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Saved Sonos connection settings are corrupted.");
    }
    const parsed = value as Partial<SavedSonosConnection>;
    const knownHosts = Array.isArray(parsed.knownHosts)
      ? parsed.knownHosts.filter((h): h is string => typeof h === "string" && isValidSpeakerIPv4(h))
      : [];
    const selectedHost =
      typeof parsed.selectedHost === "string" && isValidSpeakerIPv4(parsed.selectedHost)
        ? parsed.selectedHost
        : knownHosts[0] ?? null;
    const selectedRoomName =
      typeof parsed.selectedRoomName === "string" && parsed.selectedRoomName.trim().length > 0
        ? parsed.selectedRoomName.trim()
        : null;
    return { selectedHost, selectedRoomName, knownHosts };
  } catch (error) {
    if (error instanceof Error && error.message === "Saved Sonos connection settings are corrupted.") {
      throw error;
    }
    throw new Error("Saved Sonos connection settings are corrupted.");
  }
}

export function writeSonosConnection(db: SqlDatabase, connection: SavedSonosConnection): void {
  const knownHosts = [...new Set(connection.knownHosts.filter(isValidSpeakerIPv4))];
  const selectedHost =
    connection.selectedHost && isValidSpeakerIPv4(connection.selectedHost)
      ? connection.selectedHost
      : knownHosts[0] ?? null;
  const payload: SavedSonosConnection = {
    selectedHost,
    selectedRoomName: connection.selectedRoomName?.trim() || null,
    knownHosts: selectedHost && !knownHosts.includes(selectedHost) ? [selectedHost, ...knownHosts] : knownHosts,
  };
  db.prepare(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(SETTING_KEY, JSON.stringify(payload), new Date().toISOString());
}

export function loadSavedSonosConnection(): SavedSonosConnection {
  const db = openAppDatabase();
  try {
    return readSonosConnection(db);
  } finally {
    db.close();
  }
}

export function saveSonosConnection(connection: SavedSonosConnection): void {
  const db = openAppDatabase();
  try {
    writeSonosConnection(db, connection);
  } finally {
    db.close();
  }
}
