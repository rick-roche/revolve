const activeJobs = new Set<string>();

export async function runSyncJobExclusive(
  key: string,
  task: () => Promise<unknown>,
): Promise<boolean> {
  if (activeJobs.has(key)) return false;
  activeJobs.add(key);
  try {
    await task();
    return true;
  } finally {
    activeJobs.delete(key);
  }
}
