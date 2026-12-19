# iOS native simulator build smoke

Backlog: M1.1. Requirements: P01, P16. This records compilation and a limited simulator launch.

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

## Integrated launch-artwork build

**PASS — unsigned Release compile for generic iOS Simulator.** On December 19, 2026, the operator selected clean source via `git archive 6247909e9c89f97fc50a2babf9f0fc7956cc80d7`, ran `pnpm install --frozen-lockfile --offline`, generated the native iOS project and pods with `CI=1 pnpm exec expo prebuild --platform ios --clean`, and ran the `xcodebuild` command above with `-jobs 3`. The toolchain versions match those listed above. The captured log records the selected revision, setup output and `** BUILD SUCCEEDED **`. The resulting simulator bundle is 52 MiB, contains a 3.6 MiB `main.jsbundle`, and reports version `0.1.0`, build `1`.

- Build log: `/private/var/folders/c5/j425fjqd65957k6kprvdd8xc0000gn/T/opencode/revolve-integrated-ios-simulator.mpuEO5/build.log`
- App: `/private/var/folders/c5/j425fjqd65957k6kprvdd8xc0000gn/T/opencode/revolve-integrated-ios-simulator.mpuEO5/DerivedData/Build/Products/Release-iphonesimulator/revolve.app`

This revision includes launch artwork and predates the standalone Settings screen and direct playback-demo route guard.

### Simulator install and launch

**PASS — simulator Home launch.** The operator recorded installing the `6247909` app above using `xcrun simctl install` on a fresh, isolated iPhone 13 mini simulator (iOS 27.3), after checking for a listener on Metro's default port 8081 and finding none. The captured `xcrun simctl launch` output reports `com.rickroche.revolve: 45138`. Home rendered the no-catalogue state and still showed playback-demo and preview controls.

The operator captured `home-light.png` and `home-dark.png` in the same temporary directory as the build log, using `xcrun simctl io … screenshot` after requesting each appearance with `xcrun simctl ui … appearance`. The two files are byte-identical; both show light Home. A second dark capture, `home-dark-settled.png`, still shows light Home after `xcrun simctl ui … appearance` reported `dark`. Dark rendering and the final visual review remain open.

## Scope and limits

These compile runs confirm the recorded revisions can generate the native iOS project, resolve pods, bundle JavaScript, and compile a Release simulator app without signing. The compile runs do not establish physical-device behavior, accessibility, Sonos interoperability, signing or distribution.

Keep the requirement evidence distinct:

- **P01:** this is narrow native-build evidence only; it is not a signed standalone release/install result.
- **P16:** the simulator captures show only the empty Home state; responsive layout and accessibility remain unverified.
- **T01:** not satisfied by this unsigned simulator build; signed standalone physical-device validation remains separate.
- **T02:** the operator recorded launching Home on this simulator and revision without a listener on the default Metro port. The final signed artifact remains untested.
- **T43:** the empty Home captures do not establish light/dark, artwork-led, or multi-screen acceptance.

Re-run this exact native build on the integrated revision before release. For that rerun, capture `git rev-parse HEAD` and the selected source/archive command, record the tool versions and exact frozen-install and prebuild commands/results, and preserve the `xcodebuild` log so the setup evidence and compile evidence are explicit and separately reviewable. This smoke does not change the M0 hardware or integration gates.
