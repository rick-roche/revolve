import { fireEvent, render, screen } from "@testing-library/react-native";
import { useEffect } from "react";
import { useRouter } from "expo-router";
import { openMobileLibrary } from "../../src/application/mobile-library";
import Settings from "../../app/settings";

let mockExpoConfig: { version: string } | null = { version: "2.3.4" };
const mockUseEffect = useEffect;
const mockClose = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((callback: () => void | (() => void)) => mockUseEffect(callback, [callback])),
}));
jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: jest.fn(),
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { get expoConfig() { return mockExpoConfig; } },
}));

describe("Settings route", () => {
  const push = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push });
    mockExpoConfig = { version: "2.3.4" };
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getCatalogueRevision: jest.fn().mockReturnValue({
        publishedAt: "2026-12-19T10:00:00.000Z",
        albumCount: 2,
        artistCount: 3,
        trackCount: 4,
      }),
      close: mockClose,
    });
  });

  it("shows the configured app version", () => {
    render(<Settings />);

    expect(screen.getByText("Version: 2.3.4")).toBeTruthy();
  });

  it("explicitly reports when version metadata is unavailable", () => {
    mockExpoConfig = null;

    render(<Settings />);

    expect(screen.getByText("Version: Version unavailable")).toBeTruthy();
  });

  it("navigates to the existing settings screens", () => {
    render(<Settings />);

    fireEvent.press(screen.getByRole("link", { name: "History & enrichment" }));
    fireEvent.press(screen.getByRole("link", { name: "Personal data" }));

    expect(push).toHaveBeenNthCalledWith(1, "/integrations");
    expect(push).toHaveBeenNthCalledWith(2, "/personal-data");
  });

  it("shows the last published catalogue timestamp and counts", () => {
    render(<Settings />);

    expect(screen.getByText("Last local catalogue")).toBeTruthy();
    expect(screen.getByText("Published: 2026-12-19T10:00:00.000Z")).toBeTruthy();
    expect(screen.getByText("Albums: 2 · Artists: 3 · Tracks: 4")).toBeTruthy();
    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it("shows an honest empty state when no catalogue has been published", () => {
    const close = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getCatalogueRevision: jest.fn().mockReturnValue(undefined),
      close,
    });

    render(<Settings />);

    expect(screen.getByText("No local catalogue has been published yet.")).toBeTruthy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("shows an error state when local catalogue metadata cannot be read", () => {
    const close = jest.fn();
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getCatalogueRevision: jest.fn(() => { throw new Error("SQLITE_FAIL /private/app/catalogue.db private-token"); }),
      close,
    });

    render(<Settings />);

    expect(screen.getByText("Catalogue status unavailable. Try again when the local library is available.")).toBeTruthy();
    expect(screen.queryByText(/SQLITE_FAIL|private-token|catalogue\.db/)).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
