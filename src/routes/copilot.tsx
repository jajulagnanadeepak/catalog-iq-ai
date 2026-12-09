import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Info, RotateCcw } from "lucide-react";

import { ProductCard } from "@/components/catalog/product-card";
import { Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { postCopilot } from "@/lib/api/services";
import type { CopilotMessage, Product } from "@/lib/api/types";
import { getShoppingSessionId } from "@/lib/api/tracking";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/copilot")({
  head: () => ({
    meta: [
      { title: "Shopping Copilot — CatalogIQ AI" },
      {
        name: "description",
        content: "Tell the copilot what you're shopping for and get picks from the catalogue.",
      },
    ],
  }),
  component: CopilotPage,
});

const STARTERS = [
  "I need a jacket for a rainy city commute",
  "Compare your two best-rated sneakers",
  "Build a capsule wardrobe under $600",
  "Something smart for a summer wedding",
];

type ChatEntry = CopilotMessage & { products?: Product[]; error?: boolean };

const GREETING: ChatEntry = {
  role: "assistant",
  content:
    "Hi — tell me what you're shopping for, the occasion and any budget, and I'll pull matching pieces from the catalogue.",
};

function CopilotPage() {
  const [messages, setMessages] = useState<ChatEntry[]>([GREETING]);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const send = useMutation({
    mutationFn: (next: CopilotMessage[]) =>
      postCopilot({ messages: next, session_id: getShoppingSessionId() }),
    onSuccess: (reply) => {
      setMessages((m) => [
        ...m,
        { ...reply.message, ...(reply.suggestions?.length ? { products: reply.suggestions } : {}) },
      ]);
    },
    onError: () => {
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          error: true,
          content:
            "I couldn't process your request right now. Please ensure the backend is connected and try asking again.",
        },
      ]);
    },
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, send.isPending]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || send.isPending) return;
    const next: ChatEntry[] = [...messages, { role: "user", content: trimmed }];
    setMessages(next);
    setInput("");
    send.mutate(next.map(({ role, content }) => ({ role, content })));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit(input);
    }
  }

  const started = messages.length > 1;

  return (
    <AppShell
      title="Shopping Copilot"
      eyebrow="AI studio"
      description="Describe what you need; the copilot answers with real pieces from the catalogue."
      actions={
        started ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMessages([GREETING]);
              send.reset();
              inputRef.current?.focus();
            }}
          >
            <RotateCcw className="size-4" /> New conversation
          </Button>
        ) : undefined
      }
    >
      <div className="mx-auto max-w-3xl">
        <Notice icon={Info} className="mb-6">
          The copilot uses rule-based intent detection and semantic product search — replies are
          composed from search results, not written by a language model.
        </Notice>

        <div role="log" aria-live="polite" aria-label="Conversation" className="space-y-8 pb-6">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
                  {m.content}
                </p>
              </div>
            ) : (
              <div key={i} className="flex gap-3">
                <span
                  className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-card font-display text-sm"
                  aria-hidden="true"
                >
                  C
                </span>
                <div className="min-w-0 flex-1 space-y-4 pt-1">
                  <p
                    className={cn(
                      "whitespace-pre-line text-[15px] leading-relaxed",
                      m.error && "text-destructive",
                    )}
                  >
                    <span className="sr-only">Copilot: </span>
                    {m.content}
                  </p>
                  {m.products && m.products.length > 0 && (
                    <div className="-mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2">
                      {m.products.map((p) => (
                        <ProductCard
                          key={p.id}
                          product={p}
                          className="w-44 shrink-0 snap-start sm:w-52"
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}

          {send.isPending && (
            <div className="flex gap-3" role="status">
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-card font-display text-sm"
                aria-hidden="true"
              >
                C
              </span>
              <span className="flex items-center gap-1 pt-3" aria-label="Copilot is thinking">
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    className="size-1.5 animate-pulse rounded-full bg-muted-foreground"
                    style={{ animationDelay: `${d}ms` }}
                  />
                ))}
              </span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="sticky bottom-0 -mx-4 bg-gradient-to-t from-background via-background to-background/0 px-4 pb-6 pt-4 sm:mx-0 sm:px-0">
          {!started && (
            <div className="mb-3 flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => submit(s)}
                  className="rounded-full border border-border bg-background px-3.5 py-2 text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex items-end gap-2 rounded-xl border border-input bg-card p-2 shadow-[var(--shadow-elevated)] focus-within:border-foreground/40"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              submit(input);
            }}
          >
            <label htmlFor="copilot-input" className="sr-only">
              Message the copilot
            </label>
            <textarea
              id="copilot-input"
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={2000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Ask the copilot anything about the catalog…"
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] placeholder:text-muted-foreground/80 focus-visible:outline-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={send.isPending || !input.trim()}
              aria-label="Send"
              className="rounded-lg"
            >
              <ArrowUp className="size-4" />
            </Button>
          </form>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Enter to send · Shift + Enter for a new line
          </p>
        </div>
      </div>
    </AppShell>
  );
}
