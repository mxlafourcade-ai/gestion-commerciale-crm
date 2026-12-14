import { defineConfig } from "vitest/config";
import { urlBaseDeTest } from "./test/baseDeTest.js";

// Base dédiée aux tests : la base de travail n'est jamais vidée par `pnpm test`.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: ["./test/baseDeTest.ts"],
    env: { NODE_ENV: "test", DATABASE_URL: urlBaseDeTest() },
  },
});
