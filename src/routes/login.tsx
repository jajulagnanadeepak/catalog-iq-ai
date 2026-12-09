import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { AuthLayout, FormError, PasswordInput } from "@/components/account/auth-layout";
import { authErrorMessage } from "@/lib/auth-errors";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Log in — CatalogIQ AI" },
      { name: "description", content: "Log in to your CatalogIQ account." },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const profile = await login({ email, password });
      toast.success(`Welcome back, ${profile.full_name || profile.email}`);
      void navigate({ to: "/dashboard" });
    } catch (err: unknown) {
      setError(authErrorMessage(err, "Incorrect email or password."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to see your orders, saved pieces and recommendations."
      footer={
        <>
          New to CatalogIQ?{" "}
          <Link to="/signup" className="font-medium text-foreground underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
      aside={
        <div className="max-w-md">
          <p className="eyebrow !text-primary-foreground/60">CatalogIQ AI</p>
          <p className="mt-4 font-display text-4xl leading-tight">
            Search the way you’d describe it to a friend.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-primary-foreground/70">
            “A warm coat for rainy commutes under $300.” Semantic search, an AI stylist and a budget
            planner work across the whole store.
          </p>
        </div>
      }
    >
      <form className="space-y-5" onSubmit={submit}>
        <FormError message={error} />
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
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11"
          />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" />}
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
