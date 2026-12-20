import { render, screen } from "@testing-library/react-native";
import React from "react";

const mockHomeRails = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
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
});
