import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { onApi, requests } from "../api";
import { renderRoute } from "../render";

const me = { id: "u1", email: "ada@example.com", full_name: "Ada", phone: null };
const login = () => {
  window.localStorage.setItem("catalogiq.token", "tok");
  onApi("GET /auth/me", { data: me });
};
const ADDRESS = {
  id: "a1",
  full_name: "Asha Rao",
  phone: "+91 98765 43210",
  line1: "12 MG Road",
  city: "Bengaluru",
  state: "Karnataka",
  postal_code: "560001",
  country: "IN",
  is_default: true,
};

describe("addresses", () => {
  it("validates a new address before saving it", async () => {
    login();
    onApi("GET /account/addresses", { data: [] });
    onApi("POST /account/addresses", { status: 201, data: [ADDRESS] });
    renderRoute("/addresses");
    await userEvent.click(await screen.findByRole("button", { name: /add address/i }));
    await userEvent.click(screen.getByRole("button", { name: /save address/i }));
    expect(await screen.findByText("PIN codes have 6 digits.")).toBeInTheDocument();
    expect(requests.some((r) => r.method === "POST")).toBe(false);

    await userEvent.type(screen.getByLabelText("Full name"), "Asha Rao");
    await userEvent.type(screen.getByLabelText("Phone"), "+91 98765 43210");
    await userEvent.type(screen.getByLabelText("Address line 1"), "12 MG Road");
    await userEvent.type(screen.getByLabelText("City"), "Bengaluru");
    await userEvent.type(screen.getByLabelText("State / region"), "Karnataka");
    await userEvent.type(screen.getByLabelText("PIN code"), "560001");
    await userEvent.click(screen.getByRole("button", { name: /save address/i }));
    expect(await screen.findByText("Default")).toBeInTheDocument();
    expect(requests.find((r) => r.method === "POST")?.data).toMatchObject({
      postal_code: "560001",
      country: "IN",
      line2: null,
    });
  });

  it("deletes an address after confirmation", async () => {
    login();
    onApi("GET /account/addresses", { data: [ADDRESS] });
    onApi("DELETE /account/addresses/a1", { data: [] });
    renderRoute("/addresses");
    await userEvent.click(await screen.findByRole("button", { name: /delete/i }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No saved addresses")).toBeInTheDocument();
  });
});

describe("profile security", () => {
  it("checks the new passwords match before calling the API", async () => {
    login();
    renderRoute("/profile");
    await userEvent.type(await screen.findByLabelText("Current password"), "old-password");
    await userEvent.type(screen.getByLabelText("New password"), "new-password-1");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "different-2");
    await userEvent.click(screen.getByRole("button", { name: /change password/i }));
    expect(await screen.findByText("The new passwords don't match.")).toBeInTheDocument();
    expect(requests.some((r) => r.url === "/account/password")).toBe(false);
  });

  it("requires typing DELETE before deleting the account", async () => {
    login();
    onApi("POST /account/delete", { status: 204 });
    renderRoute("/profile");
    await userEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Current password"), "pw");
    await userEvent.click(within(dialog).getByRole("button", { name: /delete permanently/i }));
    expect(await within(dialog).findByText("Type DELETE to confirm.")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Type DELETE to confirm"), "DELETE");
    await userEvent.click(within(dialog).getByRole("button", { name: /delete permanently/i }));
    await waitFor(() =>
      expect(requests.find((r) => r.url === "/account/delete")?.data).toEqual({
        current_password: "pw",
        confirm: "DELETE",
      }),
    );
  });

  it("saves a valid phone number", async () => {
    login();
    onApi("PUT /auth/profile", { data: { ...me, phone: "+91 98765 43210" } });
    renderRoute("/profile");
    await userEvent.type(await screen.findByLabelText("Phone"), "12");
    await userEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await screen.findByText(/valid phone number/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Phone"));
    await userEvent.type(screen.getByLabelText("Phone"), "+91 98765 43210");
    await userEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(requests.find((r) => r.method === "PUT")?.data).toMatchObject({
        phone: "+91 98765 43210",
      }),
    );
  });
});
