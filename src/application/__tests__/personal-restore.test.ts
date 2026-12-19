import { describe, expect, it } from "vitest";
import { createPersonalRestore } from "../personal-restore";
import type { PersonalState } from "../../database/portable-backup";

const state: PersonalState = {
  identities: [], favourites: [{ id: "synthetic" }], listening_history: [], playlists: [],
  playlist_items: [], home_sections: [], app_settings: [],
};

function harness(overrides: Partial<Parameters<typeof createPersonalRestore>[0]> = {}) {
  const restored: unknown[] = [];
  const messages: string[] = [];
  const statuses: string[] = [];
  const flow = createPersonalRestore({
    pick: async () => ({ canceled: false, uri: "synthetic://backup", size: 12 }),
    parse: async () => state,
    createSafetyCopy: async () => ({ uri: "synthetic://safety", name: "revolve-pre-restore-2026-12-19.json" }),
    shareSafetyCopy: async () => undefined,
    confirmSaved: async () => true,
    restore: value => { restored.push(value); },
    onStatus: message => { statuses.push(message); },
    onError: message => { messages.push(message); },
    ...overrides,
  });
  return { flow, restored, messages, statuses };
}

describe("personal restore confirmation", () => {
  it("does not restore when share resolves but the owner does not confirm saving", async () => {
    const { flow, restored, statuses } = harness({ confirmSaved: async () => false });
    await flow.run();
    expect(restored).toEqual([]);
    expect(statuses).toEqual(["Restore canceled. No data was changed."]);
  });

  it("reports completion after a successful restore", async () => {
    const { flow, restored, statuses } = harness();
    await flow.run();
    expect(restored).toEqual([state]);
    expect(statuses).toEqual(["Restore complete. Your local personal data was replaced."]);
  });

  it("reports picker cancellation without implying a backup was saved", async () => {
    const { flow, restored, statuses } = harness({ pick: async () => ({ canceled: true }) });
    await flow.run();
    expect(restored).toEqual([]);
    expect(statuses).toEqual(["Restore canceled. No data was changed."]);
  });

  it("requires a successful safety-copy share before asking for final confirmation", async () => {
    let confirmed = false;
    const { flow, restored, messages } = harness({
      shareSafetyCopy: async () => { throw new Error("share failed"); },
      confirmSaved: async () => { confirmed = true; return true; },
    });
    await flow.run();
    expect(confirmed).toBe(false);
    expect(restored).toEqual([]);
    expect(messages).toEqual(["Restore failed: share failed"]);
  });

  it("does not restore when safety-copy creation or sharing is unavailable", async () => {
    let shared = false;
    const { flow, restored, messages } = harness({
      createSafetyCopy: async () => { throw new Error("Sharing is unavailable; restore was not started."); },
      shareSafetyCopy: async () => { shared = true; },
    });
    await flow.run();
    expect(shared).toBe(false);
    expect(restored).toEqual([]);
    expect(messages).toEqual(["Restore failed: Sharing is unavailable; restore was not started."]);
  });

  it("prevents duplicate concurrent imports", async () => {
    let releasePick!: () => void;
    const { flow, restored } = harness({
      pick: () => new Promise(resolve => {
        releasePick = () => resolve({ canceled: false, uri: "synthetic://backup", size: 12 });
      }),
    });
    const first = flow.run();
    await flow.run();
    releasePick();
    await first;
    expect(restored).toEqual([state]);
  });

  it("does not restore after the route cancels while an operation is pending", async () => {
    let releaseShare!: () => void;
    let shareStarted!: () => void;
    const started = new Promise<void>(resolve => { shareStarted = resolve; });
    const { flow, restored } = harness({
      shareSafetyCopy: () => new Promise(resolve => { releaseShare = resolve; shareStarted(); }),
    });
    const running = flow.run();
    await started;
    flow.cancel();
    releaseShare();
    await running;
    expect(restored).toEqual([]);
  });

  it("does not restore invalid input", async () => {
    const { flow, restored, messages } = harness({ parse: async () => { throw new Error("invalid backup"); } });
    await flow.run();
    expect(restored).toEqual([]);
    expect(messages).toEqual(["Restore failed: invalid backup"]);
  });
});
