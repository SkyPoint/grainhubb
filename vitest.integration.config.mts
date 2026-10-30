import { defineConfig } from "vitest/config";
import path from "node:path";

/** Runs against a real PostgreSQL (docker compose `db`, database grainhubb_test). */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside the Next.js server runtime; neutralise it for tests.
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    // No testing-period copies to the client's tester; the copy test sets its own address.
    env: { NOTIFICATION_COPY_EMAILS: "off" },
    testTimeout: 30_000,
  },
});
