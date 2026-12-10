/** Account self-service and saved addresses (WS-P3). */
import { apiClient } from "./client";
import { setToken } from "./auth";

export interface Address {
  id: string;
  full_name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
}

export type AddressInput = Omit<Address, "id" | "is_default"> & { is_default?: boolean };

/** Changes the password; other sessions end and this one gets a fresh token. */
export async function changePassword(current_password: string, new_password: string) {
  const { data } = await apiClient.post<{ access_token: string }>("/account/password", {
    current_password,
    new_password,
  });
  setToken(data.access_token);
}

export async function changeEmail(new_email: string, current_password: string) {
  const { data } = await apiClient.post<{ access_token: string }>("/account/email", {
    new_email,
    current_password,
  });
  setToken(data.access_token);
}

export async function deleteAccount(current_password: string) {
  await apiClient.post("/account/delete", { current_password, confirm: "DELETE" });
}

export async function listAddresses(): Promise<Address[]> {
  return (await apiClient.get<Address[]>("/account/addresses")).data;
}

export async function addAddress(body: AddressInput): Promise<Address[]> {
  return (await apiClient.post<Address[]>("/account/addresses", body)).data;
}

export async function updateAddress(id: string, body: AddressInput): Promise<Address[]> {
  return (await apiClient.put<Address[]>(`/account/addresses/${encodeURIComponent(id)}`, body))
    .data;
}

export async function setDefaultAddress(id: string): Promise<Address[]> {
  return (await apiClient.post<Address[]>(`/account/addresses/${encodeURIComponent(id)}/default`))
    .data;
}

export async function deleteAddress(id: string): Promise<Address[]> {
  return (await apiClient.delete<Address[]>(`/account/addresses/${encodeURIComponent(id)}`)).data;
}

export const COUNTRIES: { code: string; name: string }[] = [
  { code: "IN", name: "India" },
  { code: "US", name: "United States" },
  { code: "GB", name: "United Kingdom" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "SG", name: "Singapore" },
];

export const PHONE_RE = /^\+?[0-9][0-9 -]{6,18}[0-9]$/;

/** Client-side check mirroring the server's rules (the server re-validates). */
export function validateAddress(a: AddressInput): Partial<Record<keyof AddressInput, string>> {
  const e: Partial<Record<keyof AddressInput, string>> = {};
  if (a.full_name.trim().length < 2) e.full_name = "Enter the recipient's name.";
  if (!PHONE_RE.test(a.phone.trim())) e.phone = "Enter a valid phone number, e.g. +91 98765 43210.";
  if (a.line1.trim().length < 3) e.line1 = "Enter the street address.";
  if (a.city.trim().length < 2) e.city = "Enter the city.";
  if (a.state.trim().length < 2) e.state = "Enter the state or region.";
  const pc = a.postal_code.trim();
  if (a.country === "IN" ? !/^[1-9][0-9]{5}$/.test(pc) : !/^[A-Za-z0-9 -]{3,12}$/.test(pc))
    e.postal_code = a.country === "IN" ? "PIN codes have 6 digits." : "Enter a valid postal code.";
  return e;
}

export function toInput(a: Address): AddressInput {
  return {
    full_name: a.full_name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2 ?? "",
    city: a.city,
    state: a.state,
    postal_code: a.postal_code,
    country: a.country,
    is_default: a.is_default,
  };
}

export function formatAddress(
  a: Pick<Address, "line1" | "line2" | "city" | "state" | "postal_code" | "country">,
) {
  return [a.line1, a.line2, `${a.city}, ${a.state} ${a.postal_code}`, a.country]
    .filter(Boolean)
    .join(", ");
}
