"use client";

import React from 'react';
import {
  CoherenceAnalysis,
  CoherenceSuggestion,
  getSuggestionPriorityColor,
  getSuggestionIcon,
  getCoherenceLevelLabel,
  getRecommendedTransition
} from '@/lib/coherenceSuggestions';
import { getCoherenceColor } from '@/lib/argumentTypes';
import { ClassificationType } from '@/lib/argumentAnalyzer';

interface EdgeSuggestionPanelProps {
  analysis: CoherenceAnalysis | null;
  sourceText: string;
  targetText: string;
  sourceType?: ClassificationType;
  targetType?: ClassificationType;
  sourceNodeId?: string;
  onClose: () => void;
  onApplySuggestion?: (suggestion: CoherenceSuggestion) => void;
  onInsertTransition?: (nodeId: string, newText: string) => void;
}

export default function EdgeSuggestionPanel({
  analysis,
  sourceText,
  targetText,
  sourceType = 'discussion',
  targetType = 'discussion',
  sourceNodeId,
  onClose,
  onApplySuggestion,
  onInsertTransition
}: EdgeSuggestionPanelProps) {
  if (!analysis) return null;

  const coherenceColor = getCoherenceColor(analysis.score);
  const levelLabel = getCoherenceLevelLabel(analysis.level);

  // Get recommended transition for Quick Fix - always show if coherence is low/medium
  const recommendedTransition = getRecommendedTransition(sourceType, targetType);
  const showQuickFix = analysis.level !== 'high' && onInsertTransition && sourceNodeId;

  const handleQuickFix = () => {
    if (!onInsertTransition || !sourceNodeId) return;

    const trimmed = sourceText.trim();
    if (!trimmed) return;

    // Apply transition: lowercase first char of original text
    const firstChar = trimmed[0];
    const restOfText = trimmed.slice(1);
    const newText = `${recommendedTransition.word}, ${firstChar.toLowerCase()}${restOfText}`;

    onInsertTransition(sourceNodeId, newText);
  };

  return (
    <div className="fixed right-4 top-20 w-96 bg-white rounded-lg shadow-xl border border-gray-200 z-50 max-h-[80vh] overflow-hidden flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
        <div className="flex items-center gap-3">
          <div
            className="w-4 h-4 rounded-full"
            style={{ backgroundColor: coherenceColor }}
          />
          <div>
            <h3 className="font-semibold text-gray-900">Connection Analysis</h3>
            <p className="text-sm text-gray-500">{levelLabel}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Coherence Score */}
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">Coherence Score</span>
          <span className="text-lg font-bold" style={{ color: coherenceColor }}>
            {Math.round(analysis.score * 100)}%
          </span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div
            className="h-2 rounded-full transition-all duration-300"
            style={{
              width: `${analysis.score * 100}%`,
              backgroundColor: coherenceColor
            }}
          />
        </div>

        {/* Quick Fix Button */}
        {showQuickFix && (
          <button
            onClick={handleQuickFix}
            className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white text-sm font-medium rounded-lg transition-colors"
          >
            <span>🔗</span>
            <span>Insert &ldquo;{recommendedTransition.word}&rdquo;</span>
          </button>
        )}
      </div>

      {/* Diagnosis Summary */}
      <div className="p-4 border-b border-gray-100 bg-gray-50">
        <h4 className="text-sm font-medium text-gray-700 mb-2">Diagnosis</h4>
        <div className="space-y-1 text-xs text-gray-600">
          <div className="flex items-center gap-2">
            <span className={analysis.diagnosis.hasTransitionWord ? 'text-green-500' : 'text-red-500'}>
              {analysis.diagnosis.hasTransitionWord ? '✓' : '✗'}
            </span>
            <span>Transition words {analysis.diagnosis.hasTransitionWord ? 'present' : 'missing'}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={analysis.diagnosis.lexicalOverlap > 0.15 ? 'text-green-500' : 'text-amber-500'}>
              {analysis.diagnosis.lexicalOverlap > 0.15 ? '✓' : '△'}
            </span>
            <span>Vocabulary overlap: {Math.round(analysis.diagnosis.lexicalOverlap * 100)}%</span>
          </div>
          {analysis.diagnosis.sharedKeywords.length > 0 && (
            <div className="mt-2">
              <span className="text-gray-500">Shared terms: </span>
              <span className="text-gray-700">
                {analysis.diagnosis.sharedKeywords.slice(0, 4).join(', ')}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Suggestions */}
      <div className="flex-1 overflow-y-auto p-4">
        <h4 className="text-sm font-medium text-gray-700 mb-3">
          Improvement Suggestions
          <span className="ml-2 text-xs text-gray-400">
            (Based on RST & Cohesion Theory)
          </span>
        </h4>

        {analysis.suggestions.length === 0 ? (
          <div className="text-center py-6 text-gray-500">
            <span className="text-2xl">✨</span>
            <p className="mt-2 text-sm">This connection looks good!</p>
          </div>
        ) : (
          <div className="space-y-3">
            {analysis.suggestions.map((suggestion, index) => (
              <SuggestionCard
                key={index}
                suggestion={suggestion}
                onApply={onApplySuggestion ? () => onApplySuggestion(suggestion) : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {/* Context Preview */}
      <div className="p-4 border-t border-gray-200 bg-gray-50">
        <details className="text-xs">
          <summary className="text-gray-500 cursor-pointer hover:text-gray-700">
            View connected segments
          </summary>
          <div className="mt-2 space-y-2">
            <div className="p-2 bg-white rounded border border-gray-200">
              <span className="text-gray-400 text-[10px] uppercase">Child:</span>
              <p className="text-gray-700 line-clamp-2">{sourceText}</p>
            </div>
            <div className="text-center text-gray-400">↓</div>
            <div className="p-2 bg-white rounded border border-gray-200">
              <span className="text-gray-400 text-[10px] uppercase">Parent:</span>
              <p className="text-gray-700 line-clamp-2">{targetText}</p>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

interface SuggestionCardProps {
  suggestion: CoherenceSuggestion;
  onApply?: () => void;
}

function SuggestionCard({ suggestion, onApply }: SuggestionCardProps) {
  const priorityColor = getSuggestionPriorityColor(suggestion.priority);
  const icon = getSuggestionIcon(suggestion.type);

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow">
      {/* Priority indicator */}
      <div
        className="h-1"
        style={{ backgroundColor: priorityColor }}
      />

      <div className="p-3">
        {/* Title */}
        <div className="flex items-start gap-2 mb-2">
          <span className="text-lg">{icon}</span>
          <div className="flex-1">
            <h5 className="font-medium text-gray-900 text-sm">{suggestion.title}</h5>
            <span
              className="text-[10px] uppercase font-medium px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: `${priorityColor}20`,
                color: priorityColor
              }}
            >
              {suggestion.priority} priority
            </span>
          </div>
        </div>

        {/* Description */}
        <p className="text-xs text-gray-600 mb-2">{suggestion.description}</p>

        {/* Example */}
        {suggestion.example && (
          <div className="bg-blue-50 rounded p-2 mb-2">
            <p className="text-xs text-blue-700 font-medium">{suggestion.example}</p>
          </div>
        )}

        {/* Literature Reference */}
        {suggestion.literatureRef && (
          <p className="text-[10px] text-gray-400 italic">
            📚 {suggestion.literatureRef}
          </p>
        )}
      </div>
    </div>
  );
}
