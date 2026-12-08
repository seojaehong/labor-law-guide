import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["tests/acceptance/k-labor-remote-xlsx/**/*.test.ts"],
    setupFiles: ["tests/acceptance-support/toego-next/setup.ts"],
  },
})
