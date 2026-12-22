import { fireEvent, render, screen } from "@testing-library/react-native";
import { useEffect } from "react";
import { useRouter } from "expo-router";
import { Appearance } from "react-native";
import { openMobileLibrary } from "../../src/application/mobile-library";
import Settings from "../../app/settings";
import RootLayout from "../../app/_layout";

let mockExpoConfig: { version: string } | null = { version: "2.3.4" };
const mockUseEffect = useEffect;
const mockClose = jest.fn();
const mockSetColorScheme = jest.fn();

jest.mock("expo-router", () => ({
  Stack: () => null,
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((callback: () => void | (() => void)) => mockUseEffect(callback, [callback])),
}));
jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: jest.fn(),
}));
jest.mock("../../src/application/sonos-connection-store", () => ({
  loadSavedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
  saveSonosConnection: jest.fn(),
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { get expoConfig() { return mockExpoConfig; } },
}));

describe("Settings route", () => {
  const push = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Appearance, "setColorScheme").mockImplementation(mockSetColorScheme);
    (useRouter as jest.Mock).mockReturnValue({ push });
    mockExpoConfig = { version: "2.3.4" };
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      setAppearancePreference: jest.fn(),
      getCatalogueRevision: jest.fn().mockReturnValue({
        publishedAt: "2026-12-19T10:00:00.000Z",
        albumCount: 2,
        artistCount: 3,
        trackCount: 4,
      }),
      close: mockClose,
    });
  });

  it("shows the configured app version", async () => {
    await render(<Settings />);

    expect(screen.getByText("Version: 2.3.4")).toBeTruthy();
  });

  it("shows an accessible selected appearance and persists a new selection before applying it", async () => {
    const setAppearancePreference = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      setAppearancePreference,
      getCatalogueRevision: jest.fn(),
      close: mockClose,
    });

    await render(<Settings />);
    expect(screen.getByRole("radio", { name: "System" }).props.accessibilityState.checked).toBe(true);

    await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));

    expect(setAppearancePreference).toHaveBeenCalledWith("dark");
    expect(mockSetColorScheme).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState.checked).toBe(true);
    expect(screen.getByText("Appearance saved.")).toBeTruthy();
  });

  it("does not claim or apply an appearance choice when persistence fails", async () => {
    const setAppearancePreference = jest.fn(() => { throw new Error("private database detail"); });
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      setAppearancePreference,
      getCatalogueRevision: jest.fn(),
      close: mockClose,
    });

    await render(<Settings />);
    mockSetColorScheme.mockClear();
    await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));

    expect(mockSetColorScheme).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "System" }).props.accessibilityState.checked).toBe(true);
    expect(screen.getByText("Appearance could not be saved.")).toBeTruthy();
    expect(screen.queryByText(/private database detail/)).toBeNull();
  });

  it("restores the native appearance when a later Settings read succeeds", async () => {
    (openMobileLibrary as jest.Mock)
      .mockReturnValueOnce({
        getAppearancePreference: () => { throw new Error("launch read failure"); },
        close: mockClose,
      })
      .mockReturnValueOnce({
        getAppearancePreference: jest.fn().mockReturnValue("dark"),
        getCatalogueRevision: jest.fn(),
        close: mockClose,
      });

    await render(<RootLayout />);
    expect(mockSetColorScheme).not.toHaveBeenCalled();

    await render(<Settings />);

    expect(mockSetColorScheme).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState.checked).toBe(true);
    expect(screen.queryByText("Appearance could not be loaded.")).toBeNull();
  });

  it("reports a sanitized cleanup warning after loading and applying a saved appearance", async () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("dark"),
      getCatalogueRevision: jest.fn(),
      close: () => { throw new Error("private database detail"); },
    });

    await render(<Settings />);

    expect(mockSetColorScheme).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState.checked).toBe(true);
    expect(screen.getByText("Appearance applied, but could not be finalized.")).toBeTruthy();
    expect(screen.queryByText(/private database detail/)).toBeNull();
  });

  it("preserves the cleanup warning after a successful saved selection and application", async () => {
    const setAppearancePreference = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      setAppearancePreference,
      getCatalogueRevision: jest.fn(),
      close: () => { throw new Error("private database detail"); },
    });

    await render(<Settings />);
    await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));

    expect(setAppearancePreference).toHaveBeenCalledTimes(1);
    expect(mockSetColorScheme).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", { name: "Dark" }).props.accessibilityState.checked).toBe(true);
    expect(screen.getByText("Appearance applied, but could not be finalized.")).toBeTruthy();
    expect(screen.queryByText(/private database detail/)).toBeNull();
  });

  it("explicitly reports when version metadata is unavailable", async () => {
    mockExpoConfig = null;

    await render(<Settings />);

    expect(screen.getByText("Version: Version unavailable")).toBeTruthy();
  });

  it("navigates to the existing settings screens", async () => {
    await render(<Settings />);

    await fireEvent.press(screen.getByRole("link", { name: "History & enrichment" }));
    await fireEvent.press(screen.getByRole("link", { name: "Personal data" }));

    expect(push).toHaveBeenNthCalledWith(1, "/integrations");
    expect(push).toHaveBeenNthCalledWith(2, "/personal-data");
  });

  it("opens the cached Library without refreshing or selecting demo", async () => {
    const refresh = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: () => "system",
      getCatalogueRevision: () => undefined,
      refresh,
      close: mockClose,
    });

    await render(<Settings />);
    await fireEvent.press(screen.getByRole("link", { name: "Open Library to import or refresh" }));

    expect(push).toHaveBeenCalledWith("/library");
    expect(refresh).not.toHaveBeenCalled();
    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
  });

  it("shows the last published catalogue timestamp and counts", async () => {
    await render(<Settings />);

    expect(screen.getByText("Local diagnostics")).toBeTruthy();
    expect(screen.getByText("Last local catalogue")).toBeTruthy();
    expect(screen.getByText("Published: 2026-12-19T10:00:00.000Z")).toBeTruthy();
    expect(screen.getByText("Albums: 2 · Artists: 3 · Tracks: 4")).toBeTruthy();
    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it("omits malformed timestamps and only renders allowlisted local catalogue diagnostics", async () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: () => "system",
      getCatalogueRevision: () => ({
        revision: "private-revision", providerId: "provider-secret",
        publishedAt: "yesterday <script>private-token</script>",
        albumCount: 2, artistCount: 3, trackCount: 4,
        id: "private-id", hostname: "speaker.internal", path: "/private/catalogue.db",
        token: "private-token", uri: "sonos://private", listeningRecords: ["private-record"],
      }),
      close: mockClose,
    });

    await render(<Settings />);

    expect(screen.getByText("Local diagnostics")).toBeTruthy();
    expect(screen.queryByText(/yesterday|private-revision|provider-secret|private-id|speaker\.internal|catalogue\.db|private-token|sonos:|private-record/)).toBeNull();
    expect(screen.getByText("Catalogue status unavailable. Try again when the local library is available.")).toBeTruthy();
  });

  it("shows an honest empty state when no catalogue has been published", async () => {
    const close = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getCatalogueRevision: jest.fn().mockReturnValue(undefined),
      close,
    });

    await render(<Settings />);

    expect(screen.getByText("No local catalogue has been published yet.")).toBeTruthy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("shows an error state when local catalogue metadata cannot be read", async () => {
    const close = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getCatalogueRevision: jest.fn(() => { throw new Error("SQLITE_FAIL /private/app/catalogue.db private-token speaker.internal sonos://host revision-123 provider-456 listening-record"); }),
      close,
    });

    await render(<Settings />);

    expect(screen.getByText("Catalogue status unavailable. Try again when the local library is available.")).toBeTruthy();
    expect(screen.queryByText(/SQLITE_FAIL|private-token|catalogue\.db|speaker\.internal|sonos:|revision-123|provider-456|listening-record/)).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
