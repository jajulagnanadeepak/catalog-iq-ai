import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { onApi, requests } from "../api";
import { renderRoute } from "../render";

const profile = { id: "u1", email: "ada@example.com", full_name: "Ada", is_active: true };

describe("login", () => {
  it("logs in and lands on the dashboard", async () => {
    onApi("POST /auth/login", { data: { access_token: "tok" } });
    onApi("GET /auth/me", { data: profile });
    onApi("GET /recommend", { data: [] });
    onApi("GET /products", { data: [] });
    const { router } = renderRoute("/login");

    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Secret123!");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
    expect(requests.find((r) => r.url === "/auth/login")?.data).toEqual({
      email: "ada@example.com",
      password: "Secret123!",
    });
    expect(window.localStorage.getItem("catalogiq.token")).toBe("tok");
  });

  it("shows the backend error and stays on the page", async () => {
    onApi("POST /auth/login", { status: 401, data: { detail: "Incorrect email or password." } });
    const { router } = renderRoute("/login");

    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));

    expect(await screen.findByText("Incorrect email or password.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(window.localStorage.getItem("catalogiq.token")).toBeNull();
  });

  it("explains a rate limit", async () => {
    onApi("POST /auth/login", {
      status: 429,
      data: { detail: "Too many requests. Please try again later." },
    });
    renderRoute("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "x");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByText(/Too many requests/)).toBeInTheDocument();
  });

  it("reports an unreachable server", async () => {
    onApi("POST /auth/login", "network-error");
    renderRoute("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "x");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
  });

  it("requires email and password before submitting", async () => {
    renderRoute("/login");
    await userEvent.click(await screen.findByRole("button", { name: /log in/i }));
    expect(requests.some((r) => r.url === "/auth/login")).toBe(false);
  });
});

describe("signup", () => {
  it("creates an account and lands on the dashboard", async () => {
    onApi("POST /auth/signup", { status: 201, data: { access_token: "new" } });
    onApi("GET /auth/me", { data: profile });
    onApi("GET /recommend", { data: [] });
    onApi("GET /products", { data: [] });
    const { router } = renderRoute("/signup");

    await userEvent.type(await screen.findByLabelText("Full name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Secret123!");
    await userEvent.click(screen.getByRole("button", { name: /create|sign up/i }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
  });

  it("shows a duplicate-email conflict", async () => {
    onApi("POST /auth/signup", {
      status: 409,
      data: { detail: "A user with this email already exists." },
    });
    renderRoute("/signup");
    await userEvent.type(await screen.findByLabelText("Full name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Secret123!");
    await userEvent.click(screen.getByRole("button", { name: /create|sign up/i }));
    expect(await screen.findByText("A user with this email already exists.")).toBeInTheDocument();
  });
});

describe("profile", () => {
  it("asks anonymous users to log in", async () => {
    renderRoute("/profile");
    expect(await screen.findByText("Not logged in")).toBeInTheDocument();
  });

  it("loads and saves the signed-in user's profile", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: profile });
    onApi("PUT /auth/profile", ({ data }) => ({ data: { ...profile, ...(data as object) } }));
    renderRoute("/profile");

    const size = await screen.findByLabelText("Preferred size");
    // Unset preferences start empty: nothing is invented and saved for the user.
    expect(size).toHaveValue("");
    expect(screen.getByLabelText("Style keywords")).toHaveValue("");
    await userEvent.type(size, "M");
    await userEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(requests.find((r) => r.method === "PUT")?.data).toEqual({
        full_name: "Ada",
        preferred_size: "M",
        style_keywords: "",
        phone: "",
      }),
    );
    expect(await screen.findByText("Profile updated successfully")).toBeInTheDocument();
  });
});
