import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("playback demo release route boundary", () => {
  it("redirects non-development builds before mounting simulator initialization", () => {
    const source = readFileSync(resolve(process.cwd(), "app/playback-demo.tsx"), "utf8");
    const boundary = source.indexOf("if (!__DEV__) return <Redirect href=\"/\" />;");
    const demoScreen = source.indexOf("return <PlaybackDemoScreen />;");

    expect(boundary).toBeGreaterThan(-1);
    expect(demoScreen).toBeGreaterThan(boundary);
    expect(source.indexOf("function PlaybackDemoScreen()")).toBeGreaterThan(boundary);
    expect(source.indexOf("new SimulatorProvider")).toBeGreaterThan(demoScreen);
    expect(source.indexOf('openMobileLibrary("demo")')).toBeGreaterThan(demoScreen);
  });
});
