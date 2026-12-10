import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  ADMIN_CATEGORIES,
  createProduct,
  setProductImages,
  updateProduct,
  uploadProductImage,
  type AdminProduct,
  type ProductInput,
} from "@/lib/api/admin";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

type Draft = Record<
  | "name"
  | "brand"
  | "category"
  | "price"
  | "original_price"
  | "description"
  | "gender"
  | "product_type"
  | "colors"
  | "sizes"
  | "tags",
  string
> & { in_stock: boolean };

function toDraft(p?: AdminProduct): Draft {
  return {
    name: p?.name ?? "",
    brand: p?.brand ?? "",
    category: p?.category ?? "Tops",
    price: p ? String(p.price) : "",
    original_price: p?.original_price ? String(p.original_price) : "",
    description: p?.description ?? "",
    gender: p?.gender ?? "unisex",
    product_type: p?.product_type ?? "",
    colors: (p?.colors ?? []).join(", "),
    sizes: (p?.sizes ?? []).join(", "),
    tags: (p?.tags ?? []).join(", "),
    in_stock: p?.in_stock !== false,
  };
}

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** Client-side checks mirror the server's; the server validates again. */
function validateDraft(d: Draft): {
  errors: Partial<Record<keyof Draft, string>>;
  body?: ProductInput;
} {
  const errors: Partial<Record<keyof Draft, string>> = {};
  const price = Number(d.price);
  const original = d.original_price.trim() ? Number(d.original_price) : null;
  if (d.name.trim().length < 2) errors.name = "Enter a product name.";
  if (!d.brand.trim()) errors.brand = "Enter a brand.";
  if (!(price > 0)) errors.price = "Enter a price above zero.";
  if (original !== null && !(original > price))
    errors.original_price = "The original price must be higher than the price, or empty.";
  if (d.description.trim().length < 10) errors.description = "Write at least 10 characters.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    body: {
      name: d.name.trim(),
      brand: d.brand.trim(),
      category: d.category,
      price,
      original_price: original,
      currency: "USD",
      description: d.description.trim(),
      gender: d.gender as ProductInput["gender"],
      product_type: d.product_type.trim() || null,
      colors: list(d.colors),
      sizes: list(d.sizes),
      tags: list(d.tags),
      in_stock: d.in_stock,
    },
  };
}

