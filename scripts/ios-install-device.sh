#!/usr/bin/env bash
set -euo pipefail

PREBUILD=0
LAUNCH=0
DEVICE_ID="${IOS_DEVICE_ID:-}"

usage() {
  echo "Usage: $0 [--prebuild] [--device <id>] [--launch]" >&2
}

while (($#)); do
  case "$1" in
    --prebuild)
      PREBUILD=1
      shift
      ;;
    --device)
      if (($# < 2)) || [[ -z "$2" ]]; then
        echo "Error: --device requires a device ID." >&2
        usage
        exit 2
      fi
      DEVICE_ID="$2"
      shift 2
      ;;
    --launch)
      LAUNCH=1
      shift
      ;;
    *)
      echo "Error: unknown argument: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if ((PREBUILD)) || [[ ! -d ios/revolve.xcworkspace ]]; then
  CI=1 EXPO_NO_TELEMETRY=1 pnpm exec expo prebuild --platform ios
fi

DEVICE_JSON=""
cleanup() {
  if [[ -n "$DEVICE_JSON" ]]; then
    rm -f "$DEVICE_JSON"
  fi
}
trap cleanup EXIT

if [[ -z "$DEVICE_ID" ]]; then
  DEVICE_JSON="$(mktemp "${TMPDIR:-/tmp}/revolve-ios-devices.XXXXXX")"
  xcrun devicectl list devices --json-output "$DEVICE_JSON"
  DEVICE_ID="$(node -e '
    const fs = require("node:fs");
    const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const devices = data.devices ?? data.result?.devices ?? [];
    const iphones = devices.filter((device) => {
      const props = device.deviceProperties ?? {};
      const type = props.deviceTypeIdentifier ?? device.deviceTypeIdentifier ?? "";
      const name = props.name ?? device.name ?? "";
      const available = device.isAvailable ?? props.isAvailable;
      return (String(type).startsWith("iPhone") || /^iPhone\b/.test(String(name))) &&
        (available === true || available === undefined);
    });
    if (iphones.length !== 1) {
      console.error(iphones.length === 0
        ? "Error: no connected iPhones found. Available iPhones:"
        : "Error: multiple connected iPhones found; specify one with --device or IOS_DEVICE_ID. Available iPhones:");
      for (const device of iphones) {
        const props = device.deviceProperties ?? {};
        console.error(`  ${props.name ?? device.name ?? "iPhone"} (${device.identifier ?? device.udid ?? "unknown ID"})`);
      }
      if (iphones.length === 0) {
        for (const device of devices) {
          const props = device.deviceProperties ?? {};
          console.error(`  ${props.name ?? device.name ?? "Unknown device"} (${device.identifier ?? device.udid ?? "unknown ID"})`);
        }
      }
      process.exit(1);
    }
    process.stdout.write(iphones[0].identifier ?? iphones[0].udid ?? "");
  ' "$DEVICE_JSON")"
  if [[ -z "$DEVICE_ID" ]]; then
    echo "Error: devicectl returned an iPhone without a device ID." >&2
    exit 1
  fi
fi

DERIVED_DATA="${TMPDIR:-/tmp}/revolve-ios-derived-data"
xcodebuild \
  -workspace ios/revolve.xcworkspace \
  -scheme revolve \
  -configuration Release \
  -destination "id=$DEVICE_ID" \
  -derivedDataPath "$DERIVED_DATA" \
  -allowProvisioningUpdates \
  build

APP_PATH="$DERIVED_DATA/Build/Products/Release-iphoneos/revolve.app"
xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"

if ((LAUNCH)); then
  xcrun devicectl device process launch --device "$DEVICE_ID" com.rickroche.revolve
fi
