import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const vitestPackage = new URL(import.meta.resolve("vitest/package.json"));
const vitestBin = fileURLToPath(new URL("./vitest.mjs", vitestPackage));
const result = spawnSync(
  process.execPath,
  [vitestBin, "run", "src/database/__tests__/query-executor.test.ts"],
  {
    stdio: "inherit",
    env: { ...process.env, REVOLVE_BENCHMARK: "1" },
  },
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
