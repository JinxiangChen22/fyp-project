"use client";

import { Suggestion } from "@/lib/types";
import { useState } from "react";

const LABELS: Record<Suggestion["type"], string> = {
  topicSentence: "Topic sentence",
  supportingArgument: "Supporting argument",
  counterArgument: "Counterargument",
  elaboration: "Elaboration",
  keyword: "Keyword",
  prompt: "Discussion prompt",
  weakness: "Weakness",
  rewrite: "Rewrite",
  completion: "Completion"
};

interface SuggestionListProps {
  suggestions: Suggestion[];
  onInsert: (suggestion: Suggestion) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onPostInsert?: (suggestion: Suggestion) => void;
}

export default function SuggestionList({
  suggestions,
  onInsert,
  onRemove,
  onClear,
  onPostInsert
}: SuggestionListProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (suggestion: Suggestion) => {
    try {
      await navigator.clipboard.writeText(suggestion.text);
      setCopiedId(suggestion.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (error) {
      console.error("Unable to copy suggestion", error);
    }
  };

  if (suggestions.length === 0) {
    return (
      <section className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center text-sm text-slate-500">
        <p>No suggestions yet.</p>
        <p>Run an assistant action to populate this space.</p>
      </section>
    );
  }

  return (
    <section className="flex h-full flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Suggestions ({suggestions.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Click &quot;Insert&quot; to append the text to your draft or copy it first.
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
        >
          Clear all
        </button>
      </header>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto pr-1">
        {suggestions.map((suggestion) => (
          <article
            key={suggestion.id}
            className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 font-medium text-indigo-600">
                {LABELS[suggestion.type]}
              </span>
              <span className="text-slate-400">
                {new Date(suggestion.createdAt).toLocaleTimeString()}
              </span>
            </div>
            {suggestion.sourcePrompt && (
              <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Prompt: {suggestion.sourcePrompt}
              </p>
            )}
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900">
              {suggestion.text}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onInsert(suggestion);
                  onPostInsert?.(suggestion);
                }}
                className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                Insert
              </button>
              <button
                type="button"
                onClick={() => handleCopy(suggestion)}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
              >
                {copiedId === suggestion.id ? "Copied!" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => onRemove(suggestion.id)}
                className="ml-auto inline-flex items-center justify-center rounded-lg border border-transparent px-3 py-1.5 text-xs font-medium text-rose-500 transition hover:bg-rose-50"
              >
                Dismiss
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
