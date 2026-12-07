import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["tests/acceptance/toego-next/**/*.test.ts"],
    setupFiles: ["tests/acceptance-support/toego-next/setup.ts"],
  },
})
