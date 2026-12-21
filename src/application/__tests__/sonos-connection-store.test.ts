import { describe, expect, it, vi } from "vitest";

import type { SqlDatabase } from "../../database/driver";
import { readSonosConnection } from "../sonos-connection-store";

vi.mock("../../database/expo-driver", () => ({ openAppDatabase: vi.fn() }));

function database(valueJson: string | undefined): SqlDatabase {
  return {
    exec: () => undefined,
    transaction: <T>(operation: () => T) => operation(),
    close: () => undefined,
    prepare: () => ({
      run: () => ({ changes: 0, lastInsertRowid: 0 }),
      get: () => valueJson === undefined ? undefined : { value_json: valueJson },
      all: () => [],
    }),
  };
}

describe("readSonosConnection", () => {
  it("returns empty defaults when no setting is saved", () => {
    expect(readSonosConnection(database(undefined))).toEqual({
      selectedHost: null,
      selectedRoomName: null,
      knownHosts: [],
    });
  });

  it("round-trips saved settings while filtering invalid IP addresses", () => {
    expect(readSonosConnection(database(JSON.stringify({
      selectedHost: "192.168.1.20",
      selectedRoomName: " Living Room ",
      knownHosts: ["192.168.1.20", "999.1.2.3", "not-an-ip"],
    })))).toEqual({
      selectedHost: "192.168.1.20",
      selectedRoomName: "Living Room",
      knownHosts: ["192.168.1.20"],
    });
  });

  it.each(["{", "null", "42", '"settings"', "[]"])(
    "throws when saved settings are corrupted (%s)",
    (valueJson) => {
      expect(() => readSonosConnection(database(valueJson))).toThrow(
        "Saved Sonos connection settings are corrupted.",
      );
    },
  );
});
