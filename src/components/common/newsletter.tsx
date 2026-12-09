import { useState, type FormEvent } from "react";
import { CheckCircle2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api/client";
import { getApiErrorMessage } from "@/lib/api/errors";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Newsletter sign-up stored by POST /newsletter (no emails are sent by this demo). */
export function Newsletter() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!EMAIL.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setError(null);
    setState("busy");
    try {
      await apiClient.post("/newsletter", { email: email.trim() });
      setState("done");
    } catch (err) {
      setState("idle");
      setError(getApiErrorMessage(err, "Sign-up failed. Please try again."));
    }
  }

  return (
    <section className="container-page py-12" aria-labelledby="newsletter-heading">
      <div className="grid grid-cols-1 items-center gap-6 rounded-2xl border border-border bg-accent px-6 py-10 sm:px-12 lg:grid-cols-2">
        <div>
          <span className="grid size-11 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Mail className="size-5" aria-hidden="true" />
          </span>
          <h2 id="newsletter-heading" className="mt-4 text-2xl sm:text-3xl">
            New arrivals, first
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Join the list for new arrivals and offers. Your address is stored for this demo store;
            no marketing emails are sent yet.
          </p>
        </div>
        {state === "done" ? (
          <p role="status" className="flex items-center gap-2 font-medium text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" /> You&apos;re on the list.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="newsletter-email" className="sr-only">
              Email address
            </label>
            <Input
              id="newsletter-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "newsletter-error" : undefined}
              className="h-11 flex-1 bg-card"
            />
            <Button type="submit" size="lg" disabled={state === "busy"}>
              {state === "busy" ? "Joining…" : "Subscribe"}
            </Button>
            {error && (
              <p
                id="newsletter-error"
                role="alert"
                className="text-xs text-destructive sm:basis-full"
              >
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
