"use client";

import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  PriorityItem,
  PriorityLevel,
  countByLevel,
  getPriorityLevelBg,
  getPriorityLevelColor,
  getPrioritySourceIcon,
  getPrioritySourceLabel,
} from '@/lib/revisionPriority';
import { clearGuidanceCacheFor, generateGuidance } from '@/lib/revisionGuidance';

interface RevisionPriorityPanelProps {
  items: PriorityItem[];
  onJumpToItem: (item: PriorityItem) => void;
}

const DEBOUNCE_MS = 2000;

export default function RevisionPriorityPanel({
  items,
  onJumpToItem,
}: RevisionPriorityPanelProps) {
  const [strategy, setStrategy] = useState<string>('');
  const [strategyFromCache, setStrategyFromCache] = useState(false);
  const [strategyFallback, setStrategyFallback] = useState(false);
  const [loading, setLoading] = useState(false);
  const [manualBumpKey, setManualBumpKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const counts = useMemo(() => countByLevel(items), [items]);
  const totalCount = items.length;

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      generateGuidance(items, { signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return;
          setStrategy(result.strategy);
          setStrategyFromCache(result.fromCache);
          setStrategyFallback(result.fallback);
        })
        .catch((err) => { if (err?.name !== 'AbortError') console.error(err); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, DEBOUNCE_MS);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [items, manualBumpKey]);

  const handleRegenerate = () => {
    clearGuidanceCacheFor(items);
    setManualBumpKey(k => k + 1);
  };

  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden bg-white">
      {/* AI Strategy card */}
      <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="text-lg">💡</span>
            <h3 className="text-sm font-semibold text-slate-900">AI Revision Strategy</h3>
            {strategyFromCache && <span className="text-[10px] text-slate-400 uppercase tracking-wide">cached</span>}
            {strategyFallback && !loading && <span className="text-[10px] text-amber-600 uppercase tracking-wide">offline</span>}
          </div>
          <button
            onClick={handleRegenerate}
            disabled={loading}
            className="text-xs text-indigo-600 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Regenerate
          </button>
        </div>
        {loading
          ? <p className="text-xs text-slate-500 italic">Generating strategy…</p>
          : strategy
            ? <p className="text-sm leading-relaxed text-slate-700">{strategy}</p>
            : <p className="text-xs text-slate-500 italic">Edit your draft to see a personalised revision strategy here.</p>
        }
      </div>

      {/* Counter row */}
      <div className="shrink-0 px-4 py-2 border-b border-slate-200 bg-slate-50">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700">
            {totalCount} {totalCount === 1 ? 'issue' : 'issues'} to address
          </span>
          <div className="flex items-center gap-2">
            {(['critical', 'high', 'medium', 'low'] as PriorityLevel[]).map(level =>
              counts[level] > 0 ? (
                <span key={level} className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase"
                  style={{ backgroundColor: getPriorityLevelBg(level), color: getPriorityLevelColor(level) }}>
                  {counts[level]} {level}
                </span>
              ) : null
            )}
          </div>
        </div>
      </div>

      {/* Issue list */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {totalCount === 0 ? (
          <div className="flex flex-col items-center justify-center text-center text-slate-400 py-12">
            <span className="text-4xl mb-2">✨</span>
            <p className="text-sm font-medium">No revision issues detected</p>
            <p className="text-xs mt-1">Your draft is in good shape.</p>
          </div>
        ) : (
          items.map((item, idx) => (
            <PriorityCard key={item.id} item={item} rank={idx + 1} onJump={() => onJumpToItem(item)} />
          ))
        )}
      </div>
    </div>
  );
}

interface PriorityCardProps {
  item: PriorityItem;
  rank: number;
  onJump: () => void;
}

function PriorityCard({ item, rank, onJump }: PriorityCardProps) {
  const levelColor = getPriorityLevelColor(item.level);
  const levelBg = getPriorityLevelBg(item.level);
  const icon = getPrioritySourceIcon(item.source);
  const sourceLabel = getPrioritySourceLabel(item.source);

  return (
    <div className="rounded-lg border bg-white overflow-hidden hover:shadow-md transition-shadow" style={{ borderColor: '#e5e7eb' }}>
      <div className="h-1" style={{ backgroundColor: levelColor }} />
      <div className="p-3">
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-slate-400">#{rank}</span>
            <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded"
              style={{ backgroundColor: levelBg, color: levelColor }}>
              {item.level}
            </span>
            <span className="text-[10px] uppercase font-medium text-slate-500 flex items-center gap-1">
              <span>{icon}</span><span>{sourceLabel}</span>
            </span>
          </div>
          <div className="text-[10px] text-slate-400 shrink-0">{Math.round(item.urgency * 100)}%</div>
        </div>
        <h4 className="text-sm font-medium text-slate-900 mb-1 capitalize">{item.title}</h4>
        <p className="text-xs text-slate-600 mb-1.5 line-clamp-2">{item.description}</p>
        <div className="bg-slate-50 rounded px-2 py-1 mb-2">
          <p className="text-xs text-slate-700 italic line-clamp-2">"{item.preview}"</p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-indigo-600 flex-1 min-w-0">
            <span className="font-medium">→</span> {item.action}
          </p>
          <button
            onClick={onJump}
            className="shrink-0 px-2 py-1 bg-indigo-500 text-white text-xs rounded hover:bg-indigo-600 flex items-center gap-1"
          >
            Jump
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
