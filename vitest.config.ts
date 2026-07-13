import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    globals: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/**/*.ts"],
      thresholds: {
        lines: 65,
        functions: 65,
        statements: 65,
        branches: 55,
        "src/tools/client.ts": {
          lines: 50,
          functions: 55,
          statements: 50,
          branches: 50,
        },
        "src/tools/confirmations.ts": {
          lines: 90,
          functions: 100,
          statements: 90,
          branches: 90,
        },
        "src/tools/mutation-coordinator.ts": {
          lines: 100,
          functions: 100,
          statements: 100,
          branches: 100,
        },
        "src/tools/place-order.ts": {
          lines: 75,
          functions: 100,
          statements: 75,
          branches: 60,
        },
        "src/tools/deliveries/cancel.ts": {
          lines: 75,
          functions: 80,
          statements: 75,
          branches: 60,
        },
      },
    },
  },
});
