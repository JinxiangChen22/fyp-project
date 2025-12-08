"use client";

import React, { useState, useCallback, useEffect, useRef } from 'react';
import ArgumentEditor from './ArgumentEditor';
import MindMapGraph from './MindMapGraph';
import FeedbackVis from './FeedbackVis/FeedbackVis';
import {
  AnalysisState,
  AnalyzedSegment,
  analyzeArgumentText,
  getSegmentAtOffset,
  findNodeBySegmentId,
  ClassificationType
} from '@/lib/argumentAnalyzer';
import { useFeedbackStore, useEssayStore, useSharedConfigStore } from '@/lib/vis-store';
import { FeedbackItem, Sentence } from '@/lib/vis-types';

interface ArgumentWorkspaceProps {
  initialText?: string;
  onAnalysisComplete?: (state: AnalysisState) => void;
}

/**
 * ArgumentWorkspace - Main container integrating editor and mind map
 * 
 * Features:
 * - Split view with resizable panels
 * - Bidirectional sync between editor and mind map
 * - Auto-analysis with debouncing
 * - Unified selection/hover state management
 */
export default function ArgumentWorkspace({
  initialText = '',
  onAnalysisComplete
}: ArgumentWorkspaceProps) {
  // Text state
  const [text, setText] = useState(initialText);
  
  // Analysis state
  const [analysisState, setAnalysisState] = useState<AnalysisState | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  
  // View state
  const [viewMode, setViewMode] = useState<'mindmap' | 'feedback'>('mindmap');

  // Selection/hover sync state
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  
  // Debounce timer for auto-analysis
  const analysisTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync AnalysisState to FeedbackStore for Visualization
  useEffect(() => {
    if (analysisState) {
      // Update Essay Store (Sentences)
      const sentences: Sentence[] = analysisState.segments.map((seg, index) => ({
          id: index,
          content: seg.text,
          paragraph: 0 // Simplification
      }));
      useEssayStore.getState().setEssay(sentences);

      // Update Feedback Store
      // Calculate coherence for each segment based on its connection
      const feedbacks: FeedbackItem[] = analysisState.segments.map((seg, index) => {
          // Find connection for this segment's node to get coherence
          const nodeId = analysisState.segmentToNode[seg.id];
          const connection = nodeId 
            ? analysisState.connections.find(c => c.sourceId === nodeId)
            : null;
          const coherenceValue = connection?.coherenceStrength ?? seg.confidence;
          
          return {
              id: index,
              source: 0,
              provider: "AI Analyzer",
              content: seg.summary || seg.text,
              type: seg.classification,
              actionability: seg.confidence,
              specificity: 0.8,
              justification: 1,
              sentiment: 0,
              coherence: coherenceValue,
              detection: [index],
              sentence_count: 1,
              word_count: seg.text.split(/\s+/).length,
              none: 1
          };
      });
      useFeedbackStore.getState().setFeedback(feedbacks);
      
      // Set default clustering to 'type' for better initial view
      useSharedConfigStore.getState().setClusterDimension('type');
    }
  }, [analysisState]);

  // Handle text change with debounced auto-analysis
  const handleTextChange = useCallback((newText: string) => {
    setText(newText);
    
    // Clear previous timer
    if (analysisTimerRef.current) {
      clearTimeout(analysisTimerRef.current);
    }
    
    // Set new timer for auto-analysis (1.5 seconds after last edit)
    if (newText.trim().length > 20) {
      analysisTimerRef.current = setTimeout(() => {
        performAnalysis(newText);
      }, 1500);
    }
  }, []);

  // Perform text analysis
  const performAnalysis = useCallback(async (textToAnalyze?: string) => {
    const targetText = textToAnalyze || text;
    if (!targetText.trim()) {
      setAnalysisError('请输入文本后再分析');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      const result = await analyzeArgumentText(targetText);
      setAnalysisState(result);
      onAnalysisComplete?.(result);
    } catch (error) {
      console.error('Analysis failed:', error);
      setAnalysisError(error instanceof Error ? error.message : '分析失败');
    } finally {
      setIsAnalyzing(false);
    }
  }, [text, onAnalysisComplete]);

  // Handle cursor position to detect current segment
  const handleCursorPositionChange = useCallback((offset: number) => {
    if (analysisState) {
      const segment = getSegmentAtOffset(analysisState, offset);
      // Auto-highlight segment at cursor without selecting
      if (segment && !selectedSegmentId) {
        // Could add subtle highlight effect here
      }
    }
  }, [analysisState, selectedSegmentId]);


  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (analysisTimerRef.current) {
        clearTimeout(analysisTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Header Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 border-b bg-gray-50">
        <div className="flex items-center gap-4">
          <h2 className="text-lg font-semibold text-gray-800">论证分析工作区</h2>
          {analysisState && (
            <span className="text-sm text-gray-500">
              {analysisState.segments.length} 个片段 · 
              {Object.keys(analysisState.nodes).length} 个节点
            </span>
          )}
        </div>
        
        <div className="flex items-center gap-3">
          {analysisError && (
            <span className="text-sm text-red-500">{analysisError}</span>
          )}
          
          <button
            onClick={() => performAnalysis()}
            disabled={isAnalyzing || !text.trim()}
            className={`
              px-4 py-2 rounded-lg text-sm font-medium transition-colors
              ${isAnalyzing || !text.trim()
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                : 'bg-blue-600 text-white hover:bg-blue-700'
              }
            `}
          >
            {isAnalyzing ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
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
                分析中...
              </span>
            ) : (
              '分析论证'
            )}
          </button>
          
          <button
            onClick={() => {
              setAnalysisState(null);
              setSelectedSegmentId(null);
            }}
            disabled={!analysisState}
            className={`
              px-4 py-2 rounded-lg text-sm font-medium transition-colors
              ${!analysisState
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }
            `}
          >
            清除分析
          </button>
        </div>
      </div>

      {/* Main Content Area - Split View */}
      <div className="flex-1 flex flex-row overflow-hidden">
        {/* Left Panel: Text Editor */}
        <div className="flex-1 flex flex-col min-w-[400px] border-r border-gray-200">
          <div className="px-3 py-2 border-b bg-gray-50 text-sm font-medium text-gray-600">
            文本编辑器
          </div>
          <div className="flex-1 overflow-hidden bg-white">
            <ArgumentEditor
              text={text}
              onTextChange={handleTextChange}
              analysisState={analysisState}
              selectedSegmentId={selectedSegmentId}
              hoveredSegmentId={hoveredSegmentId}
              onSegmentSelect={setSelectedSegmentId}
              onSegmentHover={setHoveredSegmentId}
              onCursorPositionChange={handleCursorPositionChange}
              isAnalyzing={isAnalyzing}
              placeholder="在此输入您的论证文本，系统将自动识别论点、证据、反驳等元素..."
            />
          </div>
        </div>

        {/* Right Panel: Visualization (Mind Map / Feedback) */}
        <div className="flex-1 flex flex-col min-w-[400px] bg-gray-50/50">
          <div className="px-3 py-2 border-b bg-gray-50 text-sm font-medium text-gray-600 flex justify-between items-center">
            <div className="flex gap-4">
              <button 
                onClick={() => setViewMode('mindmap')}
                className={`pb-1 px-1 ${viewMode === 'mindmap' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
              >
                论证思维导图
              </button>
              <button 
                onClick={() => setViewMode('feedback')}
                className={`pb-1 px-1 ${viewMode === 'feedback' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
              >
                反馈概览
              </button>
            </div>
            <span className="text-xs text-gray-400">
              {analysisState ? (viewMode === 'mindmap' ? '可拖拽节点调整布局' : '交互式气泡图') : '等待分析数据...'}
            </span>
          </div>
          <div className="flex-1 overflow-hidden relative">
            {viewMode === 'mindmap' ? (
              <MindMapGraph
                analysisState={analysisState}
                activeNodeId={selectedSegmentId}
                onNodeSelect={setSelectedSegmentId}
                onNodeHover={setHoveredSegmentId}
              />
            ) : (
              <FeedbackVis />
            )}
          </div>
        </div>
      </div>

      {/* Selected Item Details Panel */}
      {selectedSegmentId && analysisState && (
        <SelectedItemDetails
          analysisState={analysisState}
          segmentId={selectedSegmentId}
          nodeId={null}
          onClose={() => {
            setSelectedSegmentId(null);
          }}
        />
      )}
    </div>
  );
}

// Selected item details panel
interface SelectedItemDetailsProps {
  analysisState: AnalysisState;
  segmentId: string | null;
  nodeId: string | null;
  onClose: () => void;
}

function SelectedItemDetails({
  analysisState,
  segmentId,
  nodeId,
  onClose
}: SelectedItemDetailsProps) {
  const segment = segmentId 
    ? analysisState.segments.find(s => s.id === segmentId)
    : null;
  
  const node = nodeId
    ? analysisState.nodes[nodeId]
    : null;

  if (!segment && !node) return null;

  const classification = segment?.classification || node?.classification;
  const styles = classification 
    ? require('@/lib/argumentAnalyzer').CLASSIFICATION_STYLES[classification]
    : null;
  const label = classification
    ? require('@/lib/argumentAnalyzer').CLASSIFICATION_LABELS[classification]
    : null;

  return (
    <div 
      className="border-t bg-gray-50 px-4 py-3"
      style={{ borderTopColor: styles?.border }}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            {styles && (
              <span
                className="w-3 h-3 rounded"
                style={{ backgroundColor: styles.border }}
              />
            )}
            <span 
              className="font-medium"
              style={{ color: styles?.text }}
            >
              {label}
            </span>
            {segment && (
              <span className="text-xs text-gray-400 ml-2">
                置信度: {Math.round(segment.confidence * 100)}%
              </span>
            )}
          </div>
          
          <p className="text-sm text-gray-600 mb-2">
            {segment?.summary || node?.summary}
          </p>
          
          {segment && (
            <div className="text-xs text-gray-400 bg-white px-2 py-1 rounded border inline-block max-w-lg truncate">
              &quot;{segment.text}&quot;
            </div>
          )}
          
          {node && node.childIds.length > 0 && (
            <div className="text-xs text-gray-500 mt-2">
              包含 {node.childIds.length} 个子节点
            </div>
          )}
        </div>
        
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 p-1"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
