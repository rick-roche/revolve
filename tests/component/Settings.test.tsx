import { fireEvent, render, screen } from "@testing-library/react-native";
import { useRouter } from "expo-router";
import Settings from "../../app/settings";

let mockExpoConfig: { version: string } | null = { version: "2.3.4" };

jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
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
});
