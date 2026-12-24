import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { AppState } from "react-native";
import { openMobileLibrary } from "../../src/application/mobile-library";
import Integrations from "../../app/integrations";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({})),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, replace: jest.fn() }),
  Redirect: () => null,
}));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function library(overrides: Record<string, unknown> = {}) {
  const close = jest.fn();
  return {
    close,
    getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: false, musicBrainzEnabled: false, observationEnabled: false })),
    setIntegrationPreferences: jest.fn(),
    getLastFmSyncStatus: jest.fn(() => ({ lastSyncedAt: null, status: null, matchedCount: 0, unmatchedCount: 0, totalObservations: 0, updatedAt: null })),
    loadLastFmCredentials: jest.fn(async () => null),
    saveLastFmCredentials: jest.fn(async () => undefined),
    clearLastFmCredentials: jest.fn(async () => undefined),
    syncLastFmHistory: jest.fn(async () => ({ status: "complete", imported: 0, matched: 0, unmatched: 0, lastSyncedAt: "" })),
    getPendingEnrichmentCount: jest.fn(() => 0),
    enrichAlbumReleaseDates: jest.fn(async () => ({ status: "completed", processed: 0, remaining: 0 })),
    importPortableHistory: jest.fn(async () => ({ imported: 1, matched: 1, unmatched: 0 })),
    getReleaseDateCoverage: jest.fn(() => ({
      knownOriginalDate: 1, totalAlbums: 1, unknownOriginalDate: 0, overriddenCount: 0, cachedNegativeOrAmbiguous: 0,
    })),
    getLabelCoverage: jest.fn(() => ({ knownLabel: 0, totalAlbums: 1, unknownLabel: 1, overriddenCount: 0, cachedNegativeOrAmbiguous: 0 })),
    getPendingLabelEnrichmentCount: jest.fn(() => 1),
    enrichAlbumLabels: jest.fn(async () => ({ status: "completed", processed: 1, remaining: 0 })),
    queries: { listAlbums: jest.fn(() => ({ items: [] })) },
    ...overrides,
  };
}

