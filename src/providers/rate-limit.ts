const httpDatePattern = /^(?:[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]+, \d{2}-[A-Za-z]{3}-\d{2} \d{2}:\d{2}:\d{2} GMT|[A-Za-z]{3} [A-Za-z]{3} (?:\d{2}| \d) \d{2}:\d{2}:\d{2} \d{4})$/;

export function parseRetryAfterMs(value: string | null, now: number): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  if (!httpDatePattern.test(trimmed)) return null;
  const date = Date.parse(trimmed);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("Aborted"));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type RequestPacer = {
  waitForSlot(signal?: AbortSignal): Promise<void>;
  backoff(waitMs: number, signal?: AbortSignal): Promise<void>;
  now(): number;
};

export function createRequestPacer(options: {
  minIntervalMs: number;
  clock?: { now(): number };
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): RequestPacer {
  const clock = options.clock ?? { now: () => Date.now() };
  const sleep = options.sleep ?? sleepWithSignal;
  const minimum = Math.max(0, options.minIntervalMs);
  let lastRequest = Number.NEGATIVE_INFINITY;
  let blockedUntil = Number.NEGATIVE_INFINITY;
  let requestQueue = Promise.resolve();

  return {
    now: () => clock.now(),
    async waitForSlot(signal?: AbortSignal): Promise<void> {
      if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
      const previousRequest = requestQueue;
      let release!: () => void;
      requestQueue = new Promise<void>(resolve => { release = resolve; });
      await previousRequest;
      try {
        while (true) {
          if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
          const nextAllowed = Math.max(lastRequest + minimum, blockedUntil);
          const wait = nextAllowed - clock.now();
          if (wait <= 0) break;
          await sleep(wait, signal);
        }
        lastRequest = clock.now();
      } finally {
        release();
      }
    },
    async backoff(waitMs: number, signal?: AbortSignal): Promise<void> {
      if (waitMs > 0) {
        blockedUntil = Math.max(blockedUntil, clock.now() + waitMs);
      }
      if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
      if (waitMs > 0) await sleep(waitMs, signal);
    },
  };
}
