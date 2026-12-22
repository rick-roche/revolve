#!/usr/bin/env bash
set -euo pipefail

LAUNCH=0
DEVICE_ID="${IOS_DEVICE_ID:-}"
DEVELOPMENT_TEAM="${IOS_DEVELOPMENT_TEAM:-}"

usage() {
  echo "Usage: $0 [--device <id>] [--launch]" >&2
}

while (($#)); do
  case "$1" in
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

if [[ -z "$DEVELOPMENT_TEAM" ]]; then
  echo "Error: set IOS_DEVELOPMENT_TEAM to the Apple Developer Team ID used for signing." >&2
  exit 2
fi

CI=1 EXPO_NO_TELEMETRY=1 pnpm exec expo prebuild --platform ios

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
      const hw = device.hardwareProperties ?? {};
      const conn = device.connectionProperties ?? {};
      const isPhysical = hw.reality === "physical";
      const isIphone = hw.deviceType === "iPhone" || /^iPhone/i.test(String(hw.marketingName ?? device.deviceProperties?.name ?? ""));
      const isConnected = conn.tunnelState === "connected" || conn.transportType === "wired" || conn.transportType === "localNetwork";
      return isPhysical && isIphone && isConnected;
    });
    if (iphones.length !== 1) {
      console.error(iphones.length === 0
        ? "Error: no connected physical iPhones found. Available devices:"
        : "Error: multiple connected physical iPhones found; specify one with --device or IOS_DEVICE_ID. Available iPhones:");
      const list = iphones.length > 0 ? iphones : devices;
      for (const device of list) {
        const props = device.deviceProperties ?? {};
        const hw = device.hardwareProperties ?? {};
        console.error(`  ${props.name ?? device.name ?? "Unknown device"} (${hw.udid ?? device.identifier ?? "unknown ID"}) [${hw.reality ?? "unknown"}]`);
      }
      process.exit(1);
    }
    const chosen = iphones[0];
    process.stdout.write(chosen.hardwareProperties?.udid ?? chosen.identifier ?? "");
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
  ENABLE_USER_SCRIPT_SANDBOXING=NO \
  DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" \
  build

APP_PATH="$DERIVED_DATA/Build/Products/Release-iphoneos/revolve.app"
xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"

if ((LAUNCH)); then
  xcrun devicectl device process launch --device "$DEVICE_ID" com.rickroche.revolve
fi
