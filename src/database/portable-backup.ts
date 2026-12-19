export const MAX_BACKUP_BYTES = 10_000_000;
const tables = ["identities", "favourites", "listening_history", "playlists", "playlist_items", "home_sections", "app_settings"] as const;
export type PersonalState = Record<(typeof tables)[number], Record<string, unknown>[]>;
const excludedSettings = new Set(["sonos.connection", "installation_id"]);
function safeState(value: unknown): value is PersonalState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return tables.every(table => Array.isArray(record[table]) && record[table].every(row =>
    row !== null && typeof row === "object" && !Array.isArray(row) &&
    Object.values(row).every(item => item === null || ["string", "number", "bigint"].includes(typeof item)),
  )) && Object.keys(record).every(key => (tables as readonly string[]).includes(key));
}
export type Sha256 = (text: string) => Promise<string>;
export async function createPortableBackup(state: PersonalState, sha256: Sha256): Promise<string> {
  const filtered = { ...state, app_settings: state.app_settings.filter(row => typeof row.key === "string" && !excludedSettings.has(row.key)) };
  if (!safeState(filtered)) throw new Error("Personal data cannot be exported.");
  const archive = JSON.stringify({ format: "revolve-personal-backup", version: 1, checksum: await sha256(JSON.stringify(filtered)), data: filtered });
  if (new TextEncoder().encode(archive).length > MAX_BACKUP_BYTES) throw new Error("Backup exceeds the 10 MB limit.");
  return archive;
}
export async function parsePortableBackup(text: string, sha256: Sha256): Promise<PersonalState> {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error("Backup exceeds the 10 MB limit.");
  let archive: unknown;
  try { archive = JSON.parse(text); } catch { throw new Error("Backup is not valid JSON."); }
  if (!archive || typeof archive !== "object") throw new Error("Invalid backup archive.");
  const item = archive as Record<string, unknown>;
  if (item.format !== "revolve-personal-backup" || item.version !== 1) throw new Error("Unsupported backup version.");
  if (!safeState(item.data)) throw new Error("Invalid personal backup schema.");
  if (typeof item.checksum !== "string" || await sha256(JSON.stringify(item.data)) !== item.checksum) throw new Error("Backup checksum mismatch.");
  if (item.data.app_settings.some(row => typeof row.key !== "string" || excludedSettings.has(row.key))) throw new Error("Backup contains excluded settings.");
  return item.data;
}
