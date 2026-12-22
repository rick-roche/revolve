import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { TAB_BAR_CLEARANCE } from "../../src/components/theme";
import Player from "../../app/player";
import { useSonosSession } from "../../src/application/sonos-session-context";
import { SonosArtwork } from "../../src/components/SonosArtwork";
import { openMobileLibrary } from "../../src/application/mobile-library";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockSession = {
  status: "connected" as string,
  error: null as string | null,
  activeRoom: { uuid: "room-a", name: "Kitchen", host: "192.168.1.2", groupId: "group-a", isCoordinator: true, hasBondedSatellites: false },
  topology: {
    groups: [{ groupId: "group-a", coordinatorUuid: "room-a", coordinatorHost: "192.168.1.2", coordinatorName: "Kitchen", members: [] }],
    visibleRooms: [
      { uuid: "room-a", name: "Kitchen", host: "192.168.1.2", groupId: "group-a", isCoordinator: true, hasBondedSatellites: false },
      { uuid: "room-b", name: "Bedroom", host: "192.168.1.3", groupId: "group-b", isCoordinator: true, hasBondedSatellites: false },
    ],
  },
  targets: [
    { id: "target-a", name: "Kitchen", coordinatorId: "room-a", roomIds: ["room-a"], capabilities: {} },
    { id: "target-b", name: "Bedroom", coordinatorId: "room-b", roomIds: ["room-b"], capabilities: {} },
  ],
  playbackState: { targetId: "target-a", status: "playing", observedAt: "2025-01-01T00:00:00.000Z", source: "local", positionSeconds: 15, durationSeconds: 180, volume: 40, repeat: "off", shuffle: false, title: "Track One", artist: "Artist One", album: "Album One", artworkUri: "/artwork.jpg" },
  queue: { targetId: "target-a", revision: "rev-1", observedAt: "2025-01-01T00:00:00.000Z", currentOccurrenceId: "occ-1", items: [{ occurrenceId: "occ-1", title: "Track One", artist: "Artist One", artworkUri: "/artwork.jpg" }, { occurrenceId: "occ-2", title: "Track Two", artist: "Artist Two", artworkUri: "/artwork-2.jpg" }] },
  executeCommand: jest.fn().mockResolvedValue(undefined),
  connect: jest.fn().mockResolvedValue(undefined),
  selectRoom: jest.fn().mockResolvedValue(undefined),
  refresh: jest.fn().mockResolvedValue(undefined),
};

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock("../../src/application/sonos-session-context", () => ({ useSonosSession: jest.fn() }));
const mockLibrary = {
  close: jest.fn(),
  isFavourite: jest.fn(() => false),
  setFavourite: jest.fn(),
  queries: { search: jest.fn(() => ({ tracks: [{ id: "track-1", albumId: "album-1", title: "Track One", discNumber: 1, trackNumber: 1, durationSeconds: 180, albumTitle: "Album One", albumArtistName: "Artist One" }] })) },
};
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn(() => mockLibrary) }));
jest.mock("../../src/components/SonosArtwork", () => ({
  SonosArtwork: jest.fn(({ label }: { label: string }) => {
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    const NativeModule = jest.requireActual<typeof import("react-native")>("react-native");
    return ReactModule.createElement(NativeModule.View, { accessibilityLabel: `${label} artwork unavailable` });
  }),
}));

describe("NowPlayingBar", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSonosSession as jest.Mock).mockReturnValue(mockSession);
  });

  it("shows an honest disconnected state with a connect action", async () => {
    (useSonosSession as jest.Mock).mockReturnValue({ ...mockSession, status: "disconnected" });
    await render(<NowPlayingBar />);
    expect(screen.getByText("Sonos · Not connected")).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByLabelText("Connect")));
    expect(mockSession.connect).toHaveBeenCalled();
    expect(screen.root.props.style).toEqual(
      expect.objectContaining({ marginBottom: TAB_BAR_CLEARANCE }),
    );
  });

  it("shows the track, toggles playback, and opens the player", async () => {
    await render(<NowPlayingBar />);
    expect(screen.getByText(/Track One/)).toBeTruthy();
    expect(screen.getByText("Artist One · Kitchen")).toBeTruthy();
    expect(screen.getByLabelText("Track One artwork unavailable")).toBeTruthy();
    expect((SonosArtwork as jest.Mock).mock.calls.some(([props]) => props.path === "/artwork.jpg")).toBe(true);
    await act(async () => await fireEvent.press(screen.getByLabelText("Pause")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "pause" }));
    await fireEvent.press(screen.getByLabelText("Open player"));
    expect(mockPush).toHaveBeenCalledWith("/player");
  });

  it("reports a failed mini-player command", async () => {
    mockSession.executeCommand.mockRejectedValueOnce(new Error("Speaker unavailable"));
    await render(<NowPlayingBar />);
    await act(async () => await fireEvent.press(screen.getByLabelText("Pause")));
    expect(screen.getByRole("alert")).toHaveTextContent("Speaker unavailable");
  });
});

