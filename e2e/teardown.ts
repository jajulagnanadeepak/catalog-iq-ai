import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Deletes only pw-e2e-*@example.com accounts and the records they own. */
export default function teardown() {
  const backend = path.resolve("backend");
  const py = [
    path.join(backend, "venv/Scripts/python.exe"),
    path.join(backend, "venv/bin/python"),
  ].find(existsSync);
  if (!py) {
    console.warn("[e2e] backend venv not found; test accounts were not cleaned up");
    return;
  }
  const out = execFileSync(py, ["-m", "scripts.cleanup_e2e_accounts"], {
    cwd: backend,
    encoding: "utf8",
  });
  console.log(out.trim());
}
