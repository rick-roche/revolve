import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { openMobileLibrary } from "../../src/application/mobile-library";
import Integrations from "../../app/integrations";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({})),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, replace: jest.fn() }),
  Redirect: () => null,
}));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function library(overrides: Record<string, unknown> = {}) {
  const close = jest.fn();
  return {
    close,
    importPortableHistory: jest.fn(async () => ({ imported: 1, matched: 1, unmatched: 0 })),
    getReleaseDateCoverage: jest.fn(() => ({
      knownOriginalDate: 1, totalAlbums: 1, unknownOriginalDate: 0, overriddenCount: 0, cachedNegativeOrAmbiguous: 0,
    })),
    queries: { listAlbums: jest.fn(() => ({ items: [] })) },
    ...overrides,
  };
}

describe("Integrations route coverage hydration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({});
    openLibrary.mockReturnValue(library() as ReturnType<typeof openMobileLibrary>);
  });

  it("reports zero albums as genuine zero coverage", () => {
    openLibrary.mockReturnValue(library({
      getReleaseDateCoverage: jest.fn(() => ({
        knownOriginalDate: 0, totalAlbums: 0, unknownOriginalDate: 0, overriddenCount: 0, cachedNegativeOrAmbiguous: 0,
      })),
    }) as ReturnType<typeof openMobileLibrary>);

    render(<Integrations />);

    expect(screen.getByText("0 / 0 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
  });

  it.each(["open", "read"] as const)("shows a sanitized retryable failure when library %s fails", failure => {
    const first = library({
      ...(failure === "read" ? { getReleaseDateCoverage: jest.fn(() => { throw new Error("SQLITE_FAIL /private/catalogue.db secret"); }) } : {}),
    });
    const replacement = library();
    if (failure === "open") openLibrary.mockImplementationOnce(() => { throw new Error("SQLITE_FAIL /private/catalogue.db secret"); });
    else openLibrary.mockReturnValueOnce(first as ReturnType<typeof openMobileLibrary>);
    openLibrary.mockReturnValue(replacement as ReturnType<typeof openMobileLibrary>);

    const view = render(<Integrations />);

    expect(screen.getByText("Release date coverage unavailable. Try again when the local library is available.")).toBeTruthy();
    expect(screen.queryAllByText(/SQLITE_FAIL|catalogue\.db|private-token/)).toHaveLength(0);
    fireEvent.press(screen.getByRole("button", { name: "Retry coverage" }));
    expect(screen.getByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    expect(first.close).toHaveBeenCalledTimes(failure === "read" ? 1 : 0);
    view.unmount();
    expect(replacement.close).toHaveBeenCalledTimes(1);
  });

  it("closes and replaces the previous library when mode changes", () => {
    const cached = library();
    const demo = library();
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = render(<Integrations mode="cached" />);

    view.rerender(<Integrations mode="demo" />);

    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(openLibrary).toHaveBeenNthCalledWith(2, "demo");
    expect(screen.getByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous")).toBeTruthy();
    view.unmount();
    expect(demo.close).toHaveBeenCalledTimes(1);
  });

  it("keeps an in-flight import library open and ignores its result after mode changes", async () => {
    let resolveImport!: (counts: { imported: number; matched: number; unmatched: number }) => void;
    const pendingImport = new Promise<{ imported: number; matched: number; unmatched: number }>(resolve => { resolveImport = resolve; });
    const cached = library({ importPortableHistory: jest.fn(() => pendingImport) });
    const demo = library();
    openLibrary.mockReturnValueOnce(cached as ReturnType<typeof openMobileLibrary>)
      .mockReturnValueOnce(demo as ReturnType<typeof openMobileLibrary>);
    const view = render(<Integrations mode="cached" />);
    fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    fireEvent.press(screen.getByRole("button", { name: "Import JSON" }));

    view.rerender(<Integrations mode="demo" />);
    expect(cached.close).not.toHaveBeenCalled();
    await act(async () => resolveImport({ imported: 1, matched: 1, unmatched: 0 }));
    await screen.findByText("1 / 1 known original dates · 0 unknown · 0 overridden · 0 cached negative or ambiguous");
    expect(cached.close).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Imported 1; matched 1; unmatched 0.")).toBeNull();
    view.unmount();
    expect(demo.close).toHaveBeenCalledTimes(1);
  });

  it("defers closing an in-flight import library until the operation settles after unmount", async () => {
    let resolveImport!: (counts: { imported: number; matched: number; unmatched: number }) => void;
    const pendingImport = new Promise<{ imported: number; matched: number; unmatched: number }>(resolve => { resolveImport = resolve; });
    const cached = library({ importPortableHistory: jest.fn(() => pendingImport) });
    openLibrary.mockReturnValue(cached as ReturnType<typeof openMobileLibrary>);
    const view = render(<Integrations />);
    fireEvent.press(screen.getByRole("switch", { name: "Last.fm read-only history" }));
    fireEvent.press(screen.getByRole("button", { name: "Import JSON" }));

    view.unmount();
    expect(cached.close).not.toHaveBeenCalled();
    await act(async () => resolveImport({ imported: 1, matched: 1, unmatched: 0 }));
    expect(cached.close).toHaveBeenCalledTimes(1);
  });
});
