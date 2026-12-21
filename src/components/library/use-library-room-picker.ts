import { fetch as expoFetch } from "expo/fetch";
import { useState } from "react";

import { discoverSonosHousehold } from "../../application/sonos-discovery";
import { saveSonosConnection } from "../../application/sonos-connection-store";
import type { useOptionalSonosSession } from "../../application/sonos-session-context";
import { openMobileLibrary } from "../../application/mobile-library";

type MobileLibrary = ReturnType<typeof openMobileLibrary>;
type SonosSession = ReturnType<typeof useOptionalSonosSession>;
type SonosMember = Awaited<ReturnType<typeof discoverSonosHousehold>>["topology"]["visibleRooms"][number];

export function useLibraryRoomPicker(
  library: MobileLibrary | undefined,
  sonosSession: SonosSession,
  isAlive: () => boolean,
  setMessage: (message: string) => void,
) {
  const [roomName, setRoomName] = useState<string | null>(null);
  const [rooms, setRooms] = useState<SonosMember[]>([]);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomError, setRoomError] = useState<string>();

  const discoverRooms = async () => {
    if (!library || roomLoading) return;
    setRoomPickerOpen(true);
    setRoomLoading(true);
    setRoomError(undefined);
    setRooms([]);
    try {
      const saved = library.getSelectedSonosConnection();
      setRoomName(saved.selectedRoomName);
      const result = await discoverSonosHousehold({ fetchFn: expoFetch, savedHosts: saved.knownHosts });
      if (isAlive()) setRooms(result.topology.visibleRooms);
    } catch (error) {
      if (isAlive()) setRoomError(error instanceof Error ? error.message : "Couldn’t find Sonos rooms.");
    } finally {
      if (isAlive()) setRoomLoading(false);
    }
  };

  const selectRoom = (room: SonosMember) => {
    try {
      saveSonosConnection({ selectedHost: room.host, selectedRoomName: room.name, knownHosts: rooms.map(member => member.host) });
      if (sonosSession?.status === "connected") {
        void sonosSession.selectRoom(room.uuid).catch(() => setMessage("Couldn’t select the Sonos room."));
      }
      setRoomName(room.name);
      setRoomPickerOpen(false);
    } catch {
      setRoomError("Couldn’t save the selected room. Please try again.");
    }
  };

  return {
    roomName,
    setRoomName,
    rooms,
    roomPickerOpen,
    setRoomPickerOpen,
    roomLoading,
    roomError,
    discoverRooms,
    selectRoom,
  };
}
