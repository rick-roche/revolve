import type { PersonalState } from "../database/portable-backup";

type PickedBackup = { canceled: true } | { canceled: false; uri: string; size?: number };
type SafetyCopy = { uri: string; name: string };

export function createPersonalRestore(deps: {
  pick(): Promise<PickedBackup>;
  parse(uri: string): Promise<PersonalState>;
  createSafetyCopy(): Promise<SafetyCopy>;
  shareSafetyCopy(copy: SafetyCopy): Promise<void>;
  confirmSaved(copy: SafetyCopy, state: PersonalState): Promise<boolean>;
  restore(state: PersonalState): void;
  onStatus(message: string): void;
  onError(message: string): void;
}) {
  let busy = false;
  let generation = 0;
  return {
    cancel() { generation += 1; },
    async run() {
      if (busy) return;
      busy = true;
      const current = generation;
      const active = () => generation === current;
      try {
        const selected = await deps.pick();
        if (!active()) return;
        if (selected.canceled) {
          deps.onStatus("Restore canceled. No data was changed.");
          return;
        }
        if (!selected.uri) throw new Error("No backup file was selected.");
        if (selected.size !== undefined && selected.size > 10_000_000) {
          throw new Error("The selected backup exceeds the 10 MB limit.");
        }
        const state = await deps.parse(selected.uri);
        if (!active()) return;
        const copy = await deps.createSafetyCopy();
        if (!active()) return;
        await deps.shareSafetyCopy(copy);
        if (!active()) return;
        const confirmed = await deps.confirmSaved(copy, state);
        if (!active()) return;
        if (!confirmed) {
          deps.onStatus("Restore canceled. No data was changed.");
          return;
        }
        deps.restore(state);
        deps.onStatus("Restore complete. Your local personal data was replaced.");
      } catch (error) {
        if (active()) deps.onError(error instanceof Error ? `Restore failed: ${error.message}` : "Restore failed.");
      } finally {
        busy = false;
      }
    },
  };
}
