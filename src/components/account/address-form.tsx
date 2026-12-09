import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COUNTRIES, validateAddress, type Address, type AddressInput } from "@/lib/api/account";
import { cn } from "@/lib/utils";

const EMPTY: AddressInput = {
  full_name: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "IN",
  is_default: false,
};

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

/** Add/edit address form with inline validation; the server validates again. */
export function AddressForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  idPrefix = "addr",
  showDefault = true,
}: {
  initial?: AddressInput | undefined;
  submitLabel: string;
  onSubmit: (a: AddressInput) => Promise<void>;
  onCancel?: (() => void) | undefined;
  idPrefix?: string;
  showDefault?: boolean;
}) {
  const [form, setForm] = useState<AddressInput>(initial ?? EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof AddressInput, string>>>({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = { ...form, line2: form.line2?.trim() ? form.line2.trim() : null };
    const errs = validateAddress(clean);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setServerError(null);
    try {
      await onSubmit(clean);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "The address could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const field = (
    key: keyof AddressInput,
    label: string,
    props: Record<string, unknown> = {},
    wide = false,
  ) => (
    <div className={cn("space-y-1.5", wide && "sm:col-span-2")}>
      <Label htmlFor={`${idPrefix}-${key}`}>{label}</Label>
      <Input
        id={`${idPrefix}-${key}`}
        value={String(form[key] ?? "")}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `${idPrefix}-${key}-error` : undefined}
        {...props}
      />
      {errors[key] && (
        <p id={`${idPrefix}-${key}-error`} className="text-xs text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {field("full_name", "Full name", { autoComplete: "name" })}
      {field("phone", "Phone", {
        autoComplete: "tel",
        inputMode: "tel",
        placeholder: "+91 98765 43210",
      })}
      {field("line1", "Address line 1", { autoComplete: "address-line1" }, true)}
      {field("line2", "Address line 2 (optional)", { autoComplete: "address-line2" }, true)}
      {field("city", "City", { autoComplete: "address-level2" })}
      {field("state", "State / region", { autoComplete: "address-level1" })}
      {field("postal_code", form.country === "IN" ? "PIN code" : "Postal code", {
        autoComplete: "postal-code",
        inputMode: form.country === "IN" ? "numeric" : "text",
      })}
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-country`}>Country</Label>
        <select
          id={`${idPrefix}-country`}
          value={form.country}
          onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
          className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {showDefault && (
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={form.is_default === true}
            onChange={(e) => setForm((f) => ({ ...f, is_default: e.target.checked }))}
          />
          Make this my default address
        </label>
      )}
      {serverError && (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {serverError}
        </p>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
