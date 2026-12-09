import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";

import { AuthLayout, FormError, PasswordInput } from "@/components/account/auth-layout";
import { authErrorMessage } from "@/lib/auth-errors";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Create account — CatalogIQ AI" },
      {
        name: "description",
        content: "Create a CatalogIQ account to save orders and preferences.",
      },
    ],
  }),
  component: SignupPage,
});

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

function SignupPage() {
  const navigate = useNavigate();
  const { signup } = useAuth();
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const passwordOk = password.length >= MIN_PASSWORD && password.length <= MAX_PASSWORD;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!passwordOk) {
      setError(`Password must be between ${MIN_PASSWORD} and ${MAX_PASSWORD} characters.`);
      return;
    }
    setLoading(true);
    try {
      const profile = await signup({ email, password, full_name: name.trim() });
      toast.success(`Welcome to CatalogIQ, ${profile.full_name || profile.email}`);
      void navigate({ to: "/dashboard" });
    } catch (err: unknown) {
      setError(authErrorMessage(err, "Could not create your account. Please check your details."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Create account"
      subtitle="Save your orders, size and style preferences."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
            Log in
          </Link>
        </>
      }
      aside={
        <div className="max-w-md">
          <p className="eyebrow !text-primary-foreground/60">Why an account</p>
          <ul className="mt-6 space-y-4">
            {[
              "Order history for every demo order you place",
              "Your bag follows you between devices",
              "Size and style keywords for better recommendations",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3 text-[15px] leading-snug">
                <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>
      }
    >
      <form className="space-y-5" onSubmit={submit}>
        <FormError message={error} />
        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            autoComplete="name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            maxLength={MAX_PASSWORD}
            aria-describedby="password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11"
          />
          <p
            id="password-hint"
            className={cn(
              "flex items-center gap-1.5 text-xs",
              passwordOk ? "text-success" : "text-muted-foreground",
            )}
          >
            <Check className="size-3.5" aria-hidden="true" /> At least {MIN_PASSWORD} characters
          </p>
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" />}
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
