import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { routeTree } from "@/routeTree.gen";

// The root route's shellComponent renders <html>/<head>/<Scripts/>, which only
// TanStack Start's server renders. Everything else (providers, layout,
// not-found and error components, every page) is the real app.
(routeTree.options as { shellComponent?: unknown }).shellComponent = undefined;

/** Render the real app at `path` in an in-memory router. */
export function renderRoute(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const result = render(<RouterProvider router={router} />);
  return { ...result, router, queryClient };
}
