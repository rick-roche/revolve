import { render, screen, waitFor } from "@testing-library/react-native";
import { useColorScheme } from "react-native";
import { HomeRails } from "../../src/components/home-rails";
import { theme } from "../../src/components/theme";

jest.mock("expo-router", () => {
  let lastCallback: (() => void) | undefined;
  return {
    useFocusEffect: (callback: () => void) => {
      if (callback !== lastCallback) {
        lastCallback = callback;
        callback();
      }
    },
    useRouter: () => ({ push: jest.fn() }),
  };
});

jest.mock("../../src/application/mobile-artwork", () => ({
  createMobileArtwork: () => jest.fn(),
}));
jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: () => ({
    getHomeRails: () => [{
      id: "favourite-albums",
      title: "Favourite albums",
      items: [],
      isRandom: false,
    }],
    close: jest.fn(),
  }),
}));
jest.mock("../../src/components/AlbumArtwork", () => ({
  AlbumArtwork: () => null,
  CachedAlbumArtwork: () => null,
}));

describe("Home rails appearance", () => {
  it.each([
    ["light", theme.light],
    ["dark", theme.dark],
  ] as const)("uses the system %s palette for text and surfaces", async (scheme, palette) => {
    jest.mocked(useColorScheme).mockReturnValue(scheme);

    render(<HomeRails allowDemo />);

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
      expect(screen.getByText("No favourite albums yet.").props.style).toEqual(
        expect.objectContaining({ color: palette.textSecondary }),
      );
    });
  });
});
