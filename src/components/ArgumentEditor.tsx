"use client";

import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  AnalysisState,
  AnalyzedSegment,
  ClassificationType,
  CLASSIFICATION_STYLES,
  CLASSIFICATION_LABELS,
  getSegmentAtOffset
} from '@/lib/argumentAnalyzer';

interface ArgumentEditorProps {
  text: string;
  onTextChange: (text: string) => void;
  analysisState: AnalysisState | null;
  selectedSegmentId: string | null;
  hoveredSegmentId: string | null;
  onSegmentSelect: (segmentId: string | null) => void;
  onSegmentHover: (segmentId: string | null) => void;
  onCursorPositionChange?: (offset: number) => void;
  isAnalyzing?: boolean;
  placeholder?: string;
}

/**
 * ArgumentEditor - Rich text editor with argument highlighting
 * 
 * Features:
 * - Real-time text editing with contentEditable
 * - Color-coded argument classification highlights
 * - Bidirectional sync with mind map (hover/select)
 * - Cursor position tracking for segment detection
 */
export default function ArgumentEditor({
  text,
  onTextChange,
  analysisState,
  selectedSegmentId,
  hoveredSegmentId,
  onSegmentSelect,
  onSegmentHover,
  onCursorPositionChange,
  isAnalyzing = false,
  placeholder = "在此输入您的论证文本..."
}: ArgumentEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [localText, setLocalText] = useState(text);
  const isComposing = useRef(false);

  // Sync external text changes
  useEffect(() => {
    if (text !== localText && !isFocused) {
      setLocalText(text);
    }
  }, [text, localText, isFocused]);

  // Build highlighted HTML content
  const highlightedContent = useMemo(() => {
    if (!analysisState || analysisState.segments.length === 0) {
      return escapeHtml(localText);
    }

    const segments = [...analysisState.segments].sort(
      (a, b) => a.startOffset - b.startOffset
    );

    let html = '';
    let lastEnd = 0;

    segments.forEach(segment => {
      // Add unhighlighted text before this segment
      if (segment.startOffset > lastEnd) {
        const beforeText = localText.slice(lastEnd, segment.startOffset);
        html += escapeHtml(beforeText);
      }

      // Add highlighted segment
      const isSelected = segment.id === selectedSegmentId;
      const isHovered = segment.id === hoveredSegmentId;
      const styles = CLASSIFICATION_STYLES[segment.classification];
      
      const bgColor = isSelected 
        ? styles.highlight 
        : isHovered 
          ? styles.highlight 
          : styles.bg;
      
      const borderStyle = isSelected
        ? `2px solid ${styles.border}`
        : isHovered
          ? `1px dashed ${styles.border}`
          : 'none';

      html += `<span 
        class="argument-segment" 
        data-segment-id="${segment.id}"
        data-classification="${segment.classification}"
        style="
          background-color: ${bgColor};
          border-bottom: ${borderStyle};
          border-radius: 3px;
          padding: 1px 2px;
          cursor: pointer;
          transition: all 0.15s ease;
        "
        title="${CLASSIFICATION_LABELS[segment.classification]}: ${segment.summary}"
      >${escapeHtml(segment.text)}</span>`;

      lastEnd = segment.endOffset;
    });

    // Add remaining text after last segment
    if (lastEnd < localText.length) {
      html += escapeHtml(localText.slice(lastEnd));
    }

    return html;
  }, [localText, analysisState, selectedSegmentId, hoveredSegmentId]);

  // Handle text input
  const handleInput = useCallback((e: React.FormEvent<HTMLDivElement>) => {
    if (isComposing.current) return;

    const newText = e.currentTarget.innerText || '';
    setLocalText(newText);
    onTextChange(newText);
  }, [onTextChange]);

  // Handle composition (for CJK input)
  const handleCompositionStart = () => {
    isComposing.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLDivElement>) => {
    isComposing.current = false;
    const newText = e.currentTarget.innerText || '';
    setLocalText(newText);
    onTextChange(newText);
  };

  // Track cursor position for segment detection
  const handleSelectionChange = useCallback(() => {
    if (!editorRef.current || !onCursorPositionChange) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    
    // Calculate offset from start of editor
    const preCaretRange = range.cloneRange();
    preCaretRange.selectNodeContents(editorRef.current);
    preCaretRange.setEnd(range.startContainer, range.startOffset);
    const offset = preCaretRange.toString().length;

    onCursorPositionChange(offset);
  }, [onCursorPositionChange]);

  // Setup selection change listener
  useEffect(() => {
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [handleSelectionChange]);

  // Handle click on segments
  const handleClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const segmentEl = target.closest('[data-segment-id]');
    
    if (segmentEl) {
      const segmentId = segmentEl.getAttribute('data-segment-id');
      onSegmentSelect(segmentId);
    } else {
      onSegmentSelect(null);
    }
  }, [onSegmentSelect]);

  // Handle hover on segments
  const handleMouseOver = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const segmentEl = target.closest('[data-segment-id]');
    
    if (segmentEl) {
      const segmentId = segmentEl.getAttribute('data-segment-id');
      onSegmentHover(segmentId);
    }
  }, [onSegmentHover]);

  const handleMouseOut = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const relatedTarget = e.relatedTarget as HTMLElement;
    
    // Only clear hover if leaving segment area entirely
    if (!relatedTarget?.closest('[data-segment-id]')) {
      onSegmentHover(null);
    }
  }, [onSegmentHover]);

  // Scroll to selected segment
  useEffect(() => {
    if (selectedSegmentId && editorRef.current) {
      const segmentEl = editorRef.current.querySelector(
        `[data-segment-id="${selectedSegmentId}"]`
      );
      if (segmentEl) {
        segmentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [selectedSegmentId]);

  return (
    <div className="flex flex-col h-full">
      {/* Legend */}
      <div className="flex flex-wrap gap-2 p-3 border-b bg-gray-50">
        {Object.entries(CLASSIFICATION_LABELS).map(([type, label]) => (
          <div 
            key={type}
            className="flex items-center gap-1.5 text-xs"
          >
            <span
              className="w-3 h-3 rounded"
              style={{ 
                backgroundColor: CLASSIFICATION_STYLES[type as ClassificationType].border 
              }}
            />
            <span className="text-gray-600">{label}</span>
          </div>
        ))}
      </div>

      {/* Editor Area */}
      <div className="flex-1 relative overflow-auto">
        {isAnalyzing && (
          <div className="absolute inset-0 bg-white/70 flex items-center justify-center z-10">
            <div className="flex items-center gap-2 text-gray-500">
              <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                <circle 
                  className="opacity-25" 
                  cx="12" cy="12" r="10" 
                  stroke="currentColor" 
                  strokeWidth="4" 
                  fill="none"
                />
                <path 
                  className="opacity-75" 
                  fill="currentColor" 
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              <span>正在分析文本...</span>
            </div>
          </div>
        )}

        <div
          ref={editorRef}
          className={`
            min-h-full p-4 outline-none text-base leading-relaxed
            ${!localText && !isFocused ? 'text-gray-400' : 'text-gray-800'}
          `}
          contentEditable
          suppressContentEditableWarning
          onInput={handleInput}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onClick={handleClick}
          onMouseOver={handleMouseOver}
          onMouseOut={handleMouseOut}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          dangerouslySetInnerHTML={{ 
            __html: highlightedContent || placeholder 
          }}
          style={{
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word'
          }}
        />
      </div>

      {/* Status Bar */}
      <div className="flex items-center justify-between px-3 py-2 border-t bg-gray-50 text-xs text-gray-500">
        <div>
          {analysisState ? (
            <span>
              {analysisState.segments.length} 个论点片段 · 
              {Object.keys(analysisState.nodes).length} 个节点
            </span>
          ) : (
            <span>等待分析...</span>
          )}
        </div>
        <div>
          {localText.length} 字符
        </div>
      </div>
    </div>
  );
}

// Utility: Escape HTML special characters
function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Export segment info tooltip component
export function SegmentTooltip({ 
  segment 
}: { 
  segment: AnalyzedSegment | null 
}) {
  if (!segment) return null;

  const styles = CLASSIFICATION_STYLES[segment.classification];

  return (
    <div 
      className="absolute z-50 p-3 bg-white rounded-lg shadow-lg border max-w-xs"
      style={{ borderColor: styles.border }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span
          className="w-2 h-2 rounded-full"
          style={{ backgroundColor: styles.border }}
        />
        <span 
          className="text-sm font-medium"
          style={{ color: styles.text }}
        >
          {CLASSIFICATION_LABELS[segment.classification]}
        </span>
        <span className="text-xs text-gray-400 ml-auto">
          {Math.round(segment.confidence * 100)}% 置信度
        </span>
      </div>
      <p className="text-sm text-gray-600">{segment.summary}</p>
    </div>
  );
}
