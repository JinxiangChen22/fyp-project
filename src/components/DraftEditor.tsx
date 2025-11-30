"use client";

import { useMemo, useState } from "react";
import HighlightEditor from "@/components/HighlightEditor";
import { TextSegment, CLASSIFICATION_CONFIG } from "@/lib/argumentTypes";

interface DraftEditorProps {
  title: string;
  onTitleChange: (title: string) => void;
  content: string;
  onContentChange: (content: string) => void;
  segments: TextSegment[];
  selectedSegmentId: string | null;
  hoveredSegmentId: string | null;
  onSegmentClick: (segmentId: string) => void;
  onSegmentHover: (segmentId: string | null) => void;
  onAnalyzeSegments: () => void;
  analyzing: boolean;
  onSave: () => void;
  onLoadLatest: () => void;
  saving: boolean;
  loading: boolean;
  updatedAt?: string;
}

export default function DraftEditor({
  title,
  onTitleChange,
  content,
  onContentChange,
  segments,
  selectedSegmentId,
  hoveredSegmentId,
  onSegmentClick,
  onSegmentHover,
  onAnalyzeSegments,
  analyzing,
  onSave,
  onLoadLatest,
  saving,
  loading,
  updatedAt
}: DraftEditorProps) {
  const wordCount = useMemo(() => {
    if (!content.trim()) return 0;
    return content.trim().split(/\s+/).length;
  }, [content]);

  // Derive analysis status from props
  const analysisStatus = analyzing ? 'analyzing' : segments.length > 0 ? 'complete' : 'idle';

  // Get classification legend items
  const legendItems = Object.entries(CLASSIFICATION_CONFIG).map(([key, config]) => ({
    key,
    label: config.label,
    color: config.color
  }));

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Header with title and word count */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col flex-1">
          <label className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Draft title
          </label>
          <input
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-base font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            placeholder="Define the central claim for this draft"
          />
        </div>
        <div className="text-right text-sm text-slate-500">
          <p>
            {wordCount} word{wordCount === 1 ? "" : "s"}
          </p>
          {updatedAt && (
            <p className="mt-0.5 text-xs">
              Updated: {new Date(updatedAt).toLocaleString()}
            </p>
          )}
        </div>
      </header>

      {/* Main highlight editor */}
      <div className="min-h-[500px] border border-slate-200 rounded-lg overflow-hidden">
        <HighlightEditor
          text={content}
          segments={segments}
          selectedSegmentId={selectedSegmentId}
          hoveredSegmentId={hoveredSegmentId}
          onSegmentClick={onSegmentClick}
          onSegmentHover={onSegmentHover}
          onTextChange={onContentChange}
          readOnly={false}
          showLegend={true}
          analysisStatus={analysisStatus}
        />
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onAnalyzeSegments}
          disabled={analyzing || !content.trim()}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
        >
          {analyzing ? (
            <span className="inline-flex items-center gap-2">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Analyzing...
            </span>
          ) : (
            "Analyze Text"
          )}
        </button>
        
      </div>

      {/* Footer with save actions */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div className="text-xs text-slate-500">
          VISAR keeps the latest draft on the server. Save frequently to sync your work.
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onLoadLatest}
            disabled={loading}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Loading..." : "Load Latest"}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-indigo-300"
          >
            {saving ? "Saving..." : "Save Draft"}
          </button>
        </div>
      </footer>
    </section>
  );
}
