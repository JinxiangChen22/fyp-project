"use client";

import { FormEvent, MouseEvent, useState } from "react";

type RewriteMode = "alternative" | "refine" | "fix";

interface AssistantToolsProps {
  draftContent: string;
  busyAction: string | null;
  onTopicSentence: (argument: string) => Promise<void>;
  onSupportingArgument: (payload: {
    evidence: string;
    context: string;
  }) => Promise<void>;
  onCounterArgument: (payload: {
    counter: string;
    context: string;
  }) => Promise<void>;
  onElaboration: (payload: {
    point: string;
    context: string;
  }) => Promise<void>;
  onKeywords: (argument: string) => Promise<void>;
  onWeaknesses: () => Promise<void>;
  onCompletion: (prompt: string) => Promise<void>;
  onRewrite: (payload: {
    mode: RewriteMode;
    text: string;
    instruction?: string;
    weaknesses?: string[];
  }) => Promise<void>;
}

export default function AssistantTools({
  draftContent,
  busyAction,
  onTopicSentence,
  onSupportingArgument,
  onCounterArgument,
  onElaboration,
  onKeywords,
  onWeaknesses,
  onCompletion,
  onRewrite
}: AssistantToolsProps) {
  const [argument, setArgument] = useState("");
  const [supportPerspective, setSupportPerspective] = useState("");
  const [counterPerspective, setCounterPerspective] = useState("");
  const [discussionPoint, setDiscussionPoint] = useState("");
  const [completionPrompt, setCompletionPrompt] = useState("");
  const [rewriteMode, setRewriteMode] = useState<RewriteMode>("alternative");
  const [rewriteText, setRewriteText] = useState("");
  const [rewriteInstruction, setRewriteInstruction] = useState("");
  const [rewriteWeaknesses, setRewriteWeaknesses] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleAsync =
    <T,>(fn: (value: T) => Promise<void>, key: string) =>
    async (value: T) => {
      setError(null);
      try {
        await fn(value);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Assistant request failed.";
        setError(message);
      }
    };

  const handleTopicSentence = (event: FormEvent) => {
    event.preventDefault();
    if (!argument.trim()) {
      setError("Provide an argument so VISAR can craft a topic sentence.");
      return;
    }
    handleAsync(onTopicSentence, "topic")(argument.trim());
  };

  const handleSupportingArgument = (event: FormEvent) => {
    event.preventDefault();
    if (!argument.trim() || !supportPerspective.trim()) {
      setError(
        "Enter both the argument and the kind of evidence you want to generate."
      );
      return;
    }
    handleAsync(onSupportingArgument, "support")({
      evidence: supportPerspective.trim(),
      context: argument.trim()
    });
  };

  const handleCounterArgument = (event: FormEvent) => {
    event.preventDefault();
    if (!argument.trim() || !counterPerspective.trim()) {
      setError(
        "Enter both the argument you want to challenge and the counterargument perspective."
      );
      return;
    }
    handleAsync(onCounterArgument, "counter")({
      counter: counterPerspective.trim(),
      context: argument.trim()
    });
  };

  const handleElaboration = (event: FormEvent) => {
    event.preventDefault();
    if (!argument.trim() || !discussionPoint.trim()) {
      setError(
        "Enter the argument and the discussion point you want VISAR to elaborate."
      );
      return;
    }
    handleAsync(onElaboration, "elaboration")({
      point: discussionPoint.trim(),
      context: argument.trim()
    });
  };

  const handleKeywords = (event: FormEvent | MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!argument.trim()) {
      setError("Provide an argument so VISAR can derive keywords.");
      return;
    }
    handleAsync(onKeywords, "keywords")(argument.trim());
  };

  const handleWeaknesses = async (
    event: FormEvent | MouseEvent<HTMLButtonElement>
  ) => {
    event.preventDefault();
    if (!draftContent.trim()) {
      setError("Write a draft first so VISAR can analyse weaknesses.");
      return;
    }
    setError(null);
    try {
      await onWeaknesses();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Assistant request failed.";
      setError(message);
    }
  };

  const handleCompletion = (event: FormEvent) => {
    event.preventDefault();
    if (!completionPrompt.trim()) {
      setError("Provide a prompt to continue.");
      return;
    }
    handleAsync(onCompletion, "completion")(completionPrompt.trim());
  };

  const handleRewrite = (event: FormEvent) => {
    event.preventDefault();
    if (!rewriteText.trim()) {
      setError("Paste the text you want VISAR to improve.");
      return;
    }
    const weaknesses =
      rewriteMode === "fix"
        ? rewriteWeaknesses
            .split(/[\n,]+/)
            .map((item) => item.trim())
            .filter(Boolean)
        : undefined;
    handleAsync(onRewrite, "rewrite")({
      mode: rewriteMode,
      text: rewriteText.trim(),
      instruction:
        rewriteMode === "refine" ? rewriteInstruction.trim() || undefined : undefined,
      weaknesses: weaknesses && weaknesses.length > 0 ? weaknesses : undefined
    });
  };

  return (
    <section className="flex flex-col gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header>
        <h2 className="text-lg font-semibold text-slate-900">Assistant tools</h2>
        <p className="mt-1 text-xs text-slate-500">
          Configure a focus for the assistant, then trigger a generation.
          Results appear in the suggestion tray.
        </p>
      </header>

      <form className="flex flex-col gap-4" onSubmit={handleTopicSentence}>
        <div>
          <label className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Central argument
          </label>
          <textarea
            value={argument}
            onChange={(event) => setArgument(event.target.value)}
            placeholder="Houston is a great city to live in because..."
            className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            rows={3}
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={busyAction === "topic"}
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
          >
            {busyAction === "topic" ? "Generating..." : "Topic sentence"}
          </button>
          <button
            type="button"
            onClick={handleKeywords}
            disabled={busyAction === "keywords"}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyAction === "keywords" ? "Thinking..." : "Discover keywords"}
          </button>
        </div>
      </form>

      <form className="flex flex-col gap-4" onSubmit={handleSupportingArgument}>
        <fieldset className="flex flex-col gap-4 sm:flex-row">
          <label className="flex-1 text-sm text-slate-700">
            Supporting evidence type
            <input
              value={supportPerspective}
              onChange={(event) => setSupportPerspective(event.target.value)}
              placeholder="Statistical trend, expert opinion, case study..."
              className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          <button
            type="submit"
            disabled={busyAction === "support"}
            className="self-end rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
          >
            {busyAction === "support" ? "Generating..." : "Support argument"}
          </button>
        </fieldset>
      </form>

      <form className="flex flex-col gap-4" onSubmit={handleCounterArgument}>
        <fieldset className="flex flex-col gap-4 sm:flex-row">
          <label className="flex-1 text-sm text-slate-700">
            Counterargument perspective
            <input
              value={counterPerspective}
              onChange={(event) => setCounterPerspective(event.target.value)}
              placeholder="Transportation, economic cost, social impact..."
              className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          <button
            type="submit"
            disabled={busyAction === "counter"}
            className="self-end rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:border-rose-100 disabled:text-rose-300"
          >
            {busyAction === "counter" ? "Generating..." : "Counterargument"}
          </button>
        </fieldset>
      </form>

      <form className="flex flex-col gap-4" onSubmit={handleElaboration}>
        <fieldset className="flex flex-col gap-4 sm:flex-row">
          <label className="flex-1 text-sm text-slate-700">
            Discussion point to elaborate
            <input
              value={discussionPoint}
              onChange={(event) => setDiscussionPoint(event.target.value)}
              placeholder="Focus on environmental initiatives, cultural heritage..."
              className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          <button
            type="submit"
            disabled={busyAction === "elaboration"}
            className="self-end rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
          >
            {busyAction === "elaboration" ? "Expanding..." : "Elaborate"}
          </button>
        </fieldset>
      </form>

      <form className="flex flex-col gap-3" onSubmit={handleWeaknesses}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">
            Logical check
          </h3>
          <button
            type="submit"
            disabled={busyAction === "weaknesses"}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyAction === "weaknesses" ? "Analyzing..." : "Find weaknesses"}
          </button>
        </div>
        <p className="text-xs text-slate-500">
          VISAR inspects your current draft to highlight logical gaps or missing
          evidence.
        </p>
      </form>

      <form className="flex flex-col gap-3" onSubmit={handleCompletion}>
        <label className="text-sm text-slate-700">
          Continue writing
          <textarea
            value={completionPrompt}
            onChange={(event) => setCompletionPrompt(event.target.value)}
            placeholder="Summarize how Houstons transport investments benefit commuters."
            className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            rows={3}
          />
        </label>
        <button
          type="submit"
          disabled={busyAction === "completion"}
          className="self-start rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
        >
          {busyAction === "completion" ? "Completing..." : "Generate continuation"}
        </button>
      </form>

      <form className="flex flex-col gap-3" onSubmit={handleRewrite}>
        <div className="flex flex-col gap-2">
          <label className="text-sm font-semibold text-slate-800">
            Rewrite lab
          </label>
          <textarea
            value={rewriteText}
            onChange={(event) => setRewriteText(event.target.value)}
            placeholder="Paste the sentence or paragraph you want to improve."
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            rows={3}
          />
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="rewrite-mode"
                value="alternative"
                checked={rewriteMode === "alternative"}
                onChange={() => setRewriteMode("alternative")}
              />
              Alternative phrasings
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="rewrite-mode"
                value="refine"
                checked={rewriteMode === "refine"}
                onChange={() => setRewriteMode("refine")}
              />
              Refine with instruction
            </label>
            <label className="flex items-center gap-1">
              <input
                type="radio"
                name="rewrite-mode"
                value="fix"
                checked={rewriteMode === "fix"}
                onChange={() => setRewriteMode("fix")}
              />
              Fix weaknesses
            </label>
          </div>
          {rewriteMode === "refine" && (
            <input
              value={rewriteInstruction}
              onChange={(event) => setRewriteInstruction(event.target.value)}
              placeholder="Make the tone more confident, emphasize evidence."
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          )}
          {rewriteMode === "fix" && (
            <textarea
              value={rewriteWeaknesses}
              onChange={(event) => setRewriteWeaknesses(event.target.value)}
              placeholder="Separate weaknesses by comma or newline."
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              rows={2}
            />
          )}
        </div>
        <button
          type="submit"
          disabled={busyAction === "rewrite"}
          className="self-start rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
        >
          {busyAction === "rewrite" ? "Rewriting..." : "Generate rewrites"}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-600">
          {error}
        </div>
      )}
    </section>
  );
}
