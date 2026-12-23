import { resolve } from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        alias: {
            "@": resolve(__dirname, "./"),
        },
    },
    test: {
        globalSetup: ["./scripts/mysql-integration-safety.mjs"],
        setupFiles: ["./__tests__/helpers/integration-account-guard.ts"],
        environment: "node",
        globals: true,
        include: [
            "__tests__/integration/**/*.integration.test.ts",
            "modules/it/__tests__/integration/**/*.integration.test.ts",
            "modules/leave/__tests__/integration/**/*.integration.test.ts",
            "modules/stock/__tests__/integration/**/*.integration.test.ts",
        ],
        fileParallelism: false,
        maxWorkers: 1,
        testTimeout: 20_000,
        hookTimeout: 20_000,
    },
});
