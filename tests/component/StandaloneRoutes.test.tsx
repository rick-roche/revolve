import { render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import * as mockReact from "react";
import { Text as mockText } from "react-native";
import SectionScreen from "../../app/section";
import HomeEditor from "../../app/home-editor";
import Integrations from "../../app/integrations";
import { openMobileLibrary } from "../../src/application/mobile-library";

jest.mock("expo-router", () => {
  return {
    useLocalSearchParams: jest.fn(),
    useRouter: () => ({ back: jest.fn(), canGoBack: () => false, push: jest.fn(), replace: jest.fn() }),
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
  })),
}));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: jest.fn(() => jest.fn()) }));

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
  ] as const)("redirects release %s requests containing demo before opening a library", (_name, Route) => {
    params.mockReturnValue({ mode: ["cached", "demo"], railId: "recently-added" });

    render(<Route />);

    expect(screen.getByTestId("redirect")).toHaveTextContent("/");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it.each([
    ["Home editor", HomeEditor],
    ["integrations", Integrations],
  ] as const)("rejects an explicit demo prop for %s before opening a library", (_name, Route) => {
    params.mockReturnValue({ mode: "cached" });

    render(<Route mode="demo" />);

    expect(screen.getByTestId("redirect")).toHaveTextContent("/");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it("preserves supplied-mode precedence for other inputs", () => {
    params.mockReturnValue({ mode: "demo" });

    render(<HomeEditor mode="cached" />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });

  it("keeps demo journeys available in development", () => {
    setDevMode(true);
    params.mockReturnValue({ mode: ["cached", "demo"], railId: "recently-added" });

    render(<SectionScreen />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("demo");
  });

  it.each([
    ["section", SectionScreen],
    ["Home editor", HomeEditor],
    ["integrations", Integrations],
  ] as const)("keeps non-demo %s links functional in release", (_name, Route) => {
    params.mockReturnValue({ mode: "cached", railId: "recently-added" });

    render(<Route />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });
});
