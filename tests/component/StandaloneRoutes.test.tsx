import { fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import * as mockReact from "react";
import { Text as mockText } from "react-native";
import SectionScreen from "../../app/section";
import HomeEditor from "../../app/home-editor";
import Integrations from "../../app/integrations";
import PersonalData from "../../app/personal-data";
import Settings from "../../app/settings";
import { openMobileLibrary } from "../../src/application/mobile-library";

const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => false);
const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => {
  return {
    useLocalSearchParams: jest.fn(),
    useFocusEffect: (callback: () => void | (() => void)) => mockReact.useEffect(callback, []),
    useRouter: () => ({ back: mockBack, canGoBack: mockCanGoBack, push: mockPush, replace: mockReplace }),
    Redirect: ({ href }: { href: string }) => mockReact.createElement(mockText, { testID: "redirect" }, href),
  };
});

jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: jest.fn(() => ({
    close: jest.fn(),
    getHomeRailPage: jest.fn(() => undefined),
    listHomeSections: jest.fn(() => []),
    listPlaylists: jest.fn(() => []),
    listBuiltinQueries: jest.fn(() => []),
    queries: { listAlbums: jest.fn(() => ({ items: [] })) },
    getReleaseDateCoverage: jest.fn(),
    getIntegrationPreferences: jest.fn(() => ({ lastFmEnabled: false, musicBrainzEnabled: false, observationEnabled: false })),
    setIntegrationPreferences: jest.fn(),
    getLastFmSyncStatus: jest.fn(() => ({ lastSyncedAt: null, status: null, matchedCount: 0, unmatchedCount: 0, totalObservations: 0, updatedAt: null })),
    getPendingEnrichmentCount: jest.fn(() => 0),
    loadLastFmCredentials: jest.fn(async () => null),
    saveLastFmCredentials: jest.fn(async () => undefined),
    clearLastFmCredentials: jest.fn(async () => undefined),
    syncLastFmHistory: jest.fn(async () => ({ status: "complete", imported: 0, matched: 0, unmatched: 0, lastSyncedAt: "" })),
    enrichAlbumReleaseDates: jest.fn(async () => ({ status: "completed", enriched: 0, pending: 0 })),
  })),
}));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: jest.fn(() => jest.fn()) }));
jest.mock("../../src/components/SonosArtwork", () => ({
  SonosArtwork: ({ label }: { label: string }) => mockReact.createElement(mockText, null, label),
}));

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

describe("standalone route demo-mode boundary", () => {
  const originalDev = (globalThis as typeof globalThis & { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({});
    setDevMode(false);
  });

  afterAll(() => setDevMode(originalDev ?? true));

  it.each([
    ["section", SectionScreen],
    ["Home editor", HomeEditor],
    ["integrations", Integrations],
  ] as const)("redirects release %s requests containing demo before opening a library", async (_name, Route) => {
    params.mockReturnValue({ mode: ["cached", "demo"], railId: "recently-added" });

    await render(<Route />);

    expect(screen.getByTestId("redirect")).toHaveTextContent("/");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it.each([
    ["Home editor", HomeEditor],
    ["integrations", Integrations],
  ] as const)("rejects an explicit demo prop for %s before opening a library", async (_name, Route) => {
    params.mockReturnValue({ mode: "cached" });

    await render(<Route mode="demo" />);

    expect(screen.getByTestId("redirect")).toHaveTextContent("/");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it("preserves supplied-mode precedence for other inputs", async () => {
    params.mockReturnValue({ mode: "demo" });

    await render(<HomeEditor mode="cached" />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });

  it("keeps demo journeys available in development", async () => {
    setDevMode(true);
    params.mockReturnValue({ mode: ["cached", "demo"], railId: "recently-added" });

    await render(<SectionScreen />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("demo");
  });

  it.each([
    ["section", SectionScreen],
    ["Home editor", HomeEditor],
    ["integrations", Integrations],
  ] as const)("keeps non-demo %s links functional in release", async (_name, Route) => {
    params.mockReturnValue({ mode: "cached", railId: "recently-added" });

    await render(<Route />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });
});

describe("Settings child Back", () => {
  it.each([Integrations, PersonalData])("uses history when available and otherwise opens Settings (%p)", async Route => {
    mockBack.mockClear();
    mockReplace.mockClear();
    params.mockReturnValue({});
    mockCanGoBack.mockReturnValueOnce(true);
    await render(<Route />);

    const back = screen.getByRole("button", { name: "Back" });
    await fireEvent.press(back);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();

    await fireEvent.press(back);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/settings");
  });
});

describe("Settings Back", () => {
  it("uses history when available and otherwise returns to Home", async () => {
    mockBack.mockClear();
    mockReplace.mockClear();
    mockCanGoBack.mockReturnValueOnce(true).mockReturnValueOnce(false);

    await render(<Settings />);

    const back = screen.getByRole("button", { name: "Back" });
    await fireEvent.press(back);
    expect(mockBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(back);
    expect(mockReplace).toHaveBeenCalledWith("/");
  });
});

describe("SectionScreen Random labels navigation", () => {
  it("shows Refresh for random-labels and navigates with labelId", async () => {
    mockPush.mockClear();
    params.mockReturnValue({ mode: "cached", railId: "random-labels" });
    openLibrary.mockReturnValueOnce({
      close: jest.fn(),
      getHomeRailPage: jest.fn(() => ({
        id: "random-labels",
        title: "Random labels",
        entity: "label",
        isRandom: true,
        totalMatches: 1,
        nextCursor: null,
        revision: "rev-1",
        seed: "seed-1",
        items: [{ id: "label-1", entity: "label", title: "Blue Note", subtitle: "2 albums", artworkUri: null, artworkUris: [] }],
      })),
      refreshHomeRail: jest.fn(),
    } as unknown as ReturnType<typeof openMobileLibrary>);

    await render(<SectionScreen />);

    expect(await screen.findByRole("button", { name: "Refresh" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Blue Note, 2 albums" }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/library",
      params: expect.objectContaining({ mode: "cached", labelId: "label-1", selectionId: expect.any(String) }),
    });
  });
});