describe("Player", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSonosSession as jest.Mock).mockReturnValue(mockSession);
  });

  it("sends transport and volume/mute commands", async () => {
    await render(<Player />);
    await act(async () => await fireEvent.press(screen.getByLabelText("Next")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "next" }));
    await act(async () => await fireEvent.press(screen.getByLabelText("Increase volume")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setVolume", volume: 45 }));
    await act(async () => await fireEvent.press(screen.getByLabelText("Mute")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setMute", muted: true }));
  });

  it("exposes an adjustable playback position with accessible seek actions", async () => {
    await render(<Player />);
    const position = screen.getByLabelText("Playback position");
    expect(position.props.accessibilityValue).toEqual({ min: 0, max: 180, now: 15 });
    await act(async () => fireEvent(position, "accessibilityAction", { nativeEvent: { actionName: "increment" } }));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "seek", seconds: 30 }));
    expect(screen.queryByLabelText("Seek -15s")).toBeNull();
    expect(screen.queryByLabelText("Seek +15s")).toBeNull();
  });

  it("toggles favourite for a uniquely matched local track", async () => {
    await render(<Player />);
    expect(await screen.findByLabelText("Favourite")).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByLabelText("Favourite")));
    expect(mockLibrary.setFavourite).toHaveBeenCalledWith("track-1", true);
    expect(screen.getByLabelText("Favourited")).toBeTruthy();
    expect(openMobileLibrary).toHaveBeenCalledWith("sonos");
  });

  it("shows artwork and truthful playback metadata with compact mode controls", async () => {
    await render(<Player />);
    expect(screen.queryByRole("tab", { name: "Now Playing" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Rooms" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Queue" })).toBeTruthy();
    expect(screen.getByLabelText("Track One artwork unavailable")).toBeTruthy();
    expect(screen.getByText("Artist One · Album One")).toBeTruthy();
    expect((SonosArtwork as jest.Mock).mock.calls.some(([props]) => props.path === "/artwork.jpg")).toBe(true);
    expect(screen.getByText("Kitchen · Local library")).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByLabelText("Shuffle")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setShuffle", enabled: true }));
    await act(async () => await fireEvent.press(screen.getByLabelText("Repeat: Off")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setRepeat", mode: "all" }));
  });

  it("does not assume unknown repeat and shuffle settings", async () => {
    (useSonosSession as jest.Mock).mockReturnValue({ ...mockSession, playbackState: { ...mockSession.playbackState, repeat: undefined, shuffle: undefined } });
    await render(<Player />);
    expect(screen.getByLabelText("Shuffle")).toBeDisabled();
    expect(screen.getByLabelText("Repeat: Unknown")).toBeDisabled();
  });

  it("renders compact queue actions with descriptive accessible labels", async () => {
    await render(<Player />);
    await fireEvent.press(screen.getByLabelText("Queue"));
    expect(screen.getAllByText("↑")).toHaveLength(1);
    expect(screen.getAllByText("↓")).toHaveLength(1);
    expect(screen.getAllByText("✕")).toHaveLength(2);
    expect(screen.getByLabelText("Move up Track Two")).toBeTruthy();
    expect(screen.getByLabelText("Move down Track One")).toBeTruthy();
    expect(screen.getByLabelText("Remove Track One")).toBeTruthy();
    expect(screen.getByText("Artist One")).toBeTruthy();
  });

  it("removes queue entries and confirms clearing the queue", async () => {
    const alert = jest.spyOn(Alert, "alert");
    await render(<Player />);
    await fireEvent.press(screen.getByLabelText("Queue"));
    await act(async () => await fireEvent.press(screen.getByLabelText("Remove Track One")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "removeQueueItem", occurrenceId: "occ-1" }));
    await fireEvent.press(screen.getByLabelText("Clear queue"));
    const confirm = alert.mock.calls[0]?.[2]?.[1]?.onPress;
    expect(confirm).toBeDefined();
    await act(async () => confirm?.());
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "clearQueue" }));
    alert.mockRestore();
  });

  it("switches rooms and groups the selected room", async () => {
    const alert = jest.spyOn(Alert, "alert");
    await render(<Player />);
    await fireEvent.press(screen.getByLabelText("Rooms"));
    await act(async () => await fireEvent.press(screen.getByLabelText("Select Bedroom")));
    expect(mockSession.selectRoom).toHaveBeenCalledWith("room-b");
    await act(async () => await fireEvent.press(screen.getByLabelText("Bedroom")));
    await act(async () => await fireEvent.press(screen.getByLabelText("Apply group")));
    expect(mockSession.executeCommand).not.toHaveBeenCalled();
    const confirm = alert.mock.calls[0]?.[2]?.[1]?.onPress;
    expect(confirm).toBeDefined();
    await act(async () => confirm?.());
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setGroup", roomIds: ["room-a", "room-b"] }));
    alert.mockRestore();
  });

  it("offers an explicit connection action while disconnected", async () => {
    (useSonosSession as jest.Mock).mockReturnValue({ ...mockSession, status: "disconnected" });
    await render(<Player />);
    expect(screen.getByText("Connect to Sonos")).toBeTruthy();
    await act(async () => await fireEvent.press(screen.getByLabelText("Connect to Sonos")));
    expect(mockSession.connect).toHaveBeenCalled();
  });
});
