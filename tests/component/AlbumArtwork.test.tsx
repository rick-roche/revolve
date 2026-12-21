import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AlbumArtwork, CachedAlbumArtwork } from "../../src/components/AlbumArtwork";

describe("album artwork", () => {
  it("announces unavailable artwork when no URI is supplied", () => {
    render(<CachedAlbumArtwork path={null} label="Kind of Blue" resolve={jest.fn()} />);

    expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();
  });

  it("renders a resolved local image URI", async () => {
    const resolve = jest.fn().mockResolvedValue("file:///synthetic/album-art.jpg");
    render(<CachedAlbumArtwork path="synthetic/album-art.jpg" label="Kind of Blue" resolve={resolve} />);

    expect(await screen.findByLabelText("Kind of Blue album artwork")).toHaveProp("source", {
      uri: "file:///synthetic/album-art.jpg",
    });
    expect(resolve).toHaveBeenCalledWith("synthetic/album-art.jpg", expect.any(AbortSignal));
  });

  it("shows accessible fallback after resolving URI fails to load", async () => {
    const resolve = jest.fn().mockResolvedValue("file:///synthetic/broken-art.jpg");
    render(<CachedAlbumArtwork path="synthetic/broken-art.jpg" label="Kind of Blue" resolve={resolve} />);

    const artwork = await screen.findByLabelText("Kind of Blue album artwork");
    fireEvent(artwork, "onError");

    await waitFor(() => {
      expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();
    });
  });

  it("retries an image when its URI changes after a load failure", () => {
    const { rerender } = render(<AlbumArtwork uri="file:///broken.jpg" label="Kind of Blue" />);
    fireEvent(screen.getByLabelText("Kind of Blue album artwork"), "onError");
    expect(screen.getByRole("image", { name: "Kind of Blue artwork unavailable" })).toBeTruthy();

    rerender(<AlbumArtwork uri="file:///working.jpg" label="Kind of Blue" />);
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
    const { rerender } = render(
      <CachedAlbumArtwork path="synthetic/old.jpg" label="Kind of Blue" resolve={resolve} />,
    );
    const oldSignal = resolve.mock.calls[0]?.[1];

    rerender(<CachedAlbumArtwork path="synthetic/current.jpg" label="Kind of Blue" resolve={resolve} />);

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