describe("Integrations route coverage hydration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({});
    openLibrary.mockReturnValue(library() as ReturnType<typeof openMobileLibrary>);
  });

  it("reports zero albums as genuine zero coverage", async () => {
    openLibrary.mockReturnValue(library({
      getReleaseDateCoverage: jest.fn(() => ({
        knownOriginalDate: 0, totalAlbums: 0, unknownOriginalDate: 0, overriddenCount: 0, cachedNegativeOrAmbiguous: 0,
      })),
    }) as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);

    expect(screen.getByText("0 / 0 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
  });

  it.each(["open", "read"] as const)("shows a sanitized retryable failure when library %s fails", async failure => {
    const first = library({
      ...(failure === "read" ? { getReleaseDateCoverage: jest.fn(() => { throw new Error("SQLITE_FAIL /private/catalogue.db secret"); }) } : {}),
    });
    const replacement = library();
    if (failure === "open") openLibrary.mockImplementationOnce(() => { throw new Error("SQLITE_FAIL /private/catalogue.db secret"); });
    else openLibrary.mockReturnValueOnce(first as ReturnType<typeof openMobileLibrary>);
    openLibrary.mockReturnValue(replacement as ReturnType<typeof openMobileLibrary>);

    const view = await render(<Integrations />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(screen.getByText("Release date coverage unavailable. Try again when the local library is available.")).toBeTruthy();
    expect(screen.queryAllByText(/SQLITE_FAIL|catalogue\.db|private-token/)).toHaveLength(0);
    await fireEvent.press(screen.getByRole("button", { name: "Retry coverage" }));
    expect(screen.getByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    expect(first.close).toHaveBeenCalledTimes(failure === "read" ? 1 : 0);
    await view.unmount();
    await waitFor(() => expect(replacement.close).toHaveBeenCalledTimes(1));
  });

  it("closes and replaces the previous library when mode changes", async () => {
    const cached = library();
    const demo = library();
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = await render(<Integrations mode="cached" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    await view.rerender(<Integrations mode="demo" />);

    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(openLibrary).toHaveBeenNthCalledWith(2, "demo");
    expect(screen.getByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    await view.unmount();
    await waitFor(() => expect(demo.close).toHaveBeenCalledTimes(1));
  });

  it("keeps an in-flight import library open and ignores its result after mode changes", async () => {
    let resolveImport!: (counts: { imported: number; matched: number; unmatched: number }) => void;
    const pendingImport = new Promise<{ imported: number; matched: number; unmatched: number }>(resolve => { resolveImport = resolve; });
    const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      headers: new Headers(),
      body: null,
      text: async () => "{}",
    } as Response);
    const cached = library({ importPortableHistory: jest.fn(() => pendingImport) });
    const demo = library();
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = await render(<Integrations mode="cached" />);
    await fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    await fireEvent.changeText(screen.getByLabelText("Portable history HTTPS URL"), "https://example.com/history.json");
    await fireEvent.press(screen.getByRole("button", { name: "Import from HTTPS URL" }));

    await view.rerender(<Integrations mode="demo" />);
    expect(cached.close).not.toHaveBeenCalled();
    await act(async () => resolveImport({ imported: 1, matched: 1, unmatched: 0 }));
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Imported 1; matched 1; unmatched 0.")).toBeNull();
    await view.unmount();
    expect(demo.close).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it("defers closing an in-flight import library until the operation settles after unmount", async () => {
    let resolveImport!: (counts: { imported: number; matched: number; unmatched: number }) => void;
    const pendingImport = new Promise<{ imported: number; matched: number; unmatched: number }>(resolve => { resolveImport = resolve; });
    const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      headers: new Headers(),
      body: null,
      text: async () => "{}",
    } as Response);
    const cached = library({ importPortableHistory: jest.fn(() => pendingImport) });
    openLibrary.mockReturnValue(cached as ReturnType<typeof openMobileLibrary>);
    const view = await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    await fireEvent.changeText(screen.getByLabelText("Portable history HTTPS URL"), "https://example.com/history.json");
    await fireEvent.press(screen.getByRole("button", { name: "Import from HTTPS URL" }));

    await view.unmount();
    expect(cached.close).not.toHaveBeenCalled();
    await act(async () => resolveImport({ imported: 1, matched: 1, unmatched: 0 }));
    expect(cached.close).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it("persists opt-in preferences and wires secure credentials, sync, and enrichment controls", async () => {
    const client = library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: true, observationEnabled: false })),
      loadLastFmCredentials: jest.fn(async () => ({ username: "listener", apiKey: "never-render-this" })),
      getPendingEnrichmentCount: jest.fn(() => 1),
    });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");

    expect(screen.getByDisplayValue("listener")).toBeTruthy();
    expect(screen.queryByText("never-render-this")).toBeNull();
    await fireEvent.press(screen.getByRole("switch", { name: "Foreground playback observation" }));
    expect(client.setIntegrationPreferences).toHaveBeenCalledWith({
      lastFmEnabled: true, musicBrainzEnabled: true, observationEnabled: true,
    });
    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await screen.findByText(/Last.fm sync complete/);
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));
    await screen.findByText("MusicBrainz enrichment complete.");
    expect(client.syncLastFmHistory).toHaveBeenCalledTimes(1);
    expect(client.enrichAlbumReleaseDates).toHaveBeenCalledTimes(1);
    expect(client.enrichAlbumLabels).toHaveBeenCalledTimes(1);
    expect(client.enrichAlbumReleaseDates.mock.invocationCallOrder[0]).toBeLessThan(client.enrichAlbumLabels.mock.invocationCallOrder[0]!);
  });

  it("shows enabled state and persisted integration health even before the first successful sync", async () => {
    const client = library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: true, observationEnabled: false })),
      getLastFmSyncStatus: jest.fn(() => ({
        lastSyncedAt: null, status: "incomplete", matchedCount: 3, unmatchedCount: 2,
        totalObservations: 5, updatedAt: "2026-06-01T12:00:00.000Z",
      })),
      getPendingEnrichmentCount: jest.fn(() => 4),
    });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);

    expect(await screen.findByText(/Sync incomplete/)).toBeTruthy();
    expect(screen.getByText(/Last recorded attempt: 2026-06-01T12:00:00.000Z/)).toBeTruthy();
    expect(screen.getByText("4 release dates · 1 record labels pending lookup.")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("saves and clears Last.fm credentials without rendering the API key", async () => {
    const client = library();
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    await fireEvent.changeText(screen.getByLabelText("Last.fm username"), "listener");
    await fireEvent.changeText(screen.getByLabelText("Last.fm API key"), "private-api-key");
    await fireEvent.press(screen.getByRole("button", { name: "Save Last.fm credentials" }));
    await waitFor(() => expect(screen.getAllByText(/Credentials saved for listener\./).length).toBeGreaterThan(0));
    expect(client.saveLastFmCredentials).toHaveBeenCalledWith({ username: "listener", apiKey: "private-api-key" });
    expect(screen.queryByText(/private-api-key/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Clear Last.fm credentials" }));
    await screen.findByText("Last.fm credentials cleared.");
    expect(client.clearLastFmCredentials).toHaveBeenCalledTimes(1);
  });

  it("automatically continues an incomplete Last.fm sync and sanitizes failures", async () => {
    const continuation = { page: 2 } as never;
    const syncLastFmHistory = jest.fn()
      .mockResolvedValueOnce({ status: "incomplete", imported: 2, continuation, priorRecords: [] })
      .mockResolvedValueOnce({ status: "complete", imported: 3, matched: 2, unmatched: 1, lastSyncedAt: "now" });
    const client = library({ syncLastFmHistory });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await screen.findByText(/Last.fm sync complete: imported 3/);
    expect(syncLastFmHistory).toHaveBeenCalledTimes(2);
    expect(syncLastFmHistory.mock.calls[1]?.[0]).toMatchObject({ continuation });

    syncLastFmHistory.mockRejectedValueOnce(new Error("PRIVATE /secret/provider response"));
    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await screen.findByText("The integration request failed. Please try again.");
    expect(screen.queryByText(/PRIVATE|provider response|\/secret\//)).toBeNull();
    expect(screen.getByText("The integration request failed. Please try again.")).toBeTruthy();
  });

  it("shows enrichment progress and refreshes coverage and pending count", async () => {
    const getReleaseDateCoverage = jest.fn()
      .mockReturnValueOnce({ knownOriginalDate: 1, totalAlbums: 1, unknownOriginalDate: 0, overriddenCount: 0, cachedNegativeOrAmbiguous: 0 })
      .mockReturnValue({ knownOriginalDate: 2, totalAlbums: 3, unknownOriginalDate: 1, overriddenCount: 0, cachedNegativeOrAmbiguous: 0 });
    let finishEnrichment!: () => void;
    const enrichAlbumReleaseDates = jest.fn(({ onProgress }: { onProgress: (value: { processed: number; total: number; currentAlbum: string }) => void }) => {
      onProgress({ processed: 1, total: 2, currentAlbum: "A record" });
      return new Promise(resolve => { finishEnrichment = () => resolve({ status: "completed", processed: 1, remaining: 0 }); });
    });
    const client = library({ getReleaseDateCoverage, getPendingEnrichmentCount: jest.fn().mockReturnValueOnce(5).mockReturnValue(4), enrichAlbumReleaseDates });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));
    expect(screen.getByText("Release dates: 1: A record…")).toBeTruthy();
    await act(async () => finishEnrichment());
    await screen.findByText("MusicBrainz enrichment complete.");
    expect(screen.getByText("2 / 3 known original dates · 1 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    expect(screen.getByText("4 release dates · 1 record labels pending lookup.")).toBeTruthy();
  });

  it("shows record-label coverage and runs opt-in label enrichment", async () => {
    const getLabelCoverage = jest.fn()
      .mockReturnValueOnce({ knownLabel: 0, totalAlbums: 2, unknownLabel: 2, overriddenCount: 0, cachedNegativeOrAmbiguous: 0 })
      .mockReturnValue({ knownLabel: 1, totalAlbums: 2, unknownLabel: 1, overriddenCount: 0, cachedNegativeOrAmbiguous: 0 });
    const getPendingLabelEnrichmentCount = jest.fn().mockReturnValueOnce(2).mockReturnValue(1);
    const enrichAlbumLabels = jest.fn()
      .mockResolvedValueOnce({ status: "completed", processed: 1, remaining: 1 })
      .mockResolvedValueOnce({ status: "completed", processed: 1, remaining: 0 });
    const client = library({ getLabelCoverage, getPendingLabelEnrichmentCount, enrichAlbumLabels });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);
    await screen.findByText("0 / 2 known labels · 2 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));

    await screen.findByText("MusicBrainz enrichment complete.");
    expect(enrichAlbumLabels).toHaveBeenCalledWith(expect.objectContaining({ maxItems: 25 }));
    expect(screen.getByText("1 / 2 known labels · 1 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    expect(getLabelCoverage.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(getPendingLabelEnrichmentCount.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("skips release-date enrichment when no dates are pending and continues with record labels", async () => {
    const getPendingEnrichmentCount = jest.fn(() => 0);
    const enrichAlbumReleaseDates = jest.fn(async () => ({ status: "completed" as const, processed: 0, remaining: 0 }));
    const enrichAlbumLabels = jest.fn(async () => ({ status: "completed" as const, processed: 1, remaining: 0 }));
    const client = library({ getPendingEnrichmentCount, enrichAlbumReleaseDates, enrichAlbumLabels });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));

    await screen.findByText("MusicBrainz enrichment complete.");
    expect(enrichAlbumReleaseDates).not.toHaveBeenCalled();
    expect(enrichAlbumLabels).toHaveBeenCalledTimes(1);
  });

  it("stops a non-progressing release-date batch loop", async () => {
    const enrichAlbumReleaseDates = jest.fn(async () => ({ status: "completed" as const, processed: 0, remaining: 1 }));
    const enrichAlbumLabels = jest.fn(async () => ({ status: "completed" as const, processed: 1, remaining: 0 }));
    const client = library({ getPendingEnrichmentCount: jest.fn(() => 1), enrichAlbumReleaseDates, enrichAlbumLabels });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));

    await screen.findByText("MusicBrainz enrichment complete.");
    expect(enrichAlbumReleaseDates).toHaveBeenCalledTimes(1);
    expect(enrichAlbumLabels).toHaveBeenCalledTimes(1);
  });

  it("cancels release-date enrichment without starting the record-label phase", async () => {
    let finishEnrichment!: (result: { status: "cancelled"; processed: number; remaining: number }) => void;
    let signal: AbortSignal | undefined;
    const enrichAlbumReleaseDates = jest.fn(({ signal: incoming }: { signal: AbortSignal }) => {
      signal = incoming;
      return new Promise<{ status: "cancelled"; processed: number; remaining: number }>(resolve => {
        finishEnrichment = resolve;
      });
    });
    const enrichAlbumLabels = jest.fn(async () => ({ status: "completed" as const, processed: 1, remaining: 0 }));
    const client = library({ getPendingEnrichmentCount: jest.fn(() => 1), enrichAlbumReleaseDates, enrichAlbumLabels });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);

    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Cancel enrichment" }));
    expect(signal?.aborted).toBe(true);

    await act(async () => finishEnrichment({ status: "cancelled", processed: 0, remaining: 1 }));
    await screen.findByText("MusicBrainz enrichment cancelled.");
    expect(enrichAlbumLabels).not.toHaveBeenCalled();
  });

  it("continues enrichment batches and reports sanitized provider failures inline", async () => {
    const enrichAlbumReleaseDates = jest.fn()
      .mockResolvedValueOnce({ status: "completed", processed: 25, remaining: 30 })
      .mockResolvedValueOnce({ status: "completed", processed: 25, remaining: 5 })
      .mockResolvedValueOnce({ status: "failed", processed: 0, remaining: 5, message: "Could not enrich release dates from MusicBrainz. Check your connection and try again." });
    const client = library({ getPendingEnrichmentCount: jest.fn(() => 60), enrichAlbumReleaseDates });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "MusicBrainz album data" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));
    await screen.findByText("Could not enrich release dates from MusicBrainz. Check your connection and try again.");
    expect(enrichAlbumReleaseDates).toHaveBeenCalledTimes(3);
    expect(enrichAlbumReleaseDates.mock.calls.every(([options]) => options.maxItems === 25)).toBe(true);
    expect(client.getReleaseDateCoverage.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(client.getPendingEnrichmentCount.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/PRIVATE|\/secret\//)).toBeNull();
  });

  it("aborts an in-flight sync on background and defers closing until settlement", async () => {
    let onChange: ((state: string) => void) | undefined;
    const addListener = jest.spyOn(AppState, "addEventListener").mockImplementation(((_type: string, listener: (state: string) => void) => {
      onChange = listener;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener);
    let settle!: () => void;
    let signal: AbortSignal | undefined;
    const client = library({ syncLastFmHistory: jest.fn(({ signal: incoming }: { signal: AbortSignal }) => {
      signal = incoming;
      return new Promise(resolve => { settle = () => resolve({ status: "cancelled" }); });
    }) });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    const view = await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    await fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await view.unmount();
    expect(client.close).not.toHaveBeenCalled();
    await act(async () => onChange?.("background"));
    expect(signal?.aborted).toBe(true);
    expect(client.close).not.toHaveBeenCalled();
    await act(async () => settle());
    expect(client.close).toHaveBeenCalledTimes(1);
    addListener.mockRestore();
  });

  it("runs Last.fm sync and MusicBrainz enrichment simultaneously with independent cancellation", async () => {
    let resolveLastFm!: (value: { status: "cancelled" }) => void;
    let resolveMusicBrainz!: (value: { status: "completed"; processed: number; remaining: number }) => void;
    let lastFmSignal: AbortSignal | undefined;
    let musicBrainzSignal: AbortSignal | undefined;

    const client = library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: true, observationEnabled: false })),
      getPendingEnrichmentCount: jest.fn(() => 1),
      syncLastFmHistory: jest.fn(({ signal }: { signal: AbortSignal }) => {
        lastFmSignal = signal;
        return new Promise<{ status: "cancelled" }>(resolve => { resolveLastFm = resolve; });
      }),
      enrichAlbumReleaseDates: jest.fn(({ signal, onProgress }: { signal: AbortSignal; onProgress: (v: { processed: number; total: number; currentAlbum: string }) => void }) => {
        musicBrainzSignal = signal;
        onProgress({ processed: 1, total: 4, currentAlbum: "Kind of Blue" });
        return new Promise<{ status: "completed"; processed: number; remaining: number }>(resolve => { resolveMusicBrainz = resolve; });
      }),
    });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");

    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await fireEvent.press(screen.getByRole("button", { name: "Enrich album data" }));

    expect(screen.getByRole("button", { name: "Cancel Last.fm sync" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel enrichment" })).toBeTruthy();
    expect(screen.getByText("Release dates: 1: Kind of Blue…")).toBeTruthy();
    expect(lastFmSignal?.aborted).toBe(false);
    expect(musicBrainzSignal?.aborted).toBe(false);

    await fireEvent.press(screen.getByRole("button", { name: "Cancel Last.fm sync" }));
    expect(lastFmSignal?.aborted).toBe(true);
    expect(musicBrainzSignal?.aborted).toBe(false);

    await act(async () => resolveLastFm({ status: "cancelled" }));
    await screen.findByText("Last.fm sync cancelled.");
    expect(screen.getByRole("button", { name: "Cancel enrichment" })).toBeTruthy();
    expect(musicBrainzSignal?.aborted).toBe(false);

    await act(async () => resolveMusicBrainz({ status: "completed", processed: 4, remaining: 0 }));
    await screen.findByText("MusicBrainz enrichment complete.");
  });

  it("preserves Last.fm continuation when rate-limited mid-sync so the user can resume", async () => {
    const continuation = { from: 0, to: 1000, nextPage: 6, totalPages: 10, pageSize: 200, total: 2000 };
    const syncLastFmHistory = jest.fn()
      .mockResolvedValueOnce({ status: "incomplete", imported: 1000, matched: 500, unmatched: 500, continuation, priorRecords: [] })
      .mockResolvedValueOnce({ status: "failed", code: "rate-limited", message: "Last.fm rate limit reached. Wait a moment and try again." })
      .mockResolvedValueOnce({ status: "complete", imported: 1000, matched: 500, unmatched: 500, lastSyncedAt: "now" });
    const client = library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: false, observationEnabled: false })),
      syncLastFmHistory,
    });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await screen.findByRole("button", { name: "Sync Last.fm now" });

    await fireEvent.press(screen.getByRole("button", { name: "Sync Last.fm now" }));
    await screen.findByText("Last.fm rate limit reached. Wait a moment and try again.");
    const resumeButton = screen.getByRole("button", { name: "Continue Last.fm sync" });
    expect(resumeButton).toBeTruthy();

    await fireEvent.press(resumeButton);
    await screen.findByText(/Last.fm sync complete/);
    expect(syncLastFmHistory).toHaveBeenCalledTimes(3);
    expect(syncLastFmHistory.mock.calls[2]?.[0]).toMatchObject({ continuation });
  });

  it("hydrates a persisted Last.fm continuation checkpoint on mount so sync resumes after leaving the screen", async () => {
    const continuation = { from: 0, to: 1000, nextPage: 6, totalPages: 10, pageSize: 200, total: 2000 };
    const syncLastFmHistory = jest.fn().mockResolvedValueOnce({
      status: "complete", imported: 1000, matched: 500, unmatched: 500, lastSyncedAt: "now",
    });
    const client = library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: false, observationEnabled: false })),
      getLastFmSyncStatus: jest.fn(() => ({
        lastSyncedAt: null, status: "incomplete", matchedCount: 500, unmatchedCount: 500, totalObservations: 1000, updatedAt: "now", continuation,
      })),
      syncLastFmHistory,
    });
    openLibrary.mockReturnValue(client as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);
    expect(await screen.findByText(/Sync paused at page 5 of 10/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Continue Last.fm sync" }));
    await screen.findByText(/Last.fm sync complete/);
    expect(syncLastFmHistory).toHaveBeenCalledWith(expect.objectContaining({ continuation }));
  });
});

describe("portable history import", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({});
    openLibrary.mockReturnValue(library() as ReturnType<typeof openMobileLibrary>);
  });

  it("offers file and HTTPS URL import without requiring pasted history", async () => {
    openLibrary.mockReturnValue(library({
      getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: true, musicBrainzEnabled: false, observationEnabled: false })),
    }) as ReturnType<typeof openMobileLibrary>);
    await render(<Integrations />);

    expect(screen.getByRole("button", { name: "Choose history file" })).toBeTruthy();
    expect(screen.getByLabelText("Portable history HTTPS URL")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import from HTTPS URL" })).toBeTruthy();
    expect(screen.queryByLabelText("Portable history JSON or CSV")).toBeNull();
    expect(screen.queryByRole("button", { name: "Import JSON" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import CSV" })).toBeNull();
  });
});
