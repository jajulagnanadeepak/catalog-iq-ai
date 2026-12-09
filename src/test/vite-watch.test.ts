// Regression: the dev server watched backend/ (Python virtualenvs, 100k+
// files). Chokidar's crawl blocked the event loop, SSR module fetches timed
// out after 60s and every route rendered "This page didn't load".
import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";

import { SERVER_WATCH_IGNORED } from "../../vite.config";

const isIgnored = (file: string) => SERVER_WATCH_IGNORED.some((g) => matchesGlob(file, g));

describe("dev server watch.ignored", () => {
  it.each([
    "C:/repo/backend/venv/Lib/site-packages/numpy/__init__.py",
    "C:/repo/backend/.venv/lib/python3.12/site-packages/x.py",
    "C:/repo/backend/.venv-p1/lib/x.py",
    "C:/repo/backend/main.py",
    "/repo/__pycache__/x.cpython-312.pyc",
  ])("ignores %s", (file) => {
    expect(isIgnored(file)).toBe(true);
  });

  it.each(["C:/repo/src/routes/index.tsx", "/repo/src/lib/api.ts", "/repo/public/favicon.ico"])(
    "still watches frontend file %s",
    (file) => {
      expect(isIgnored(file)).toBe(false);
    },
  );
});
