import { fireEvent, render, screen } from "@testing-library/react-native";
import React, { useEffect } from "react";
import Settings from "../../app/settings";
import { useColorScheme } from "react-native";
import { theme } from "../../src/components/theme";
import { SafeAreaView } from "react-native-safe-area-context";

const mockHomeRails = jest.fn();
const mockRouterPush = jest.fn();
const mockUseEffect = useEffect;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useFocusEffect: (callback: () => void | (() => void)) => mockUseEffect(callback, [callback]),
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "2.3.4" } },
}));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: () => ({
    getAppearancePreference: () => "system",
    getCatalogueRevision: () => undefined,
    close: jest.fn(),
  }),
}));
jest.mock("../../src/application/album-session", () => ({
  createAlbumSession: jest.fn(),
  createDemoAlbumSession: jest.fn(),
}));
jest.mock("../../src/application/sonos-connection-store", () => ({
  loadSavedSonosConnection: jest.fn(),
  saveSonosConnection: jest.fn(),
}));
jest.mock("../../src/application/sonos-discovery", () => ({
  discoverSonosHousehold: jest.fn(),
}));

jest.mock("../../src/components/home-rails", () => ({
  HomeRails: (props: { allowDemo?: boolean }) => {
    mockHomeRails(props);
    return null;
  },
}));

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

describe("Home demo entry boundary", () => {
  const originalDev = global.__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => setDevMode(originalDev));

  it("keeps collection and Sonos entry points while hiding demo launchers in standalone", () => {
    setDevMode(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");

    render(<Home />);

    expect(screen.getByText("Open offline library")).toBeTruthy();
    expect(screen.getByText("Discover Sonos and browse albums")).toBeTruthy();
    expect(screen.queryByText("Open playback demo")).toBeNull();
    expect(screen.queryByText("Open demo library")).toBeNull();
    expect(mockHomeRails).toHaveBeenCalledWith({ allowDemo: false });
  });

  it("keeps demo launchers available in development", () => {
    setDevMode(true);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");

    render(<Home />);

    expect(screen.getByText("Open playback demo")).toBeTruthy();
    expect(screen.getByText("Open demo library")).toBeTruthy();
    expect(mockHomeRails).toHaveBeenCalledWith({ allowDemo: true });
  });

  it("navigates from Home to the mounted Settings route", () => {
    setDevMode(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");
    render(<Home />);

    fireEvent.press(screen.getByRole("button", { name: "App Settings" }));
    expect(mockRouterPush).toHaveBeenCalledWith("/settings");

    render(<Settings />);
    expect(screen.getByRole("header", { name: "Settings" })).toBeTruthy();
  });

  it.each([
    ["light", theme.light],
    ["dark", theme.dark],
  ] as const)("uses the system %s palette for the Home shell", (scheme, palette) => {
    setDevMode(false);
    jest.mocked(useColorScheme).mockReturnValue(scheme);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");
    render(<Home />);

    expect(screen.UNSAFE_getByType(SafeAreaView).props.style).toEqual(
      expect.objectContaining({ backgroundColor: palette.canvas }),
    );
    expect(screen.getByText("revolve.").props.style).toEqual(
      expect.objectContaining({ color: palette.textPrimary }),
    );
    expect(screen.getByRole("button", { name: "Open offline library" }).props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: palette.elevated })]),
    );
    expect(screen.getByText("Sonos on local Wi-Fi").props.style).toEqual(
      expect.objectContaining({ color: palette.textPrimary }),
    );
    fireEvent.press(screen.getByRole("button", { name: "Enter speaker IP manually" }));
    const manualHostPanel = screen.getByLabelText("Sonos speaker IP address").parent?.parent;
    expect(manualHostPanel?.props.style).toEqual(
      expect.objectContaining({ backgroundColor: palette.surface }),
    );
  });
});
