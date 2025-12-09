"use client";

import React, { useState, useEffect, useRef } from 'react';
import {
  CohesionAnalysis,
  CohesionSuggestion,
  getCohesionColor,
  getCohesionLabel,
  getCohesionSuggestionIcon
} from '@/lib/lexicalCohesion';

interface IsolatedSegmentPanelProps {
  analysis: CohesionAnalysis | null;
  segmentId: string;
  segmentText: string;
  segmentIndex: number;
  onClose: () => void;
  onUpdateText: (segmentId: string, newText: string) => void;
}

export default function IsolatedSegmentPanel({
  analysis,
  segmentId,
  segmentText,
  segmentIndex,
  onClose,
  onUpdateText
}: IsolatedSegmentPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState(segmentText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setEditedText(segmentText);
  }, [segmentText]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [isEditing]);

  if (!analysis) return null;

  const cohesionColor = getCohesionColor(analysis.cohesionScore);
  const cohesionLabel = getCohesionLabel(analysis.cohesionScore);

  const handleSave = () => {
    if (editedText.trim() !== segmentText.trim()) {
      onUpdateText(segmentId, editedText.trim());
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setEditedText(segmentText);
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
            style={{ backgroundColor: cohesionColor }}
          />
          <div>
            <h3 className="font-semibold text-gray-900">Lexical Cohesion</h3>
            <p className="text-sm text-gray-500">{cohesionLabel}</p>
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

      {/* Cohesion Score */}
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700">Connection Strength</span>
          <span className="text-lg font-bold" style={{ color: cohesionColor }}>
            {Math.round(analysis.cohesionScore * 100)}%
          </span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div
            className="h-2 rounded-full transition-all duration-300"
            style={{
              width: `${analysis.cohesionScore * 100}%`,
              backgroundColor: cohesionColor
            }}
          />
        </div>
        {analysis.isIsolated && (
          <p className="mt-2 text-xs text-red-600 flex items-center gap-1">
            <span>⚠️</span>
            This paragraph may have a logical jump or lack connection to others.
          </p>
        )}
      </div>

      {/* Connections */}
      {analysis.connections.length > 0 && (
        <div className="p-4 border-b border-gray-100 bg-gray-50">
          <h4 className="text-sm font-medium text-gray-700 mb-3">Connected To</h4>
          <div className="space-y-2 max-h-24 overflow-y-auto">
            {analysis.connections.slice(0, 3).map((conn, i) => (
              <div key={i} className="flex items-center justify-between text-xs">
                <span className="text-gray-600">Paragraph {parseInt(conn.targetId.replace(/\D/g, '')) + 1 || i + 1}</span>
                <div className="flex items-center gap-2">
                  <div className="w-16 bg-gray-200 rounded-full h-1">
                    <div
                      className="h-1 rounded-full"
                      style={{
                        width: `${conn.similarity * 100}%`,
                        backgroundColor: getCohesionColor(conn.similarity)
                      }}
                    />
                  </div>
                  <span className="text-gray-500 w-8">{Math.round(conn.similarity * 100)}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Shared Keywords */}
      {analysis.sharedKeywords.length > 0 && (
        <div className="p-4 border-b border-gray-100">
          <h4 className="text-sm font-medium text-gray-700 mb-2">Shared Keywords</h4>
          <div className="flex flex-wrap gap-1">
            {analysis.sharedKeywords.slice(0, 8).map((keyword, i) => (
              <span
                key={i}
                className="px-2 py-0.5 bg-blue-50 text-blue-700 text-xs rounded-full"
              >
                {keyword}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Editable Text */}
      <div className="p-4 border-b border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-medium text-gray-700">
            Paragraph {segmentIndex + 1}
          </h4>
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
              rows={5}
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
          <p className="text-sm text-gray-600 bg-white p-2 rounded border border-gray-200 line-clamp-4">
            {segmentText}
          </p>
        )}
      </div>

      {/* Suggestions */}
      <div className="flex-1 overflow-y-auto p-4">
        <h4 className="text-sm font-medium text-gray-700 mb-3">
          Improvement Suggestions
          <span className="ml-2 text-xs text-gray-400">
            (Based on Halliday & Hasan 1976)
          </span>
        </h4>

        {analysis.suggestions.length === 0 ? (
          <div className="text-center py-6 text-gray-500">
            <span className="text-2xl">🔗</span>
            <p className="mt-2 text-sm">This paragraph is well connected!</p>
          </div>
        ) : (
          <div className="space-y-3">
            {analysis.suggestions.map((suggestion, index) => (
              <SuggestionCard key={index} suggestion={suggestion} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Suggestion card component
interface SuggestionCardProps {
  suggestion: CohesionSuggestion;
}

function SuggestionCard({ suggestion }: SuggestionCardProps) {
  const priorityColors: Record<string, string> = {
    high: '#ef4444',
    medium: '#f59e0b',
    low: '#10b981'
  };
  const priorityColor = priorityColors[suggestion.priority];
  const icon = getCohesionSuggestionIcon(suggestion.type);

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

        {suggestion.suggestedTerms && suggestion.suggestedTerms.length > 0 && (
          <div className="bg-green-50 rounded p-2 mb-2">
            <p className="text-xs text-green-700 font-medium">
              Suggested terms: {suggestion.suggestedTerms.join(', ')}
            </p>
          </div>
        )}

        {suggestion.example && (
          <div className="bg-blue-50 rounded p-2 mb-2">
            <p className="text-xs text-blue-700">{suggestion.example}</p>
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
