import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AlbumArtwork, CachedAlbumArtwork } from "../../src/components/AlbumArtwork";
import { SonosArtwork } from "../../src/components/SonosArtwork";

jest.mock("../../src/application/sonos-session-context", () => ({
  useOptionalSonosSession: () => null,
  useOptionalSonosSelector: (_selector: unknown, fallback: unknown) => fallback,
}));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: () => jest.fn() }));

describe("album artwork", () => {
  it.each([2, 3, 4])("renders an accessible mosaic for %i artist artwork paths", async (count) => {
    await render(<SonosArtwork path={null} paths={Array.from({ length: count }, (_, i) => `album-${i}`)} label="Artist" circular demo />);
    expect(screen.getByTestId("artist-artwork-mosaic")).toHaveProp("accessibilityLabel", "Artist artwork");
    expect(screen.getAllByLabelText("Artist artwork")).toHaveLength(1);
  });

  it("uses single artwork for one path", async () => {
    await render(<SonosArtwork path={null} paths={["album-1"]} label="Artist" circular demo />);
    expect(screen.queryByTestId("artist-artwork-mosaic")).toBeNull();
    expect(screen.getByRole("image", { name: "Artist artwork unavailable" })).toBeTruthy();
  });

  it("preserves the placeholder for zero paths", async () => {
    await render(<SonosArtwork path={null} paths={[]} label="Artist" circular demo />);
    expect(screen.queryByTestId("artist-artwork-mosaic")).toBeNull();
    expect(screen.getByRole("image", { name: "Artist artwork unavailable" })).toBeTruthy();
  });

  it("announces unavailable artwork when no URI is supplied", async () => {
    await render(<CachedAlbumArtwork path={null} label="Kind of Blue" resolve={jest.fn()} />);

    expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();
  });

  it("renders a resolved local image URI", async () => {
    const resolve = jest.fn().mockResolvedValue("file:///synthetic/album-art.jpg");
    await render(<CachedAlbumArtwork path="synthetic/album-art.jpg" label="Kind of Blue" resolve={resolve} />);

    expect(await screen.findByLabelText("Kind of Blue album artwork")).toHaveProp("source", {
      uri: "file:///synthetic/album-art.jpg",
    });
    expect(resolve).toHaveBeenCalledWith("synthetic/album-art.jpg", expect.any(AbortSignal));
  });

  it("shows accessible fallback after resolving URI fails to load", async () => {
    const resolve = jest.fn().mockResolvedValue("file:///synthetic/broken-art.jpg");
    await render(<CachedAlbumArtwork path="synthetic/broken-art.jpg" label="Kind of Blue" resolve={resolve} />);

    const artwork = await screen.findByLabelText("Kind of Blue album artwork");
    fireEvent(artwork, "onError");

    await waitFor(() => {
      expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();
    });
  });

  it("retries an image when its URI changes after a load failure", async () => {
    const { rerender } = await render(<AlbumArtwork uri="file:///broken.jpg" label="Kind of Blue" />);
    await fireEvent(screen.getByLabelText("Kind of Blue album artwork"), "onError");
    expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();

    await rerender(<AlbumArtwork uri="file:///working.jpg" label="Kind of Blue" />);
    expect(screen.getByLabelText("Kind of Blue album artwork")).toHaveProp("source", {
      uri: "file:///working.jpg",
    });
  });

  it("aborts the previous resolver when the path changes and ignores its late result", async () => {
    let finishOldRequest!: (uri: string) => void;
    const resolve = jest.fn((path: string, _signal: AbortSignal) => {
      if (path === "synthetic/old.jpg") {
        return new Promise<string>((resolveOld) => {
          finishOldRequest = resolveOld;
        });
      }
      return Promise.resolve("file:///synthetic/current.jpg");
    });
    const { rerender } = await render(
      <CachedAlbumArtwork path="synthetic/old.jpg" label="Kind of Blue" resolve={resolve} />,
    );
    const oldSignal = resolve.mock.calls[0]?.[1];

    await rerender(<CachedAlbumArtwork path="synthetic/current.jpg" label="Kind of Blue" resolve={resolve} />);

    expect(oldSignal?.aborted).toBe(true);
    expect(await screen.findByLabelText("Kind of Blue album artwork")).toHaveProp("source", {
      uri: "file:///synthetic/current.jpg",
    });

    await act(async () => {
      finishOldRequest("file:///synthetic/obsolete.jpg");
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Kind of Blue album artwork")).toHaveProp("source", {
      uri: "file:///synthetic/current.jpg",
    });
  });
});
