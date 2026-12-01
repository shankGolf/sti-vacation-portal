import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgres://sti:sti@localhost:5432/sti_pto_test",
      SESSION_SECRET: "test-secret",
      DEV_AUTH_BYPASS: "false",
      SEED_DEMO: "false",
      EMAIL_PROVIDER: "console",
      GOOGLE_CALENDAR_SYNC: "false",
      APP_BASE_URL: "http://localhost:5173",
      HOURS_PER_DAY: "8",
      HOSTED_DOMAIN: "setxind.com",
    },
  },
});
