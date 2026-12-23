import { describe, expect, it, vi } from "vitest";
import { createSyncOpportunityCoordinator } from "../sync-opportunity-coordinator";
import { runSyncJobExclusive } from "../sync-job-lock";

describe("sync opportunity coordinator", () => {
  it("runs enabled sync work serially once when resume events overlap", async () => {
    const events: string[] = [];
    let releaseLastFm: (() => void) | undefined;
    const coordinator = createSyncOpportunityCoordinator({
      syncLastFm: () => new Promise<void>(resolve => {
        events.push("lastfm:start");
        releaseLastFm = () => { events.push("lastfm:end"); resolve(); };
      }),
      refreshCatalogue: async () => { events.push("catalogue"); },
      enrichCatalogue: async () => { events.push("enrichment"); },
    });

    const first = coordinator.onResume({ lastFmEnabled: true, musicBrainzEnabled: true });
    const second = coordinator.onResume({ lastFmEnabled: true, musicBrainzEnabled: true });
    expect(events).toEqual(["lastfm:start"]);
    releaseLastFm?.();
    await Promise.all([first, second]);
    expect(events).toEqual(["lastfm:start", "lastfm:end", "catalogue", "enrichment"]);
  });

  it("does not run disabled integrations", async () => {
    const syncLastFm = vi.fn(async () => {});
    const refreshCatalogue = vi.fn(async () => {});
    const enrichCatalogue = vi.fn(async () => {});
    const coordinator = createSyncOpportunityCoordinator({ syncLastFm, refreshCatalogue, enrichCatalogue });

    await coordinator.onResume({ lastFmEnabled: false, musicBrainzEnabled: false });

    expect(syncLastFm).not.toHaveBeenCalled();
    expect(refreshCatalogue).toHaveBeenCalledOnce();
    expect(enrichCatalogue).not.toHaveBeenCalled();
  });

  it("prevents lifecycle and manual runs from overlapping the same sync job", async () => {
    let release: (() => void) | undefined;
    const active: string[] = [];
    const manual = runSyncJobExclusive("lastfm", () => new Promise<void>(resolve => {
      active.push("manual");
      release = () => { active.pop(); resolve(); };
    }));
    const coordinator = createSyncOpportunityCoordinator({
      syncLastFm: async () => {
        active.push("lifecycle");
        active.pop();
      },
      refreshCatalogue: async () => {},
      enrichCatalogue: async () => {},
    });
    await coordinator.onResume({ lastFmEnabled: true, musicBrainzEnabled: false });

    expect(active).toEqual(["manual"]);
    release?.();
    expect(await manual).toBe(true);
  });
});
