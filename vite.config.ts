import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export const SERVER_WATCH_IGNORED = [
  "**/backend/**",
  "**/__pycache__/**",
  "**/.venv*/**",
  "**/venv/**",
  "**/.pytest_cache/**",
];

export default defineConfig({
  ssrErrorLogger: false,
  serverFnErrorLogger: false,

  tanstackStart: {
    server: { entry: "server" },
  },

  vite: {
    server: {
      // The FastAPI backend lives inside the Vite root and carries Python
      // virtualenvs (100k+ files). Letting chokidar crawl them blocks the dev
      // server's event loop for minutes, so SSR module fetches time out and
      // every page renders "This page didn't load". The frontend never imports
      // from these trees, so don't watch them.
      watch: {
        ignored: SERVER_WATCH_IGNORED,
      },
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8000",
          changeOrigin: true,
          secure: false,
        },
      },
    },
  },
});
