import { render } from "@testing-library/react-native";
import { Appearance } from "react-native";
import { openMobileLibrary } from "../../src/application/mobile-library";
import RootLayout from "../../app/_layout";

let mockColorSchemeApplied = false;
let mockStackSawAppliedScheme = false;
jest.mock("expo-router", () => ({
  Stack: () => {
    mockStackSawAppliedScheme = mockColorSchemeApplied;
    return null;
  },
}));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));

describe("root appearance restoration", () => {
  const close = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockColorSchemeApplied = false;
    mockStackSawAppliedScheme = false;
    jest.spyOn(Appearance, "setColorScheme").mockImplementation(() => {
      mockColorSchemeApplied = true;
    });
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("dark"),
      close,
    });
  });

  it("restores the saved appearance preference when the app root mounts", () => {
    render(<RootLayout />);

    expect(mockStackSawAppliedScheme).toBe(true);
    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
    expect(Appearance.setColorScheme).toHaveBeenCalledWith("dark");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("returns an unset system appearance to OS control", () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: jest.fn().mockReturnValue("system"),
      close,
    });

    render(<RootLayout />);

    expect(Appearance.setColorScheme).toHaveBeenCalledWith(null);
  });

  it("still mounts routes when the saved preference cannot be read", () => {
    (openMobileLibrary as jest.Mock).mockReturnValue({
      getAppearancePreference: () => { throw new Error("private database detail"); },
      close,
    });

    expect(() => render(<RootLayout />)).not.toThrow();
    expect(mockStackSawAppliedScheme).toBe(false);
  });
});
