// Vitest runs outside the TanStack Start/Lovable build: plain React + path
// aliases, jsdom. Pages are mounted in an in-memory router (src/test/render.tsx).
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    restoreMocks: true,
    env: { VITE_API_BASE_URL: "/api", VITE_USE_MOCKS: "false" },
  },
});