export function ProductEditor({
  product,
  open,
  onClose,
}: {
  product: AdminProduct | null;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        {open && <EditorBody key={product?.id ?? "new"} product={product} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function EditorBody({ product, onClose }: { product: AdminProduct | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState<AdminProduct | null>(product);
  const [d, setD] = useState<Draft>(toDraft(product ?? undefined));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin", "products"] });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { errors: errs, body } = validateDraft(d);
    setErrors(errs);
    if (!body) return;
    setBusy(true);
    setServerError(null);
    try {
      const saved = current ? await updateProduct(current.id, body) : await createProduct(body);
      setCurrent(saved);
      refresh();
      toast.success(
        current ? "Product saved." : `Created ${saved.name} (${saved.id}). Add images next.`,
      );
    } catch (err) {
      setServerError(getApiErrorMessage(err, "The product could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (!current) return;
    setUploading(true);
    try {
      setCurrent(await uploadProductImage(current.id, file));
      refresh();
      toast.success("Image uploaded.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The image could not be uploaded."));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function reorder(images: string[]) {
    if (!current) return;
    try {
      setCurrent(await setProductImages(current.id, images));
      refresh();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The images could not be updated."));
    }
  }

  const field = (
    key: keyof Draft,
    label: string,
    props: Record<string, unknown> = {},
    wide = false,
  ) => (
    <div className={cn("space-y-1.5", wide && "sm:col-span-2")}>
      <Label htmlFor={`pe-${key}`}>{label}</Label>
      <Input
        id={`pe-${key}`}
        value={String(d[key])}
        onChange={(e) => setD((x) => ({ ...x, [key]: e.target.value }))}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `pe-${key}-err` : undefined}
        {...props}
      />
      {errors[key] && (
        <p id={`pe-${key}-err`} className="text-xs text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );
  const images = current?.images?.length ? current.images : current?.image ? [current.image] : [];

  return (
    <>
      <SheetHeader>
        <SheetTitle className="font-display text-xl">
          {current ? `Edit ${current.name}` : "New product"}
        </SheetTitle>
        <SheetDescription>
          {current ? (
            <span className="font-mono text-xs">
              {current.id} · {current.sku}
            </span>
          ) : (
            "Save the details first, then add images."
          )}
        </SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4 pb-8">
        <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {field("name", "Name", {}, true)}
          {field("brand", "Brand")}
          <div className="space-y-1.5">
            <Label htmlFor="pe-category">Category</Label>
            <select
              id="pe-category"
              value={d.category}
              onChange={(e) => setD((x) => ({ ...x, category: e.target.value }))}
              className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              {ADMIN_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {field("price", "Price (USD)", { inputMode: "decimal" })}
          {field("original_price", "Original price (if on sale)", { inputMode: "decimal" })}
          <div className="space-y-1.5">
            <Label htmlFor="pe-gender">Shop for</Label>
            <select
              id="pe-gender"
              value={d.gender}
              onChange={(e) => setD((x) => ({ ...x, gender: e.target.value }))}
              className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="unisex">Unisex</option>
              <option value="men">Men</option>
              <option value="women">Women</option>
            </select>
          </div>
          {field("product_type", "Product type (e.g. Shirt)")}
          {field("colors", "Colours (comma-separated)")}
          {field("sizes", "Sizes (comma-separated)")}
          {field("tags", "Search tags (comma-separated)", {}, true)}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pe-description">Description</Label>
            <Textarea
              id="pe-description"
              rows={4}
              value={d.description}
              onChange={(e) => setD((x) => ({ ...x, description: e.target.value }))}
              aria-invalid={errors.description ? true : undefined}
            />
            {errors.description && <p className="text-xs text-destructive">{errors.description}</p>}
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={d.in_stock}
              onChange={(e) => setD((x) => ({ ...x, in_stock: e.target.checked }))}
            />
            Available to buy
          </label>
          {serverError && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {serverError}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {current ? "Save changes" : "Create product"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </form>

        {current && (
          <section aria-labelledby="pe-images" className="border-t border-border pt-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 id="pe-images" className="text-sm font-semibold">
                Images ({images.length}/8)
              </h3>
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                id="pe-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploading || images.length >= 8}
                onClick={() => fileInput.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ImagePlus className="size-4" />
                )}
                Upload
              </Button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              JPG, PNG or WebP, at least 200×200 px and up to 5 MB. Images are re-encoded and
              metadata is removed. The first image is the main one.
            </p>
            {images.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No images yet.
              </p>
            ) : (
              <ul className="grid grid-cols-3 gap-3">
                {images.map((src, i) => (
                  <li key={src} className="space-y-1.5">
                    <div className="relative aspect-[3/4] overflow-hidden rounded-md bg-secondary">
                      <img
                        src={src}
                        alt={`${current.name} image ${i + 1}`}
                        className="size-full object-cover"
                      />
                      {i === 0 && (
                        <span className="absolute left-1.5 top-1.5 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                          Main
                        </span>
                      )}
                    </div>
                    <div className="flex justify-between">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label={`Make image ${i + 1} the main image`}
                        disabled={i === 0}
                        onClick={() => void reorder([src, ...images.filter((x) => x !== src)])}
                      >
                        <ArrowLeft className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-destructive"
                        aria-label={`Remove image ${i + 1}`}
                        disabled={images.length === 1}
                        onClick={() => void reorder(images.filter((x) => x !== src))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </>
  );
}
