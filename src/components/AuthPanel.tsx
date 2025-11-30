"use client";

import { FormEvent, useState } from "react";
import { useWriting } from "@/context/WritingContext";

const CONDITIONS = [
  { value: "1", label: "Condition 1" },
  { value: "2", label: "Condition 2" },
  { value: "3", label: "Condition 3" },
  { value: "4", label: "Condition 4" },
  { value: "5", label: "Condition 5" }
];

export default function AuthPanel() {
  const { authenticate, authenticating } = useWriting();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [condition, setCondition] = useState("1");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await authenticate({ username, password, condition, mode });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to complete request.";
      setError(message);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="text-center">
        <h1 className="text-2xl font-semibold text-slate-900">
          VISAR Writing Studio
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {mode === "login"
            ? "Sign in with your VISAR account to continue your writing session."
            : "Create a VISAR account to start using the intelligent writing assistant."}
        </p>
      </div>

      <div className="flex justify-center gap-3">
        <button
          type="button"
          onClick={() => setMode("login")}
          className={`rounded-full px-4 py-1 text-sm font-medium ${
            mode === "login"
              ? "bg-indigo-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`rounded-full px-4 py-1 text-sm font-medium ${
            mode === "signup"
              ? "bg-indigo-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          Create account
        </button>
      </div>

      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <label className="flex flex-col gap-2 text-sm text-slate-700">
          Username
          <input
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            required
            autoComplete="username"
          />
        </label>

        <label className="flex flex-col gap-2 text-sm text-slate-700">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            required
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </label>

        <label className="flex flex-col gap-2 text-sm text-slate-700">
          Study condition
          <select
            value={condition}
            onChange={(event) => setCondition(event.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          >
            {CONDITIONS.map((cond) => (
              <option key={cond.value} value={cond.value}>
                {cond.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          disabled={authenticating}
          className="mt-2 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
        >
          {authenticating
            ? mode === "login"
              ? "Signing in..."
              : "Creating account..."
            : mode === "login"
            ? "Sign in"
            : "Sign up"}
        </button>

        {error && (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-600">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
