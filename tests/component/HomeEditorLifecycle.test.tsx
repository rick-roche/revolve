import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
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

  const alertButtons = jest.fn();
  beforeEach(() => {
    jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => alertButtons(buttons));
    alertButtons.mockReset();
  });
  afterEach(() => jest.restoreAllMocks());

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

    const view = await render(<HomeEditor mode="cached" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByText("Recent · Shown")).toBeTruthy());
    expect(openLibrary).toHaveBeenCalledTimes(1);
    expect(library.close).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Save rename"));
    await waitFor(() => expect(reads).toBe(2));
    expect(library.renameHomeSection).toHaveBeenCalledTimes(1);
    expect(library.close).not.toHaveBeenCalled();

    await view.unmount();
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
    await render(<HomeEditor mode="cached" />);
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
    const view = await render(<HomeEditor mode="cached" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByText("Cached · Shown")).toBeTruthy());

    await view.rerender(<HomeEditor mode="demo" />);
    await waitFor(() => expect(screen.getByText("Demo · Shown")).toBeTruthy());
    expect(screen.queryByText("Cached · Shown")).toBeNull();
    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(openLibrary).toHaveBeenNthCalledWith(2, "demo");
    await view.unmount();
    expect(demo.close).toHaveBeenCalledTimes(1);
  });

  it("offers retry after open failure and opens the current source again", async () => {
    const library = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "retry", title: "Retry section", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    openLibrary.mockImplementationOnce(() => { throw new Error("private open detail"); })
      .mockReturnValueOnce(library as ReturnType<typeof openMobileLibrary>);
    await render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    await fireEvent.press(screen.getByLabelText("Retry"));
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
    await render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").props.children).toBe("Home sections could not be loaded. Library cleanup also failed.");
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    expect(failed.close).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("Home Editor: library close failed.");
    await fireEvent.press(screen.getByLabelText("Retry"));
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
    await render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Before · Shown")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Save rename"));
    expect(screen.getByText("Before · Shown")).toBeTruthy();
    expect(screen.getByRole("alert").props.children).not.toContain("private");
    expect(library.close).not.toHaveBeenCalled();
  });

  it("uses a native confirmation and consumes confirm callbacks before resetting once", async () => {
    const library = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "one", title: "Custom", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
      resetHomeSections: jest.fn(),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);
    await render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(screen.getByText("Custom · Shown")).toBeTruthy());

    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const buttons = alertButtons.mock.calls[0][0] as { text: string; onPress?: () => void }[];
    const options = jest.mocked(Alert.alert).mock.calls[0][3];
    expect(Alert.alert).toHaveBeenCalledWith(
      "Reset Home sections?",
      "Reset all Home sections to the default configuration? This replaces your current Home sections.",
      expect.any(Array),
      { cancelable: true, onDismiss: expect.any(Function) },
    );
    expect(library.resetHomeSections).not.toHaveBeenCalled();
    await act(async () => options?.onDismiss?.());
    await act(async () => buttons.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(library.resetHomeSections).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const current = alertButtons.mock.calls[1][0] as { text: string; onPress?: () => void }[];
    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const superseding = alertButtons.mock.calls[2][0] as { text: string; onPress?: () => void }[];
    await act(async () => current.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(library.resetHomeSections).not.toHaveBeenCalled();
    const confirm = superseding.find(button => button.text === "Reset to defaults")?.onPress;
    expect(confirm).toBeDefined();
    await act(async () => { confirm?.(); confirm?.(); });
    expect(library.resetHomeSections).toHaveBeenCalledTimes(1);
    expect(library.listHomeSections).toHaveBeenCalledTimes(2);
  });

  it("rejects a pending native confirmation when the source changes", async () => {
    const makeLibrary = (title: string) => ({
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: title, title, enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []), resetHomeSections: jest.fn(),
    });
    const cached = makeLibrary("Cached");
    const demo = makeLibrary("Demo");
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = await render(<HomeEditor mode="cached" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByText("Cached · Shown")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const buttons = alertButtons.mock.calls[0][0] as { text: string; onPress?: () => void }[];

    await view.rerender(<HomeEditor mode="demo" />);
    await waitFor(() => expect(screen.getByText("Demo · Shown")).toBeTruthy());
    await act(async () => buttons.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(cached.resetHomeSections).not.toHaveBeenCalled();
    expect(demo.resetHomeSections).not.toHaveBeenCalled();
  });

  it("rejects stale retry and unmount callbacks and sanitizes reset failure", async () => {
    let reads = 0;
    const failingRefresh = {
      close: jest.fn(), listHomeSections: jest.fn(() => {
        reads += 1;
        if (reads > 1) throw new Error("read failure");
        return [{ id: "one", title: "First", enabled: true }];
      }),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
      resetHomeSections: jest.fn(), removeHomeSection: jest.fn(),
    };
    const library = {
      close: jest.fn(), listHomeSections: jest.fn(() => [{ id: "active", title: "Active", enabled: true }]),
      listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
      resetHomeSections: jest.fn(() => { throw new Error("private reset detail"); }),
    };
    openLibrary.mockReturnValueOnce(failingRefresh as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(library as ReturnType<typeof openMobileLibrary>);
    const view = await render(<HomeEditor mode="cached" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByText("First · Shown")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const stale = alertButtons.mock.calls[0][0] as { text: string; onPress?: () => void }[];
    await fireEvent.press(screen.getByLabelText("Remove"));
    await waitFor(() => expect(screen.getByLabelText("Retry")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Retry"));
    await waitFor(() => expect(screen.getByText("Active · Shown")).toBeTruthy());
    await act(async () => stale.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(failingRefresh.resetHomeSections).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const current = alertButtons.mock.calls[1][0] as { text: string; onPress?: () => void }[];
    await act(async () => current.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(screen.getByText("Home could not be updated.")).toBeTruthy();
    expect(screen.getByText("Home could not be updated.").props.children).not.toContain("private");

    await fireEvent.press(screen.getByLabelText("Reset to defaults"));
    const afterPrompt = alertButtons.mock.calls[2][0] as { text: string; onPress?: () => void }[];
    await view.unmount();
    await act(async () => afterPrompt.find(button => button.text === "Reset to defaults")?.onPress?.());
    expect(library.resetHomeSections).toHaveBeenCalledTimes(1);
  });

  it("does not let throwing close escape unmount", async () => {
    const library = {
      close: jest.fn(() => { throw new Error("close detail"); }),
      listHomeSections: jest.fn(() => []), listPlaylists: jest.fn(() => []), listBuiltinQueries: jest.fn(() => []),
    };
    openLibrary.mockReturnValue(library as ReturnType<typeof openMobileLibrary>);
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
    const view = await render(<HomeEditor mode="cached" />);
    await waitFor(() => expect(library.listHomeSections).toHaveBeenCalled());
    await expect(view.unmount()).resolves.toBeUndefined();
    expect(library.close).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith("Home Editor: library close failed.");
    warning.mockRestore();
  });
});
