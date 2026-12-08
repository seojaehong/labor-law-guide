import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["tests/acceptance/k-labor-forms/**/*.test.ts"],
    setupFiles: ["tests/acceptance-support/k-labor-tools/setup.ts"],
    testTimeout: 60_000,
  },
})
