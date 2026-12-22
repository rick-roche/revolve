import { expect, it } from "vitest";
import { buildMusicBrainzUserAgent, sleepWithSignal } from "../musicbrainz-enrichment";

it("formats the MusicBrainz user agent with a default or supplied version", () => {
  expect(buildMusicBrainzUserAgent()).toBe("Revolve/0.1.0 ( https://github.com/rick-roche/revolve )");
  expect(buildMusicBrainzUserAgent(" 2.3.4 ")).toBe("Revolve/2.3.4 ( https://github.com/rick-roche/revolve )");
});

it("resolves abortable sleep after its delay and rejects on early abort", async () => {
  await expect(sleepWithSignal(0)).resolves.toBeUndefined();
  const before = new AbortController();
  before.abort(new Error("before"));
  await expect(sleepWithSignal(100, before.signal)).rejects.toThrow("before");

  const during = new AbortController();
  const sleeping = sleepWithSignal(10_000, during.signal);
  during.abort(new Error("during"));
  await expect(sleeping).rejects.toThrow("during");
});
