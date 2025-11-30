"use client";

import { useState } from "react";
import ArgumentWorkspace from "@/components/ArgumentWorkspace";
import { useWriting } from "@/context/WritingContext";
import AuthPanel from "@/components/AuthPanel";

export default function ArgumentPage() {
  const { user, taskInfo, logout } = useWriting();
  const [initialText] = useState(() => {
    // 示例初始文本，用于演示
    return `The rapid advancement of artificial intelligence presents both tremendous opportunities and significant challenges for modern society. AI systems are increasingly being deployed across various sectors, from healthcare diagnostics to financial decision-making.

Proponents argue that AI can dramatically improve efficiency and accuracy in complex tasks. For instance, machine learning algorithms have demonstrated remarkable success in detecting diseases from medical imaging, often outperforming human specialists in controlled studies. This technological capability could help address the global shortage of medical professionals.

However, critics raise valid concerns about the potential risks of AI deployment. One major issue is algorithmic bias, where AI systems may perpetuate or amplify existing societal prejudices due to biased training data. Studies have shown that facial recognition systems exhibit higher error rates for certain demographic groups, raising serious questions about fairness and equity.

Furthermore, the increasing automation of jobs poses significant economic challenges. While new technologies historically create new types of employment, the pace of AI advancement may outstrip society's ability to adapt. This could lead to widespread displacement and economic inequality if not properly managed.

In conclusion, a balanced approach to AI development is essential. We must harness the benefits of artificial intelligence while implementing robust safeguards to mitigate its risks. This requires collaboration between technologists, policymakers, and civil society to ensure that AI serves humanity's best interests.`;
  });

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <AuthPanel />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              Argument Analysis Studio
            </h1>
            <p className="text-sm text-slate-500">
              Analyze and visualize argument structure with synchronized text and mind map
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right text-sm">
              <p className="font-medium text-slate-700">{user.username}</p>
              {taskInfo?.taskProblem && (
                <p className="text-slate-500">{taskInfo.taskProblem}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl p-6">
        <ArgumentWorkspace initialText={initialText} />
      </div>

      {/* Help Panel */}
      <aside className="fixed bottom-6 right-6 z-40">
        <details className="group rounded-xl border border-slate-200 bg-white shadow-lg">
          <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <span className="inline-flex items-center gap-2">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Help
            </span>
          </summary>
          <div className="border-t border-slate-100 p-4 text-sm text-slate-600">
            <h4 className="mb-2 font-medium text-slate-800">Classification Legend</h4>
            <ul className="space-y-1.5">
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-indigo-500"></span>
                <span>Main Argument - Core thesis or claim</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-sky-500"></span>
                <span>Key Point - Important supporting ideas</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-emerald-500"></span>
                <span>Supporting Evidence - Facts and examples</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-amber-500"></span>
                <span>Counter Argument - Opposing views</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-rose-500"></span>
                <span>Counter Evidence - Evidence against</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full bg-slate-400"></span>
                <span>Discussion - General context</span>
              </li>
            </ul>
            <h4 className="mb-2 mt-4 font-medium text-slate-800">Tips</h4>
            <ul className="list-inside list-disc space-y-1 text-slate-500">
              <li>Click on highlighted text to select the corresponding node</li>
              <li>Click on mind map nodes to highlight the related text</li>
              <li>Use the legend panel to filter by classification</li>
              <li>Re-analyze after making significant changes</li>
            </ul>
          </div>
        </details>
      </aside>
    </main>
  );
}
