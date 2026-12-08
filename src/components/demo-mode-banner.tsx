import { FlaskConical } from "lucide-react";

import { USE_MOCKS } from "@/lib/api/client";

/**
 * Shown on every page while mock mode (VITE_USE_MOCKS=true) is on, so demo
 * data can never be mistaken for live results.
 */
export function DemoModeBanner() {
  if (!USE_MOCKS) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-100 px-4 py-2 text-center text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <FlaskConical className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        Demo mode: when the backend can&apos;t be reached, pages show built-in sample data instead
        of live results.
      </span>
    </div>
  );
}
