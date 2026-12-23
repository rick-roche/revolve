import { describe, expect, it, vi } from "vitest";
import { createBackgroundSyncOpportunity } from "../background-sync-opportunity";

describe("background sync opportunity", () => {
  it("runs enabled integration work and closes the library", async () => {
    const events: string[] = [];
    const opportunity = createBackgroundSyncOpportunity(() => ({
      getIntegrationPreferences: () => ({ lastFmEnabled: true, musicBrainzEnabled: true }),
      syncLastFmHistory: async () => { events.push("lastfm"); },
      refresh: async () => { events.push("catalogue"); },
      enrichAlbumReleaseDates: async () => { events.push("musicbrainz"); },
      close: () => { events.push("close"); },
    }));

    await opportunity();

    expect(events).toEqual(["lastfm", "catalogue", "musicbrainz", "close"]);
  });

  it("closes the library when opening or processing fails", async () => {
    const close = vi.fn();
    const opportunity = createBackgroundSyncOpportunity(() => ({
      getIntegrationPreferences: () => { throw new Error("failure"); },
      syncLastFmHistory: async () => {},
      refresh: async () => {},
      enrichAlbumReleaseDates: async () => {},
      close,
    }));

    await expect(opportunity()).resolves.toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });
});
