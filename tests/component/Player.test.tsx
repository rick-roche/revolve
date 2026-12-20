import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, View } from "react-native";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { TAB_BAR_CLEARANCE } from "../../src/components/theme";
import Player from "../../app/player";
import { useSonosSession } from "../../src/application/sonos-session-context";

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
  playbackState: { targetId: "target-a", status: "playing", observedAt: "2025-01-01T00:00:00.000Z", source: "local", positionSeconds: 15, durationSeconds: 180, volume: 40, title: "Track One" },
  queue: { targetId: "target-a", revision: "rev-1", observedAt: "2025-01-01T00:00:00.000Z", items: [{ occurrenceId: "occ-1", title: "Track One" }, { occurrenceId: "occ-2", title: "Track Two" }] },
  executeCommand: jest.fn().mockResolvedValue(undefined),
  connect: jest.fn().mockResolvedValue(undefined),
  selectRoom: jest.fn().mockResolvedValue(undefined),
  refresh: jest.fn().mockResolvedValue(undefined),
};

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock("../../src/application/sonos-session-context", () => ({ useSonosSession: jest.fn() }));

describe("NowPlayingBar", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSonosSession as jest.Mock).mockReturnValue(mockSession);
  });

  it("shows an honest disconnected state with a connect action", async () => {
    (useSonosSession as jest.Mock).mockReturnValue({ ...mockSession, status: "disconnected" });
    render(<NowPlayingBar />);
    expect(screen.getByText("Sonos · Not connected")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText("Connect")));
    expect(mockSession.connect).toHaveBeenCalled();
    expect(screen.UNSAFE_getByType(View).props.style).toEqual(
      expect.objectContaining({ marginBottom: TAB_BAR_CLEARANCE }),
    );
  });

  it("shows the track, toggles playback, and opens the player", async () => {
    render(<NowPlayingBar />);
    expect(screen.getByText(/Track One/)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText("Pause")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "pause" }));
    fireEvent.press(screen.getByLabelText("Open player"));
    expect(mockPush).toHaveBeenCalledWith("/player");
  });
});

describe("Player", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSonosSession as jest.Mock).mockReturnValue(mockSession);
  });

  it("sends transport and volume/mute commands", async () => {
    render(<Player />);
    await act(async () => fireEvent.press(screen.getByLabelText("Next")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "next" }));
    await act(async () => fireEvent.press(screen.getByLabelText("Increase volume")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setVolume", volume: 45 }));
    await act(async () => fireEvent.press(screen.getByLabelText("Mute")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setMute", muted: true }));
  });

  it("shows artwork and truthful playback metadata with compact mode controls", async () => {
    render(<Player />);
    expect(screen.getByLabelText("Track One artwork unavailable")).toBeTruthy();
    expect(screen.getByText("Kitchen · Local library")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText("Shuffle")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setShuffle", enabled: true }));
    await act(async () => fireEvent.press(screen.getByLabelText("Repeat: Off")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setRepeat", mode: "all" }));
  });

  it("removes queue entries and confirms clearing the queue", async () => {
    const alert = jest.spyOn(Alert, "alert");
    render(<Player />);
    fireEvent.press(screen.getByLabelText("Queue"));
    await act(async () => fireEvent.press(screen.getByLabelText("Remove Track One")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "removeQueueItem", occurrenceId: "occ-1" }));
    fireEvent.press(screen.getByLabelText("Clear queue"));
    const confirm = alert.mock.calls[0]?.[2]?.[1]?.onPress;
    expect(confirm).toBeDefined();
    await act(async () => confirm?.());
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "clearQueue" }));
    alert.mockRestore();
  });

  it("switches rooms and groups the selected room", async () => {
    render(<Player />);
    fireEvent.press(screen.getByLabelText("Rooms"));
    await act(async () => fireEvent.press(screen.getByLabelText("Select Bedroom")));
    expect(mockSession.selectRoom).toHaveBeenCalledWith("room-b");
    await act(async () => fireEvent.press(screen.getByLabelText("Bedroom")));
    await act(async () => fireEvent.press(screen.getByLabelText("Apply group")));
    expect(mockSession.executeCommand).toHaveBeenCalledWith(expect.objectContaining({ type: "setGroup", roomIds: ["room-a", "room-b"] }));
  });

  it("offers an explicit connection action while disconnected", async () => {
    (useSonosSession as jest.Mock).mockReturnValue({ ...mockSession, status: "disconnected" });
    render(<Player />);
    expect(screen.getByText("Connect to Sonos")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText("Connect to Sonos")));
    expect(mockSession.connect).toHaveBeenCalled();
  });
});
