import { useState, type MouseEvent } from "react";
import { Ruler, ZoomIn } from "lucide-react";

import { ProductImage } from "@/components/catalog/product-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Product } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Image gallery with thumbnails, hover zoom (pointer) and a full-size dialog. */
export function ProductGallery({ product }: { product: Product }) {
  const images = product.images?.length ? product.images : product.image ? [product.image] : [];
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const current = images[index] ?? product.image;

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setZoom({
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    });
  };

  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row lg:sticky lg:top-36 lg:h-fit">
      {images.length > 1 && (
        <ul className="flex gap-2 sm:flex-col" aria-label="Product images">
          {images.map((src, i) => (
            <li key={src}>
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show image ${i + 1} of ${images.length}`}
                aria-current={i === index}
                className={cn(
                  "size-16 overflow-hidden rounded-lg border-2 bg-white transition sm:size-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  i === index ? "border-primary" : "border-transparent hover:border-border",
                )}
              >
                <img src={src} alt="" className="size-full object-contain" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog>
        <div
          className="group relative flex-1 overflow-hidden rounded-xl border border-border bg-white"
          onMouseMove={onMove}
          onMouseLeave={() => setZoom(null)}
        >
          <div className="aspect-[4/5] w-full">
            {current ? (
              <img
                src={current}
                alt={product.name}
                className="size-full object-contain transition-transform duration-200 ease-out motion-reduce:transition-none"
                style={
                  zoom
                    ? { transform: "scale(1.9)", transformOrigin: `${zoom.x}% ${zoom.y}%` }
                    : undefined
                }
              />
            ) : (
              <ProductImage product={product} />
            )}
          </div>
          {current && (
            <DialogTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                className="absolute bottom-3 right-3 rounded-full shadow-card"
                aria-label="Open full-size image"
              >
                <ZoomIn className="size-4" />
              </Button>
            </DialogTrigger>
          )}
        </div>
        <DialogContent className="max-w-3xl bg-white p-2">
          <DialogTitle className="sr-only">{product.name}</DialogTitle>
          {current && (
            <img src={current} alt={product.name} className="max-h-[85vh] w-full object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Accessible single-choice picker for a size or a colour. */
export function OptionPicker({
  label,
  options,
  value,
  onChange,
  error,
  square = false,
}: {
  label: string;
  options: string[];
  value: string | undefined;
  onChange: (v: string) => void;
  error?: string | null | undefined;
  square?: boolean;
}) {
  const id = `picker-${label.toLowerCase()}`;
  return (
    <div>
      <p id={id} className="text-sm font-semibold">
        {label}
        {value && <span className="ml-2 font-normal text-muted-foreground">{value}</span>}
      </p>
      <div role="radiogroup" aria-labelledby={id} className="mt-2.5 flex flex-wrap gap-2">
        {options.map((o) => {
          const selected = o === value;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(o)}
              className={cn(
                "rounded-lg border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                square ? "grid h-10 min-w-12 place-items-center px-3" : "px-3.5 py-2",
                selected
                  ? "border-primary bg-accent font-semibold text-primary"
                  : "border-border bg-card hover:border-primary/50",
                error && !value && "border-destructive/60",
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
      {error && !value && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const CLOTHING_CHART = [
  ["XS", "86–91", "71–76", "86–91"],
  ["S", "91–96", "76–81", "91–96"],
  ["M", "96–101", "81–86", "96–101"],
  ["L", "101–106", "86–91", "101–106"],
  ["XL", "106–111", "91–96", "106–111"],
  ["XXL", "111–116", "96–101", "111–116"],
];
const SHOE_CHART = [
  ["36", "3.5", "5.5", "22.5"],
  ["38", "5", "7", "24"],
  ["40", "6.5", "8.5", "25.5"],
  ["42", "8", "9", "26.5"],
  ["44", "9.5", "10.5", "28"],
];

/** General sizing guide (not specific to one garment's measurements). */
export function SizeChartDialog({ category }: { category: string }) {
  const shoes = category === "Footwear";
  const head = shoes
    ? ["EU", "UK", "US", "Foot length (cm)"]
    : ["Size", "Chest / bust (cm)", "Waist (cm)", "Hip (cm)"];
  const rows = shoes ? SHOE_CHART : CLOTHING_CHART;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline"
        >
          <Ruler className="size-3.5" aria-hidden="true" /> Size guide
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{shoes ? "Footwear size guide" : "Clothing size guide"}</DialogTitle>
          <DialogDescription>
            General body measurements for this demo store. Individual products may fit differently;
            check the fit noted in the product details.
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                {head.map((h) => (
                  <th key={h} scope="col" className="py-2 pr-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r[0]} className="border-b border-border/60">
                  {r.map((c, i) => (
                    <td key={i} className={cn("py-2 pr-3", i === 0 && "font-semibold")}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
