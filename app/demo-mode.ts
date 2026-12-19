type ModeInput = string | string[] | undefined;

export function isDemoModeInput(mode: ModeInput): boolean {
  return Array.isArray(mode) ? mode.includes("demo") : mode === "demo";
}

export function isDemoModeBlocked(queryMode: ModeInput, suppliedMode?: string): boolean {
  if (__DEV__) return false;
  const mode = suppliedMode ?? queryMode;
  return isDemoModeInput(mode);
}
