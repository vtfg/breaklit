import { defineConfig } from "vitest/config"

export default defineConfig({
  ssr: {
    resolve: {
      conditions: ["@faultkit/source", "node", "import", "default"],
    },
  },
  test: {
    environment: "node",
    include: ["packages/*/tests/**/*.test.ts", "examples/*/tests/**/*.test.ts"],
    fileParallelism: false,
    restoreMocks: true,
    unstubEnvs: true,
  },
})
