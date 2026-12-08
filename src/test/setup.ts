import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { onApi, resetApi } from "./api";

// jsdom gaps used by Radix/sonner/embla components.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})) as typeof window.matchMedia;
window.scrollTo = () => {};
Element.prototype.scrollIntoView ??= () => {};
URL.createObjectURL ??= () => "blob:preview";
URL.revokeObjectURL ??= () => {};

beforeEach(() => {
  window.localStorage.clear();
  resetApi();
  // Behaviour tracking is fire-and-forget; accept it by default.
  onApi("POST /intent/event", { data: { success: true } });
});

afterEach(() => {
  cleanup();
});
