# iOS native simulator build smoke

Backlog: M1.1. Requirements: P01, P16. This is build evidence only.

## Result

**PASS — unsigned Release build for generic iOS Simulator.** The operator recorded selecting a clean source archive at revision `a7333953ff7550f509afcd488ea7a59949a3b1e5`, installing dependencies from the frozen lockfile, and generating the iOS project and CocoaPods workspace. The captured Xcode build log attests the generic Simulator Release `xcodebuild` invocation with signing disabled and ends in `** BUILD SUCCEEDED **`. The log does not independently attest the archived source revision or the earlier install/prebuild steps.

The generated app bundle was 51 MiB and contained a 3.6 MiB `main.jsbundle`. Generated project, derived data, and build logs are local temporary artifacts and are not committed:

- App: `/var/folders/c5/j425fjqd65957k6kprvdd8xc0000gn/T/opencode/revolve-ios-native-build-smoke.icCUWx/DerivedData/Build/Products/Release-iphonesimulator/revolve.app`
- Captured build output: `/Users/rick/.local/share/opencode/shell/d64f2ccd4b91e633b97313118de58839fd57bdd7/sh_29083bef4001BRcBkc1y6Q6lOH.out`

## Reproduction

Run from a checkout containing the recorded revision. The temporary source tree ensures generated iOS files and derived data do not modify the checkout.

```sh
REV=a7333953ff7550f509afcd488ea7a59949a3b1e5
SMOKE_DIR="$(mktemp -d "$TMPDIR/opencode/revolve-ios-native-build-smoke.XXXXXX")"
git archive "$REV" | tar -x -C "$SMOKE_DIR"
cd "$SMOKE_DIR"
pnpm install --frozen-lockfile
pnpm exec expo prebuild --platform ios --clean
xcodebuild \
  -workspace ios/revolve.xcworkspace \
  -scheme revolve \
  -configuration Release \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$SMOKE_DIR/DerivedData" \
  CODE_SIGNING_ALLOWED=NO \
  build
```

`expo prebuild` installed CocoaPods as part of project generation. It emitted the expected no-Git-repository notice because `git archive` creates a clean source tree without `.git`; prebuild and pod installation completed successfully.

## Operator-recorded toolchain and setup

The following environment and setup details were recorded by the operator; they are not established by the Xcode build log itself.
- macOS host with Xcode selected at `/Applications/Xcode.app/Contents/Developer`
- Xcode `27.3` (build `27C47`); iOS Simulator SDK `27.3`
- Node.js `v26.12.0`
- pnpm `10.12.1` (project-pinned)
- Expo CLI from locked Expo `54.0.37`
- CocoaPods `1.17.0`

## Scope and limits

This confirms the current source can generate its native iOS project, resolve the existing pods, bundle JavaScript, and compile a Release simulator app without signing. It does **not** install or launch the app, boot or modify simulator state, validate a physical device, exercise app behavior or accessibility, contact a network or Sonos speaker, or verify signing/distribution.

Keep the requirement evidence distinct:

- **P01:** this is narrow native-build evidence only; it is not a signed standalone release/install result.
- **P16:** no visual, responsive-layout, or accessibility review was performed; there are no screenshots.
- **T01:** not satisfied by this unsigned simulator build; signed standalone physical-device validation remains separate.
- **T02:** a successful build does not prove runtime independence from a development server.
- **T43:** no visual screenshots were captured or reviewed.

Re-run this exact native build on the integrated revision before release. For that rerun, capture `git rev-parse HEAD` and the selected source/archive command, record the tool versions and exact frozen-install and prebuild commands/results, and preserve the `xcodebuild` log so the setup evidence and compile evidence are explicit and separately reviewable. This smoke does not change the M0 hardware or integration gates.
