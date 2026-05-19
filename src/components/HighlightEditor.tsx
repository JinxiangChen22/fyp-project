/**
 * Highlight Editor Component
 * Displays text with colored highlights based on argument classification
 * Supports bidirectional linking with mind map nodes
 */

import React, { useCallback, useMemo, useRef, useEffect, useState } from 'react';
import {
  TextSegment,
  ArgumentClassification,
  CLASSIFICATION_CONFIG,
  getClassificationColor,
  getClassificationLabel,
} from '../lib/argumentTypes';

// ============================================================================
// Types
// ============================================================================

export interface HighlightEditorProps {
  /** The full text content */
  text: string;
  /** Classified text segments */
  segments: TextSegment[];
  /** Currently selected segment ID */
  selectedSegmentId: string | null;
  /** Currently hovered segment ID (from mind map) */
  hoveredSegmentId: string | null;
  /** Callback when a segment is clicked */
  onSegmentClick: (segmentId: string) => void;
  /** Callback when a segment is hovered */
  onSegmentHover: (segmentId: string | null) => void;
  /** Callback when text content changes */
  onTextChange: (text: string) => void;
  /** Whether the editor is in read-only mode */
  readOnly?: boolean;
  /** Whether to show classification legend */
  showLegend?: boolean;
  /** Current analysis status */
  analysisStatus?: 'idle' | 'analyzing' | 'complete' | 'error';
}

