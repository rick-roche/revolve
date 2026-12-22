import { fireEvent, render, screen } from "@testing-library/react-native";
import React, { useEffect } from "react";
import Settings from "../../app/settings";
import { useColorScheme } from "react-native";
import { theme } from "../../src/components/theme";
import { useSonosSession } from "../../src/application/sonos-session-context";

const mockHomeRails = jest.fn();
const mockRouterPush = jest.fn();
const mockUseEffect = useEffect;
const mockUseSonosSession = jest.fn(() => ({
  status: "disconnected", error: null, activeRoom: null,
  connect: jest.fn().mockResolvedValue(undefined), disconnect: jest.fn(), refresh: jest.fn(),
}));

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
jest.mock("../../src/application/sonos-session-context", () => ({
  useSonosSession: mockUseSonosSession,
  useOptionalSonosSelector: (selector: (snapshot: unknown) => unknown, fallback: unknown) => {
    const snapshot = mockUseSonosSession();
    return selector ? selector(snapshot) : fallback;
  },
  useOptionalSonosActions: () => {
    const session = mockUseSonosSession();
    return { connect: session.connect, disconnect: session.disconnect, selectRoom: session.selectRoom, refresh: session.refresh, executeCommand: session.executeCommand };
  },
}));
jest.mock("../../src/components/NowPlayingBar", () => () => null);

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

describe("Home demo entry boundary", () => {
  const originalDev = global.__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => setDevMode(originalDev));

  it("shows the Sonos connection card and keeps rails when disconnected", async () => {
    setDevMode(false);
    const connect = jest.fn().mockResolvedValue(undefined);
    mockUseSonosSession.mockReturnValue({
      status: "disconnected", error: null, activeRoom: null,
      connect, disconnect: jest.fn(), refresh: jest.fn(),
    } as ReturnType<typeof useSonosSession>);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");

    await render(<Home />);

    await fireEvent.press(screen.getByRole("button", { name: "Connect Sonos" }));
    expect(connect).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByText("Open playback demo")).toBeNull();
    expect(screen.queryByText("Open demo library")).toBeNull();
    expect(mockHomeRails).toHaveBeenCalledWith({ allowDemo: false });
  });

  it("keeps demo launchers available in development", async () => {
    setDevMode(true);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");

    await render(<Home />);

    expect(screen.getByRole("button", { name: "Connect Sonos" })).toBeTruthy();
    expect(mockHomeRails).toHaveBeenCalledWith({ allowDemo: true });
  });

  it("navigates from Home to the mounted Settings route", async () => {
    setDevMode(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");
    await render(<Home />);

    await fireEvent.press(screen.getByRole("button", { name: "Settings" }));
    expect(mockRouterPush).toHaveBeenCalledWith("/settings");

    await render(<Settings />);
    expect(screen.getByRole("header", { name: "Settings" })).toBeTruthy();
  });

  it.each([
    ["light", theme.light],
    ["dark", theme.dark],
  ] as const)("uses the system %s palette for the Home shell", async (scheme, palette) => {
    setDevMode(false);
    jest.mocked(useColorScheme).mockReturnValue(scheme);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");
    await render(<Home />);

    const homeShell = screen.toJSON();
    expect(homeShell?.props.style).toEqual(
      expect.objectContaining({ backgroundColor: palette.canvas }),
    );
    expect(screen.getByText("revolve.").props.style).toEqual(
      expect.objectContaining({ color: palette.textPrimary }),
    );
    expect(screen.getByRole("button", { name: "Connect Sonos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
  });

  it("shows the connected room controls and retains Home rails", async () => {
    const connect = jest.fn().mockResolvedValue(undefined);
    const selectRoom = jest.fn().mockResolvedValue(undefined);
    const room = { uuid: "kitchen-id", name: "Kitchen", host: "192.168.1.10", groupId: "a", isCoordinator: true, hasBondedSatellites: false };
    mockUseSonosSession.mockReturnValue({
      status: "connected", error: null, activeRoom: room,
      topology: { visibleRooms: [room], groups: [] },
      connect, selectRoom,
      disconnect: jest.fn(), refresh: jest.fn(),
    } as ReturnType<typeof useSonosSession>);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: Home } = require("../../app/(tabs)/index");
    await render(<Home />);
    expect(screen.getByRole("button", { name: "Select room" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Select room" }));
    expect(screen.getByText("Choose a Sonos room")).toBeTruthy();
    expect(mockRouterPush).not.toHaveBeenCalledWith("/player");
    await fireEvent.press(screen.getAllByRole("button", { name: "Kitchen" })[0]!);
    expect(selectRoom).toHaveBeenCalledWith(room.uuid);
    await fireEvent.press(screen.getByRole("button", { name: "Select room" }));
    await fireEvent.press(screen.getByRole("button", { name: "Find rooms again" }));
    expect(connect).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(mockHomeRails).toHaveBeenCalled();
  });
});
