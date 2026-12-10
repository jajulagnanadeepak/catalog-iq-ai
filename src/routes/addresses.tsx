import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Plus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AccountLayout, SignInPrompt } from "@/components/account/account-layout";
import { AddressForm } from "@/components/account/address-form";
import { formatAddress, toInput } from "@/lib/api/account";
import { useAuth } from "@/components/auth-context";
import { EmptyState, ErrorState } from "@/components/common/states";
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
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addAddress,
  deleteAddress,
  listAddresses,
  setDefaultAddress,
  updateAddress,
  type Address,
  type AddressInput,
} from "@/lib/api/account";
import { getApiErrorMessage } from "@/lib/api/errors";

export const Route = createFileRoute("/addresses")({
  head: () => ({ meta: [{ title: "Addresses — CatalogIQ AI" }] }),
  component: AddressesPage,
});

function AddressesPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const addresses = useQuery({
    queryKey: ["addresses"],
    queryFn: listAddresses,
    enabled: isAuthenticated,
  });
  const save = (list: Address[]) => qc.setQueryData(["addresses"], list);

  const remove = useMutation({
    mutationFn: deleteAddress,
    onSuccess: (list) => {
      save(list);
      toast.success("Address deleted");
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "The address could not be deleted.")),
  });
  const makeDefault = useMutation({
    mutationFn: setDefaultAddress,
    onSuccess: (list) => {
      save(list);
      toast.success("Default address updated");
    },
    onError: (e) => toast.error(getApiErrorMessage(e, "Please try again.")),
  });

  async function submit(a: AddressInput) {
    try {
      const list =
        editing && editing !== "new" ? await updateAddress(editing.id, a) : await addAddress(a);
      save(list);
      setEditing(null);
      toast.success(editing === "new" ? "Address added" : "Address updated");
    } catch (e) {
      throw new Error(getApiErrorMessage(e, "The address could not be saved."));
    }
  }

  return (
    <AccountLayout title="Addresses" description="Saved shipping addresses for faster checkout.">
      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : !isAuthenticated ? (
        <SignInPrompt
          title="Log in to manage addresses"
          description="Saved addresses are stored with your account and used at checkout."
        />
      ) : editing ? (
        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="mb-5 text-lg">{editing === "new" ? "Add an address" : "Edit address"}</h2>
          <AddressForm
            initial={editing === "new" ? undefined : toInput(editing)}
            submitLabel={editing === "new" ? "Save address" : "Save changes"}
            onSubmit={submit}
            onCancel={() => setEditing(null)}
          />
        </section>
      ) : addresses.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : addresses.isError ? (
        <ErrorState
          title="Addresses could not be loaded"
          message={getApiErrorMessage(addresses.error, "Please try again.")}
          onRetry={() => void addresses.refetch()}
        />
      ) : addresses.data.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="No saved addresses"
          description="Add an address to use it at checkout."
          action={
            <Button onClick={() => setEditing("new")}>
              <Plus className="size-4" /> Add address
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {addresses.data.map((a) => (
              <li
                key={a.id}
                className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{a.full_name}</p>
                  {a.is_default && (
                    <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-primary">
                      Default
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{formatAddress(a)}</p>
                <p className="mt-1 text-sm text-muted-foreground">{a.phone}</p>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                    Edit
                  </Button>
                  {!a.is_default && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={makeDefault.isPending}
                      onClick={() => makeDefault.mutate(a.id)}
                    >
                      <Star className="size-3.5" /> Make default
                    </Button>
                  )}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this address?</AlertDialogTitle>
                        <AlertDialogDescription>{formatAddress(a)}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => remove.mutate(a.id)}>
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            ))}
          </ul>
          {addresses.data.length < 10 && (
            <Button variant="outline" onClick={() => setEditing("new")}>
              <Plus className="size-4" /> Add another address
            </Button>
          )}
        </div>
      )}
    </AccountLayout>
  );
}