interface HighlightSpan {
  start: number;
  end: number;
  segment: TextSegment;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Create non-overlapping highlight spans from segments
 */
function createHighlightSpans(segments: TextSegment[]): HighlightSpan[] {
  // Sort by start offset
  const sorted = [...segments].sort((a, b) => a.startOffset - b.startOffset);
  
  const spans: HighlightSpan[] = [];
  
  for (const segment of sorted) {
    spans.push({
      start: segment.startOffset,
      end: segment.endOffset,
      segment
    });
  }
  
  return spans;
}

/**
 * Split text into parts with and without highlights
 */
function splitTextWithHighlights(
  text: string,
  spans: HighlightSpan[]
): Array<{ text: string; segment: TextSegment | null; start: number }> {
  if (spans.length === 0) {
    return [{ text, segment: null, start: 0 }];
  }
  
  const parts: Array<{ text: string; segment: TextSegment | null; start: number }> = [];
  let currentPos = 0;
  
  for (const span of spans) {
    // Add unhighlighted text before this span
    if (span.start > currentPos) {
      parts.push({
        text: text.slice(currentPos, span.start),
        segment: null,
        start: currentPos
      });
    }
    
    // Add highlighted span
    parts.push({
      text: text.slice(span.start, span.end),
      segment: span.segment,
      start: span.start
    });
    
    currentPos = span.end;
  }
  
  // Add remaining unhighlighted text
  if (currentPos < text.length) {
    parts.push({
      text: text.slice(currentPos),
      segment: null,
      start: currentPos
    });
  }
  
  return parts;
}

// ============================================================================
// Sub-Components
// ============================================================================

interface ClassificationLegendProps {
  onFilterChange?: (classification: ArgumentClassification | null) => void;
  activeFilter?: ArgumentClassification | null;
}

const ClassificationLegend: React.FC<ClassificationLegendProps> = ({
  onFilterChange,
  activeFilter
}) => {
  const classifications = Object.entries(CLASSIFICATION_CONFIG) as [
    ArgumentClassification,
    typeof CLASSIFICATION_CONFIG[ArgumentClassification]
  ][];

  return (
    <div className="flex flex-wrap gap-2 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
      <span className="text-sm font-medium text-gray-600 dark:text-gray-400 mr-2">
        Classifications:
      </span>
      {classifications.map(([key, config]) => (
        <button
          key={key}
          onClick={() => onFilterChange?.(activeFilter === key ? null : key)}
          className={`
            inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs font-medium
            transition-all duration-200
            ${activeFilter === key 
              ? 'ring-2 ring-offset-1 ring-gray-400' 
              : 'hover:opacity-80'
            }
          `}
          style={{
            backgroundColor: config.color + '30',
            color: config.color,
            borderLeft: `3px solid ${config.color}`
          }}
        >
          <span
            className="w-2.5 h-2.5 rounded-full"
            style={{ backgroundColor: config.color }}
          />
          {config.label}
        </button>
      ))}
    </div>
  );
};

interface HighlightedTextProps {
  parts: Array<{ text: string; segment: TextSegment | null; start: number }>;
  selectedSegmentId: string | null;
  hoveredSegmentId: string | null;
  onSegmentClick: (segmentId: string) => void;
  onSegmentHover: (segmentId: string | null) => void;
  filterClassification?: ArgumentClassification | null;
}

const HighlightedText: React.FC<HighlightedTextProps> = ({
  parts,
  selectedSegmentId,
  hoveredSegmentId,
  onSegmentClick,
  onSegmentHover,
  filterClassification
}) => {
  return (
    <div className="whitespace-pre-wrap font-serif text-base leading-relaxed">
      {parts.map((part, index) => {
        if (!part.segment) {
          // Unhighlighted text
          return <span key={`plain-${index}`}>{part.text}</span>;
        }
        
        const segment = part.segment;
        const config = CLASSIFICATION_CONFIG[segment.classification];
        const isSelected = segment.id === selectedSegmentId;
        const isHovered = segment.id === hoveredSegmentId;
        const isFiltered = filterClassification && segment.classification !== filterClassification;
        
        return (
          <span
            key={segment.id}
            data-segment-id={segment.id}
            data-classification={segment.classification}
            onClick={() => onSegmentClick(segment.id)}
            onMouseEnter={() => onSegmentHover(segment.id)}
            onMouseLeave={() => onSegmentHover(null)}
            className={`
              cursor-pointer transition-all duration-200 rounded px-0.5
              ${isHovered ? 'brightness-110' : ''}
              ${isFiltered ? 'opacity-30' : ''}
            `}
            style={{
              backgroundColor: config.color + (isSelected ? '50' : '30'),
              borderBottom: `2px solid ${config.color}`,
              boxShadow: isSelected ? `0 0 0 2px ${config.color}` : undefined
            }}
            title={`${config.label} (${Math.round(segment.confidence * 100)}% confidence)`}
          >
            {part.text}
          </span>
        );
      })}
    </div>
  );
};

// ============================================================================
// Main Component
// ============================================================================

export const HighlightEditor: React.FC<HighlightEditorProps> = ({
  text,
  segments,
  selectedSegmentId,
  hoveredSegmentId,
  onSegmentClick,
  onSegmentHover,
  onTextChange,
  readOnly = false,
  showLegend = true,
  analysisStatus = 'idle'
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(text);
  const [filterClassification, setFilterClassification] = useState<ArgumentClassification | null>(null);

  // Update edit text when text prop changes
  useEffect(() => {
    setEditText(text);
  }, [text]);

  // Scroll selected segment into view
  useEffect(() => {
    if (selectedSegmentId && containerRef.current) {
      const element = containerRef.current.querySelector(
        `[data-segment-id="${selectedSegmentId}"]`
      );
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [selectedSegmentId]);

  // Create highlight spans and parts
  const highlightSpans = useMemo(
    () => createHighlightSpans(segments),
    [segments]
  );
  
  const textParts = useMemo(
    () => splitTextWithHighlights(text, highlightSpans),
    [text, highlightSpans]
  );

  // Handle edit mode toggle
  const handleEditToggle = useCallback(() => {
    if (isEditing) {
      // Save changes
      onTextChange(editText);
    }
    setIsEditing(!isEditing);
  }, [isEditing, editText, onTextChange]);

  // Handle text change in edit mode
  const handleTextInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setEditText(e.target.value);
  }, []);

  // Calculate statistics
  const stats = useMemo(() => {
    const total = segments.length;
    const byType: Record<ArgumentClassification, number> = {
      main_argument: 0,
      conclusion: 0,
      key_point: 0,
      supporting_evidence: 0,
      discussion: 0,
      counter_argument: 0,
      counter_evidence: 0,
      draft: 0
    };
    
    segments.forEach(seg => {
      byType[seg.classification]++;
    });
    
    const avgConfidence = segments.length > 0
      ? segments.reduce((sum, seg) => sum + seg.confidence, 0) / segments.length
      : 0;
    
    return { total, byType, avgConfidence };
  }, [segments]);

  return (
    <div className="flex flex-col h-full bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">
            Text Editor
          </h2>
          {analysisStatus === 'analyzing' && (
            <span className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 rounded-full">
              <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              Analyzing...
            </span>
          )}
          {analysisStatus === 'complete' && segments.length > 0 && (
            <span className="text-xs text-gray-500">
              {stats.total} segments • {Math.round(stats.avgConfidence * 100)}% avg confidence
            </span>
          )}
        </div>
        
        <div className="flex items-center gap-2">
          {!readOnly && (
            <button
              onClick={handleEditToggle}
              className={`
                px-3 py-1.5 text-sm font-medium rounded-md transition-colors
                ${isEditing
                  ? 'bg-green-600 text-white hover:bg-green-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300'
                }
              `}
            >
              {isEditing ? 'Save' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      {/* Legend */}
      {showLegend && (
        <div className="p-3 border-b border-gray-200 dark:border-gray-700">
          <ClassificationLegend
            onFilterChange={setFilterClassification}
            activeFilter={filterClassification}
          />
        </div>
      )}

      {/* Content Area */}
      <div 
        ref={containerRef}
        className="flex-1 overflow-auto p-4"
      >
        {isEditing ? (
          <textarea
            ref={textareaRef}
            value={editText}
            onChange={handleTextInputChange}
            className="w-full h-full min-h-[400px] p-4 font-serif text-base leading-relaxed 
                       border border-gray-300 dark:border-gray-600 rounded-lg
                       bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100
                       focus:ring-2 focus:ring-blue-500 focus:border-transparent
                       resize-none"
            placeholder="Enter your text here..."
          />
        ) : (
          <>
            {segments.length === 0 && text.length > 0 ? (
              <div className="text-gray-600 dark:text-gray-400 whitespace-pre-wrap font-serif text-base leading-relaxed">
                {text}
                {analysisStatus === 'idle' && (
                  <p className="mt-4 text-sm text-gray-400 italic">
                    Click &quot;Analyze&quot; to classify the text segments.
                  </p>
                )}
              </div>
            ) : segments.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-gray-400">
                <svg className="w-16 h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p className="text-lg font-medium">No text to display</p>
                <p className="text-sm mt-1">Click Edit to add your content</p>
              </div>
            ) : (
              <HighlightedText
                parts={textParts}
                selectedSegmentId={selectedSegmentId}
                hoveredSegmentId={hoveredSegmentId}
                onSegmentClick={onSegmentClick}
                onSegmentHover={onSegmentHover}
                filterClassification={filterClassification}
              />
            )}
          </>
        )}
      </div>

      {/* Footer with segment info */}
      {selectedSegmentId && (
        <div className="p-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
          {(() => {
            const segment = segments.find(s => s.id === selectedSegmentId);
            if (!segment) return null;
            
            const config = CLASSIFICATION_CONFIG[segment.classification];
            return (
              <div className="flex items-start gap-3">
                <span
                  className="px-2 py-1 text-xs font-medium rounded"
                  style={{
                    backgroundColor: config.color + '20',
                    color: config.color
                  }}
                >
                  {config.label}
                </span>
                <div className="flex-1">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {segment.text.slice(0, 100)}{segment.text.length > 100 ? '...' : ''}
                  </p>
                  {segment.metadata?.reasoning && (
                    <p className="mt-1 text-xs text-gray-500 italic">
                      {segment.metadata.reasoning}
                    </p>
                  )}
                </div>
                <span className="text-xs text-gray-400">
                  {Math.round(segment.confidence * 100)}% confidence
                </span>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};

export default HighlightEditor;
