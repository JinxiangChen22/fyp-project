"use client";

import React, { useState, useEffect, useRef } from 'react';
import {
  StrengthAnalysis,
  StrengthSuggestion,
  ChildScoreInfo,
  getStrengthColor,
  getStrengthLevelLabel,
  getStrengthSuggestionIcon,
  getStrengthPriorityColor
} from '@/lib/argumentStrength';
import { ClassificationType } from '@/lib/argumentAnalyzer';

interface NodeStrengthPanelProps {
  analysis: StrengthAnalysis | null;
  nodeId: string;
  nodeText: string;
  nodeType: ClassificationType;
  onClose: () => void;
  onUpdateText: (nodeId: string, newText: string) => void;
}

export default function NodeStrengthPanel({
  analysis,
  nodeId,
  nodeText,
  nodeType,
  onClose,
  onUpdateText
}: NodeStrengthPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState(nodeText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setEditedText(nodeText);
  }, [nodeText]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [isEditing]);

  if (!analysis) return null;

  const strengthColor = getStrengthColor(analysis.score);
  const levelLabel = getStrengthLevelLabel(analysis.level);
  const isEvidenceMode = analysis.mode === 'evidence';

  const handleSave = () => {
    if (editedText.trim() !== nodeText.trim()) {
      onUpdateText(nodeId, editedText.trim());
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setEditedText(nodeText);
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      handleSave();
    } else if (e.key === 'Escape') {
      handleCancel();
    }
  };

  return (
    <div className="fixed right-4 top-20 w-96 bg-white rounded-lg shadow-xl border border-gray-200 z-50 max-h-[80vh] overflow-hidden flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
        <div className="flex items-center gap-3">
          <div
            className="w-4 h-4 rounded-full"
            style={{ backgroundColor: strengthColor }}
          />
          <div>
            <h3 className="font-semibold text-gray-900">Argument Strength</h3>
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

      {/* Strength Score */}
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">Overall Strength</span>
          <span className="text-lg font-bold" style={{ color: strengthColor }}>
            {Math.round(analysis.score * 100)}%
          </span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div
            className="h-2 rounded-full transition-all duration-300"
            style={{
              width: `${analysis.score * 100}%`,
              backgroundColor: strengthColor
            }}
          />
        </div>
      </div>

      {/* Content varies based on mode */}
      {isEvidenceMode ? (
        // Evidence Mode: Show detailed analysis breakdown
        <>
          <div className="p-4 border-b border-gray-100 bg-gray-50">
            <h4 className="text-sm font-medium text-gray-700 mb-3">Analysis Breakdown</h4>
            <div className="space-y-2">
              <DimensionBar
                label="Evidence Type"
                score={analysis.dimensions.evidenceType.score}
                detail={analysis.dimensions.evidenceType.type}
              />
              <DimensionBar
                label="Source Credibility"
                score={analysis.dimensions.sourceCredibility.score}
                detail={analysis.dimensions.sourceCredibility.hasCitation ? 'Has citation' : 'No citation'}
              />
              <DimensionBar
                label="Certainty Level"
                score={analysis.dimensions.hedging.score}
                detail={analysis.dimensions.hedging.level}
              />
              <DimensionBar
                label="Specificity"
                score={analysis.dimensions.specificity.score}
                detail={analysis.dimensions.specificity.hasNumbers ? 'Has data' : 'General'}
              />
            </div>
          </div>
        </>
      ) : (
        // Aggregate Mode: Show summary message and child scores
        <>
          {/* Summary Message */}
          {analysis.summaryMessage && (
            <div className="p-4 border-b border-gray-100 bg-blue-50">
              <p className="text-sm text-blue-800">
                {analysis.summaryMessage}
              </p>
            </div>
          )}

          {/* Child Scores */}
          {analysis.childScores && analysis.childScores.length > 0 && (
            <div className="p-4 border-b border-gray-100 bg-gray-50">
              <h4 className="text-sm font-medium text-gray-700 mb-3">
                Supporting Nodes ({analysis.childScores.length})
              </h4>
              <div className="space-y-2 max-h-32 overflow-y-auto">
                {analysis.childScores.map((child, index) => (
                  <ChildScoreBar key={child.nodeId || index} child={child} />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Editable Text */}
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-medium text-gray-700">Node Content</h4>
          {!isEditing && (
            <button
              onClick={() => setIsEditing(true)}
              className="text-xs text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
              Edit
            </button>
          )}
        </div>

        {isEditing ? (
          <div className="space-y-2">
            <textarea
              ref={textareaRef}
              value={editedText}
              onChange={(e) => setEditedText(e.target.value)}
              onKeyDown={handleKeyDown}
              className="w-full p-2 text-sm border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              rows={4}
            />
            <div className="flex justify-between items-center">
              <span className="text-xs text-gray-400">Ctrl+Enter to save, Esc to cancel</span>
              <div className="flex gap-2">
                <button
                  onClick={handleCancel}
                  className="px-3 py-1 text-xs text-gray-600 hover:bg-gray-100 rounded"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  className="px-3 py-1 text-xs bg-blue-500 text-white rounded hover:bg-blue-600"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-600 bg-white p-2 rounded border border-gray-200 line-clamp-3">
            {nodeText}
          </p>
        )}
      </div>

      {/* Suggestions - Only for evidence mode */}
      <div className="flex-1 overflow-y-auto p-4">
        <h4 className="text-sm font-medium text-gray-700 mb-3">
          {isEvidenceMode ? 'Improvement Suggestions' : 'Summary'}
          <span className="ml-2 text-xs text-gray-400">
            (Based on Walton 2006)
          </span>
        </h4>

        {isEvidenceMode ? (
          // Evidence mode: show detailed suggestions
          analysis.suggestions.length === 0 ? (
            <div className="text-center py-6 text-gray-500">
              <span className="text-2xl">💪</span>
              <p className="mt-2 text-sm">This argument is well-constructed!</p>
            </div>
          ) : (
            <div className="space-y-3">
              {analysis.suggestions.map((suggestion, index) => (
                <SuggestionCard key={index} suggestion={suggestion} />
              ))}
            </div>
          )
        ) : (
          // Aggregate mode: show simple summary
          <div className="text-center py-6 text-gray-500">
            {analysis.score >= 0.7 ? (
              <>
                <span className="text-2xl">✅</span>
                <p className="mt-2 text-sm">This argument has strong supporting evidence!</p>
              </>
            ) : analysis.score >= 0.4 ? (
              <>
                <span className="text-2xl">📝</span>
                <p className="mt-2 text-sm">Consider strengthening the supporting evidence.</p>
              </>
            ) : (
              <>
                <span className="text-2xl">⚠️</span>
                <p className="mt-2 text-sm">This argument needs more supporting evidence.</p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Dimension progress bar component
interface DimensionBarProps {
  label: string;
  score: number;
  detail: string;
}

function DimensionBar({ label, score, detail }: DimensionBarProps) {
  const color = getStrengthColor(score);

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-600 w-28 shrink-0">{label}</span>
      <div className="flex-1 bg-gray-200 rounded-full h-1.5">
        <div
          className="h-1.5 rounded-full"
          style={{ width: `${score * 100}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-xs text-gray-500 w-20 text-right capitalize">{detail}</span>
    </div>
  );
}

// Child score bar component
interface ChildScoreBarProps {
  child: ChildScoreInfo;
}

function ChildScoreBar({ child }: ChildScoreBarProps) {
  const color = getStrengthColor(child.score);

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-600 w-24 shrink-0 truncate" title={child.label}>
        {child.label}
      </span>
      <div className="flex-1 bg-gray-200 rounded-full h-1.5">
        <div
          className="h-1.5 rounded-full"
          style={{ width: `${child.score * 100}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-xs font-medium w-10 text-right" style={{ color }}>
        {Math.round(child.score * 100)}%
      </span>
    </div>
  );
}

// Suggestion card component
interface SuggestionCardProps {
  suggestion: StrengthSuggestion;
}

function SuggestionCard({ suggestion }: SuggestionCardProps) {
  const priorityColor = getStrengthPriorityColor(suggestion.priority);
  const icon = getStrengthSuggestionIcon(suggestion.type);

  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow">
      <div className="h-1" style={{ backgroundColor: priorityColor }} />
      <div className="p-3">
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
        <p className="text-xs text-gray-600 mb-2">{suggestion.description}</p>
        {suggestion.example && (
          <div className="bg-blue-50 rounded p-2 mb-2">
            <p className="text-xs text-blue-700 font-medium">{suggestion.example}</p>
          </div>
        )}
        {suggestion.literatureRef && (
          <p className="text-[10px] text-gray-400 italic">
            📚 {suggestion.literatureRef}
          </p>
        )}
      </div>
    </div>
  );
}
