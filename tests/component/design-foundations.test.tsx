import { fireEvent, render, screen } from "@testing-library/react-native";
import { AlbumArtwork } from "../../src/components/AlbumArtwork";
import { ActionButton, BottomSheet, CheckIcon, ChevronIcon, CloseIcon, CompactEmptyState, DiceIcon, FilterIcon, GridIcon, HeartIcon, IconButton, ListIcon, MoreIcon, PinIcon, PlusIcon, QueueIcon, RefreshIcon, RepeatIcon, SearchIcon, SectionHeader, SettingsIcon, ShuffleIcon, SlidersIcon, SortIcon, SpeakerIcon, VolumeIcon, SheetMenuRow, HistoryIcon, CalendarIcon, DiscIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon } from "../../src/components/ui";

describe("design foundation primitives", () => {
  it("provides geometric icon primitives without text glyphs", () => {
    const { toJSON } = render(<>{[PlayIcon, PauseIcon, NextIcon, PrevIcon, SettingsIcon, ShuffleIcon, SearchIcon, HeartIcon, RepeatIcon, DiceIcon, SlidersIcon, RefreshIcon, PlusIcon, CloseIcon, MoreIcon, GridIcon, ListIcon, SortIcon, FilterIcon, VolumeIcon, QueueIcon, SpeakerIcon, CheckIcon, DiscIcon, HistoryIcon, CalendarIcon, PinIcon].map((Icon, i) => <Icon key={i} color="#000" />)}<ChevronIcon color="#000" direction="left" /></>);
    expect(JSON.stringify(toJSON())).not.toMatch(/[⚙Ⅱ▶›⌄✓×]/);
    expect(toJSON()).toBeTruthy();
  });
  it("renders accessible icon buttons and sheet menu rows", () => {
    const press = jest.fn();
    render(<><IconButton accessibilityLabel="Add" onPress={press}><PlusIcon color="#000" /></IconButton><SheetMenuRow label="Play next" selected /></>);
    fireEvent.press(screen.getByRole("button", { name: "Add" }));
    expect(press).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Play next")).toBeTruthy();
  });
  it("renders a dismissible bottom sheet", () => {
    const close = jest.fn();
    render(<BottomSheet visible title="Options" onRequestClose={close}><SheetMenuRow label="Queue" /></BottomSheet>);
    expect(screen.getByText("Options")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledTimes(1);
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
