import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Info, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";

import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api/errors";
import { postVisualSearch } from "@/lib/api/services";
import { cn } from "@/lib/utils";

const SEARCH_FAILED = "An error occurred while comparing your image with catalog items.";
const MAX_BYTES = 8 * 1024 * 1024;

export const Route = createFileRoute("/visual-search")({
  head: () => ({
    meta: [
      { title: "Visual Search — CatalogIQ AI" },
      { name: "description", content: "Upload a photo and find visually similar products." },
    ],
  }),
  component: VisualSearchPage,
});

function VisualSearchPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const search = useMutation({
    mutationFn: postVisualSearch,
    onError: (error) => toast.error(getApiErrorMessage(error, SEARCH_FAILED)),
  });

  // Release the preview's object URL when it is replaced or the page unmounts.
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  function handleFile(file?: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setFileError("Please upload a valid image file (JPG, PNG, WebP).");
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileError("Image file size must be 8MB or smaller.");
      return;
    }
    setFileError(null);
    setSelectedFile(file);
    setPreview(URL.createObjectURL(file));
    search.mutate(file);
  }

  const openPicker = () => inputRef.current?.click();

  return (
    <AppShell
      title="Visual Search"
      eyebrow="AI studio"
      description="Upload a photo of something you like and we'll find the closest pieces in the catalogue."
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[380px_1fr] lg:gap-14">
        <div className="space-y-4 lg:sticky lg:top-32 lg:h-fit">
          <div
            role="button"
            tabIndex={0}
            aria-label={preview ? "Replace the reference image" : "Upload a reference image"}
            aria-describedby="upload-hint"
            onClick={openPicker}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openPicker();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "relative grid cursor-pointer place-items-center overflow-hidden rounded-lg border-2 border-dashed text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              preview
                ? "aspect-[4/5] border-transparent bg-secondary"
                : "aspect-[4/5] border-border bg-card p-8",
              dragging && "border-foreground bg-secondary",
            )}
          >
            {preview ? (
              <>
                <img
                  src={preview}
                  alt="Uploaded reference"
                  className="absolute inset-0 size-full object-cover"
                />
                <span className="absolute bottom-3 left-3 right-3 rounded-md bg-background/90 px-3 py-2 text-xs backdrop-blur">
                  Click or drop to replace
                </span>
              </>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <span className="grid size-14 place-items-center rounded-full bg-secondary">
                  <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
                </span>
                <p className="font-display text-xl">Drop an image here</p>
                <p className="text-sm text-muted-foreground">or click to choose a file</p>
              </div>
            )}
          </div>
          <p id="upload-hint" className="text-xs text-muted-foreground">
            JPG, PNG or WebP, up to 8MB. The image is only used for this search.
          </p>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {fileError && (
            <p role="alert" className="text-sm text-destructive">
              {fileError}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={openPicker}>
              <ImagePlus className="size-4" /> {preview ? "Choose another" : "Choose image"}
            </Button>
            {selectedFile && (
              <Button
                variant="ghost"
                onClick={() => search.mutate(selectedFile)}
                disabled={search.isPending}
              >
                <RefreshCw className="size-4" /> Search again
              </Button>
            )}
          </div>
          <Notice icon={Info} className="text-xs">
            Matches are ranked by CLIP image-embedding similarity computed on the server.
          </Notice>
        </div>

        <div className="min-w-0" aria-live="polite">
          <h2 className="mb-6 font-display text-2xl">Visual matches</h2>
          {search.isPending ? (
            <ProductGridSkeleton count={6} className="xl:grid-cols-3" />
          ) : search.isError ? (
            <ErrorState
              icon={Camera}
              title="Failed to analyze image"
              message={getApiErrorMessage(search.error, SEARCH_FAILED)}
              onRetry={selectedFile ? () => search.mutate(selectedFile) : undefined}
              retryLabel="Try again"
            />
          ) : search.data ? (
            search.data.items.length > 0 ? (
              <>
                {search.data.detected.length > 0 && (
                  <p className="mb-4 text-sm text-muted-foreground">
                    Detected: {search.data.detected.join(", ")}
                  </p>
                )}
                <ProductGrid dense>
                  {search.data.items.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      score={p.similarity}
                      scoreLabel="Similarity"
                      scoreDescription="CLIP image-embedding cosine similarity computed by the backend (higher is more similar; not a percentage)."
                    />
                  ))}
                </ProductGrid>
              </>
            ) : (
              <EmptyState
                icon={Camera}
                title="No visual matches found"
                description="We couldn't find items similar to this image. Try a photo with clearer focus or lighting."
              />
            )
          ) : (
            <EmptyState
              icon={Camera}
              title="No image analysed yet"
              description="Upload a reference photo to find visually similar items in the catalogue."
            />
          )}
        </div>
      </div>
    </AppShell>
  );
}
