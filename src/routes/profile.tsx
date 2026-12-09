import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, LogOut, ShieldCheck, User } from "lucide-react";

import {
  ChangeEmailDialog,
  ChangePasswordForm,
  DeleteAccountDialog,
} from "@/components/account/security-forms";
import { PHONE_RE } from "@/lib/api/account";
import { AccountLayout } from "@/components/account/account-layout";
import { useAuth, getUserInitials } from "@/components/auth-context";
import { EmptyState } from "@/components/common/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile & settings — CatalogIQ AI" },
      { name: "description", content: "Manage your CatalogIQ account and style preferences." },
    ],
  }),
  component: ProfilePage,
});

const MAX_NAME = 100;
const MAX_KEYWORDS = 200;

function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-6 py-4">
        <h2 className="font-display text-lg">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className="p-6">{children}</div>
    </section>
  );
}

function ProfilePage() {
  const { user, isLoading, isAuthenticated, updateProfile, logout } = useAuth();
  const navigate = useNavigate();

  const initial = {
    fullName: user?.full_name ?? "",
    preferredSize: user?.preferred_size ?? "",
    styleKeywords: user?.style_keywords ?? "",
    phone: user?.phone ?? "",
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof initial, string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setForm({
        fullName: user.full_name ?? "",
        preferredSize: user.preferred_size ?? "",
        styleKeywords: user.style_keywords ?? "",
        phone: user.phone ?? "",
      });
    }
  }, [user]);

  const dirty =
    form.fullName !== initial.fullName ||
    form.preferredSize !== initial.preferredSize ||
    form.styleKeywords !== initial.styleKeywords ||
    form.phone !== initial.phone;

  function validate() {
    const next: typeof errors = {};
    if (form.fullName.trim().length > MAX_NAME)
      next.fullName = `Use ${MAX_NAME} characters or fewer.`;
    if (form.preferredSize.trim().length > 20) next.preferredSize = "Use 20 characters or fewer.";
    if (form.phone.trim() && !PHONE_RE.test(form.phone.trim()))
      next.phone = "Enter a valid phone number, e.g. +91 98765 43210.";
    if (form.styleKeywords.trim().length > MAX_KEYWORDS)
      next.styleKeywords = `Use ${MAX_KEYWORDS} characters or fewer.`;
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.error("Please log in to update your profile.");
      return;
    }
    if (!validate()) return;
    setSaving(true);
    try {
      await updateProfile({
        full_name: form.fullName.trim(),
        preferred_size: form.preferredSize.trim(),
        style_keywords: form.styleKeywords.trim(),
        phone: form.phone.trim(),
      });
      toast.success("Profile updated successfully");
    } catch {
      toast.error("Failed to update profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function signOutEverywhere() {
    // POST /auth/logout revokes every token for this account server-side.
    logout();
    toast.success("Signed out on all devices");
    void navigate({ to: "/login" });
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });

  return (
    <AccountLayout title="Profile & settings" description="Your details and style preferences.">
      {isLoading ? (
        <div className="space-y-4" role="status" aria-label="Loading profile">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : !isAuthenticated ? (
        <EmptyState
          icon={User}
          title="Not logged in"
          description="Log in to manage your details, preferred size and style keywords."
          action={
            <>
              <Button asChild>
                <Link to="/login">Log in</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/signup">Create account</Link>
              </Button>
            </>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-card p-6">
            <Avatar className="size-16">
              <AvatarFallback className="bg-primary font-display text-xl text-primary-foreground">
                {getUserInitials(user)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl">{user?.full_name || "Your account"}</p>
              <p className="truncate text-sm text-muted-foreground">{user?.email}</p>
            </div>
            <span className="rounded-full border border-border px-3 py-1 text-xs capitalize text-muted-foreground">
              {user?.role ?? "customer"} · {user?.is_active === false ? "inactive" : "active"}
            </span>
          </div>

          <Panel
            title="Personal information"
            description="Your size and style keywords help the AI stylist and recommendations."
          >
            <form className="grid gap-5 sm:grid-cols-2" onSubmit={handleSave} noValidate>
              <div className="space-y-2">
                <Label htmlFor="name">Full name</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  placeholder="Your name"
                  {...field("fullName")}
                />
                {errors.fullName && (
                  <p id="fullName-error" className="text-xs text-destructive">
                    {errors.fullName}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" value={user?.email ?? ""} disabled readOnly />
                <ChangeEmailDialog currentEmail={user?.email ?? ""} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone</Label>
                <Input
                  id="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  {...field("phone")}
                />
                {errors.phone && (
                  <p id="phone-error" className="text-xs text-destructive">
                    {errors.phone}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="size">Preferred size</Label>
                <Input id="size" placeholder="e.g. M, L, 32/34" {...field("preferredSize")} />
                {errors.preferredSize && (
                  <p id="preferredSize-error" className="text-xs text-destructive">
                    {errors.preferredSize}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="style">Style keywords</Label>
                <Input
                  id="style"
                  placeholder="e.g. minimal, utility, neutral"
                  {...field("styleKeywords")}
                />
                {errors.styleKeywords && (
                  <p id="styleKeywords-error" className="text-xs text-destructive">
                    {errors.styleKeywords}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <Button type="submit" disabled={saving || !dirty}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {saving ? "Saving…" : "Save changes"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving || !dirty}
                  onClick={() => {
                    setForm(initial);
                    setErrors({});
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Panel>

          <Panel title="Security">
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <KeyRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">Password</p>
                  <p className="mb-4 text-sm text-muted-foreground">
                    Changing it signs you out on every other device.
                  </p>
                  <ChangePasswordForm />
                </div>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-5">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">Sessions</p>
                    <p className="text-sm text-muted-foreground">
                      Signing out revokes every session for this account, on all devices.
                    </p>
                  </div>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline">
                      <LogOut className="size-4" /> Sign out everywhere
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Sign out on all devices?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Every active session for {user?.email} will end. Your bag and wishlist on
                        this device are kept.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={signOutEverywhere}>Sign out</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          </Panel>

          <Panel title="Delete account">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-lg text-sm text-muted-foreground">
                Permanently delete your account and personal data. Orders are kept as anonymised
                records.
              </p>
              <DeleteAccountDialog />
            </div>
          </Panel>
        </div>
      )}
    </AccountLayout>
  );
}
