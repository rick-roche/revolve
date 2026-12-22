import { render, screen } from "@testing-library/react-native";
import * as mockReact from "react";
import { Appearance } from "react-native";
import { openMobileLibrary } from "../../src/application/mobile-library";
import RootLayout from "../../app/_layout";

let mockColorSchemeApplied = false;
let mockStackSawAppliedScheme = false;
let mockStackScreenNames: string[] = [];
jest.mock("expo-router", () => ({
  Stack: Object.assign(({ children }: { children?: mockReact.ReactNode }) => {
    mockStackSawAppliedScheme = mockColorSchemeApplied;
    mockStackScreenNames = mockReact.Children.toArray(children).map(child =>
      mockReact.isValidElement<{ name: string }>(child) ? child.props.name : "",
    );
    return null;
  }, { Screen: () => null }),
}));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));
jest.mock("../../src/application/sonos-connection-store", () => ({
  loadSavedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
  saveSonosConnection: jest.fn(),
}));
jest.mock("../../src/application/sonos-discovery", () => ({
  discoverSonosHousehold: jest.fn(() => new Promise(() => {})),
}));

describe("root appearance restoration", () => {
  const close = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockColorSchemeApplied = false;
    mockStackSawAppliedScheme = false;
    mockStackScreenNames = [];
    jest.spyOn(Appearance, "setColorScheme").mockImplementation(() => {
      mockColorSchemeApplied = true;
    });
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("dark"),
      close,
    });
  });

  it("restores the saved appearance preference after the app root mounts", async () => {
    await render(<RootLayout />);

    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
    expect(Appearance.setColorScheme).toHaveBeenCalledWith("dark");
    expect(close).toHaveBeenCalledTimes(1);
    expect(mockStackScreenNames).toContain("(tabs)");
    expect(mockStackScreenNames).toContain("settings");
    expect(mockStackScreenNames).toContain("player");
  });

  it("returns an unspecified system appearance to OS control", async () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      close,
    });

    await render(<RootLayout />);

    expect(Appearance.setColorScheme).toHaveBeenCalledWith("unspecified");
  });

  it("still mounts routes when the saved preference cannot be read", async () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: () => { throw new Error("private database detail"); },
      close,
    });

    await render(<RootLayout />);
    expect(mockStackSawAppliedScheme).toBe(false);
    expect(screen.getByRole("alert")).toHaveTextContent(/Appearance settings could not be restored/);
  });

  it("reports a failure to close the settings database", async () => {
    close.mockImplementationOnce(() => { throw new Error("private database detail"); });
    await render(<RootLayout />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Settings could not be closed/);
  });
});
