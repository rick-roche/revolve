import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useColorScheme } from "react-native";
import { HomeRails } from "../../src/components/home-rails";
import { theme } from "../../src/components/theme";

const mockPush = jest.fn();

jest.mock("expo-router", () => {
  let lastCallback: (() => void) | undefined;
  return {
    useFocusEffect: (callback: () => void) => {
      if (callback !== lastCallback) {
        lastCallback = callback;
        callback();
      }
    },
    useRouter: () => ({ push: mockPush }),
  };
});

jest.mock("../../src/application/mobile-artwork", () => ({
  createMobileArtwork: jest.fn(() => jest.fn()),
}));
jest.mock("../../src/application/sonos-session-context", () => ({
  useOptionalSonosSession: () => null,
  useOptionalSonosSelector: (_selector: unknown, fallback: unknown) => fallback,
}));
jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: () => ({
    getHomeRails: () => [{
      id: "recently-added",
      title: "Recently added",
      items: [{ id: "recent-album", entity: "album", title: "Recent album" }],
      isRandom: false,
    }, {
      id: "favourite-albums",
      title: "Favourite albums",
      items: [{ id: "favourite-album", entity: "album", title: "Favourite album" }],
      isRandom: true,
    }, {
      id: "rediscover",
      title: "Rediscover albums",
      items: [],
      isRandom: true,
    }],
    close: jest.fn(),
  }),
}));
jest.mock("../../src/components/AlbumArtwork", () => ({
  AlbumArtwork: () => null,
  CachedAlbumArtwork: () => null,
}));

describe("Home rails appearance", () => {
  it("opens the selected cached Home rail", async () => {
    mockPush.mockClear();

    await render(<HomeRails allowDemo={false} />);

    await waitFor(() => expect(screen.getAllByRole("button", { name: "View all" })).toHaveLength(2));
    await fireEvent.press(screen.getAllByRole("button", { name: "View all" })[1]!);

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/section",
      params: { mode: "cached", railId: "favourite-albums" },
    });
  });

  it("hides refresh for empty rails but keeps it for populated random rails", async () => {
    await render(<HomeRails allowDemo={false} />);

    await waitFor(() => expect(screen.getByText("Rediscover albums")).toBeTruthy());
    expect(screen.getAllByLabelText(/^Refresh /)).toHaveLength(1);
  });

  it.each([
    ["light", theme.light],
    ["dark", theme.dark],
  ] as const)("uses the system %s palette for text and surfaces", async (scheme, palette) => {
    jest.mocked(useColorScheme).mockReturnValue(scheme);

    await render(<HomeRails allowDemo />);

    expect(screen.getByText("Show demo previews").props.style).toEqual(
      expect.objectContaining({ color: palette.textPrimary }),
    );
    expect(screen.getByRole("button", { name: "Show demo previews" }).props.style).toEqual(
      expect.objectContaining({ backgroundColor: palette.elevated }),
    );
    await waitFor(() => {
      expect(screen.getByText("Favourite albums").props.style).toEqual(
        expect.objectContaining({ color: palette.textPrimary }),
      );
      expect(screen.getByText("Favourite album").props.style).toEqual(
        expect.objectContaining({ color: palette.textPrimary }),
      );
    });
  });
});
