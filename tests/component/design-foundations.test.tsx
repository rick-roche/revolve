import { fireEvent, render, screen } from "@testing-library/react-native";
import { AlbumArtwork } from "../../src/components/AlbumArtwork";
import { ActionButton, CompactEmptyState, SectionHeader, PlayIcon, SettingsIcon } from "../../src/components/ui";

describe("design foundation primitives", () => {
  it("provides geometric icon primitives without text glyphs", () => {
    const { toJSON } = render(<><PlayIcon color="#000" /><SettingsIcon color="#000" /></>);
    expect(JSON.stringify(toJSON())).not.toMatch(/[⚙Ⅱ▶›]/);
  });
  it("provides accessible section controls and button behavior", () => {
    const refresh = jest.fn();
    const viewAll = jest.fn();
    const press = jest.fn();
    render(<>
      <SectionHeader title="Recently added" onRefresh={refresh} onViewAll={viewAll} />
      <ActionButton variant="primary" onPress={press}>Play</ActionButton>
    </>);
    expect(screen.getByRole("header", { name: "Recently added" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Refresh Recently added" }));
    fireEvent.press(screen.getByRole("button", { name: "View all" }));
    fireEvent.press(screen.getByRole("button", { name: "Play" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(viewAll).toHaveBeenCalledTimes(1);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("renders compact empty messaging with an optional action", () => {
    const action = jest.fn();
    render(<CompactEmptyState message="No albums yet" actionLabel="Refresh" onAction={action} />);
    expect(screen.getByText("No albums yet")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Refresh" }));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("renders deterministic accessible artwork fallback for missing art", () => {
    const first = render(<AlbumArtwork uri={null} label="Quiet Signals" seed="QS-12" />);
    expect(screen.getByRole("image", { name: "Quiet Signals artwork unavailable" })).toBeTruthy();
    const firstPlaceholder = screen.getByTestId("artwork-placeholder");
    const firstBackground = firstPlaceholder.props.style.backgroundColor;
    first.unmount();
    render(<AlbumArtwork uri={null} label="Another label" seed="QS-12" />);
    expect(screen.getByTestId("artwork-placeholder").props.style.backgroundColor).toBe(firstBackground);
  });
});
