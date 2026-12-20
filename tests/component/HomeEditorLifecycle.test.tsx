import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import HomeEditor from "../../app/home-editor";
import { openMobileLibrary } from "../../src/application/mobile-library";

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, replace: jest.fn() }),
  Redirect: () => null,
}));

jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: jest.fn(() => jest.fn()) }));

const openLibrary = jest.mocked(openMobileLibrary);

describe("HomeEditor library lifecycle", () => {
  beforeEach(() => openLibrary.mockReset());

  it("uses one live handle for initial load and mutations, then closes it on unmount", async () => {
    let closed = false;
    let reads = 0;
    const library = {
      close: jest.fn(() => { closed = true; }),
      listHomeSections: jest.fn(() => {
        if (closed) throw new Error("closed library");
        reads += 1;
        return [{ id: "recently-added", title: "Recent", enabled: true }];
      }),
      listPlaylists: jest.fn(() => []),
      listBuiltinQueries: jest.fn(() => []),
      renameHomeSection: jest.fn(() => { if (closed) throw new Error("closed library"); }),
      reorderHomeSections: jest.fn(), setHomeSectionEnabled: jest.fn(), removeHomeSection: jest.fn(),
      addBuiltinHomeSection: jest.fn(), pinPlaylistToHome: jest.fn(), resetHomeSections: jest.fn(),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);

    const view = render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Recent · Shown")).toBeTruthy());
    expect(openLibrary).toHaveBeenCalledTimes(1);
    expect(library.close).not.toHaveBeenCalled();

    fireEvent.press(screen.getByLabelText("Save rename"));
    await waitFor(() => expect(reads).toBe(2));
    expect(library.renameHomeSection).toHaveBeenCalledTimes(1);
    expect(library.close).not.toHaveBeenCalled();

    view.unmount();
    expect(library.close).toHaveBeenCalledTimes(1);
    expect(closed).toBe(true);
  });

  it("closes a handle whose initial load fails", async () => {
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    const library = {
      close: jest.fn(() => { throw new Error("close detail"); }),
      listHomeSections: jest.fn(() => { throw new Error("load unavailable"); }),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);
    render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Home sections could not be loaded. Library cleanup also failed.")).toBeTruthy());
    expect(library.close).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("Home Editor: library close failed.");
    warning.mockRestore();
  });

  it("closes and replaces the handle when the source mode changes", async () => {
    const makeLibrary = (title: string) => ({
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: title, title, enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    });
    const cached = makeLibrary("Cached");
    const demo = makeLibrary("Demo");
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Cached · Shown")).toBeTruthy());

    view.rerender(<HomeEditor mode="demo" />);
    await waitFor(() => expect(screen.getByText("Demo · Shown")).toBeTruthy());
    expect(screen.queryByText("Cached · Shown")).toBeNull();
    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(openLibrary).toHaveBeenNthCalledWith(2, "demo");
    view.unmount();
    expect(demo.close).toHaveBeenCalledTimes(1);
  });

  it("offers retry after open failure and opens the current source again", async () => {
    const library = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "retry", title: "Retry section", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    openLibrary.mockImplementationOnce(() => { throw new Error("private open detail"); })
      .mockReturnValueOnce(library as ReturnType<typeof openMobileLibrary>);
    render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    fireEvent.press(screen.getByLabelText("Retry"));
    await waitFor(() => expect(screen.getByText("Retry section · Shown")).toBeTruthy());
    expect(openLibrary).toHaveBeenNthCalledWith(2, "sonos");
  });

  it("clears the snapshot after refresh failure and tolerates throwing close", async () => {
    const failed = {
      close: jest.fn(() => { throw new Error("close detail"); }),
      listHomeSections: jest.fn(() => { throw new Error("private read detail"); }),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    const recovered = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "recovered", title: "Recovered", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    openLibrary.mockReturnValueOnce(failed as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(recovered as ReturnType<typeof openMobileLibrary>);
    render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").props.children).toBe("Home sections could not be loaded. Library cleanup also failed.");
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    expect(failed.close).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("Home Editor: library close failed.");
    fireEvent.press(screen.getByLabelText("Retry"));
    await waitFor(() => expect(screen.getByText("Recovered · Shown")).toBeTruthy());
    expect(openLibrary).toHaveBeenNthCalledWith(2, "sonos");
    warning.mockRestore();
  });

  it("keeps the truthful snapshot after a failed mutation and sanitizes the error", async () => {
    const library = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "one", title: "Before", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
      renameHomeSection: jest.fn(() => { throw new Error("private write detail"); }),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);
    render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Before · Shown")).toBeTruthy());
    fireEvent.press(screen.getByLabelText("Save rename"));
    expect(screen.getByText("Before · Shown")).toBeTruthy();
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    expect(library.close).not.toHaveBeenCalled();
  });

  it("does not let throwing close escape unmount", async () => {
    const library = {
      close: jest.fn(() => { throw new Error("close detail"); }),
      listHomeSections: jest.fn(() => []), listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    const view = render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(library.listHomeSections).toHaveBeenCalled());
    expect(() => view.unmount()).not.toThrow();
    expect(library.close).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("Home Editor: library close failed.");
    warning.mockRestore();
  });
});
