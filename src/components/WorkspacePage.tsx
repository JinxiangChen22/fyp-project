"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AssistantTools from "@/components/AssistantTools";
import AuthPanel from "@/components/AuthPanel";
import DraftEditor from "@/components/DraftEditor";
import MindMapGraph, { EdgeClickData, NodeClickData } from "@/components/MindMapGraph";
import EdgeSuggestionPanel from "@/components/mindmap/EdgeSuggestionPanel";
import NodeStrengthPanel from "@/components/mindmap/NodeStrengthPanel";
import IsolatedSegmentPanel from "@/components/FeedbackVis/IsolatedSegmentPanel";
import SuggestionList from "@/components/SuggestionList";
import FeedbackVis from "@/components/FeedbackVis/FeedbackVis"; // Import FeedbackVis
import RevisionPriorityPanel from "@/components/RevisionPriorityPanel";
import { buildRevisionPriority, PriorityItem } from "@/lib/revisionPriority";
import { useWriting } from "@/context/WritingContext";
import { useFeedbackStore, useEssayStore, useSharedConfigStore } from "@/lib/vis-store"; // Import Stores
import { FeedbackItem, Sentence } from "@/lib/vis-types"; // Import Types
import { ArgumentClassification, TextSegment } from "@/lib/argumentTypes";
import { analyzeCoherence, CoherenceAnalysis } from "@/lib/coherenceSuggestions";
import { analyzeStrength, analyzeStrengthWithChildren, StrengthAnalysis } from "@/lib/argumentStrength";
import { analyzeSegmentCohesion, CohesionAnalysis } from "@/lib/lexicalCohesion";
import {
  analyzePlan,
  analyzeSegments,
  fetchCompletion,
  fetchCounterArgument,
  fetchElaboration,
  fetchKeywords,
  fetchSupportingArgument,
  fetchTopicSentence,
  fetchWeaknesses,
  generateFromDepGraph,
  rewriteSentence,
  suggestGraphFromText,
  syncPlanFromGraph,
  syncPlanFromText
} from "@/lib/api";
import {
  DependencyGraph,
  Draft,
  PlanRelationship,
  PlanState,
  Segment,
  SparkSuggestion,
  Suggestion,
  SuggestionType
} from "@/lib/types";

function createSuggestionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `suggestion-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeDraftTitle(title?: string) {
  const trimmed = (title ?? "").trim();
  return trimmed.length > 0 ? trimmed : "Untitled Draft";
}

function aggregateParagraphSegments(value: string, segments: Segment[]) {
  const blocks: Array<{ start: number; end: number }> = [];
  const regex = /\n\s*\n/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(value)) !== null) {
    const end = match.index;
    if (end > lastIndex) {
      blocks.push({ start: lastIndex, end });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < value.length) {
    blocks.push({ start: lastIndex, end: value.length });
  }
  if (blocks.length === 0) {
    blocks.push({ start: 0, end: value.length });
  }

  return blocks.map((block, idx) => {
    const overlaps: Record<string, number> = {};
    segments.forEach((seg) => {
      const overlap = Math.min(block.end, seg.end) - Math.max(block.start, seg.start);
      if (overlap > 0) {
        const label = seg.label.toString().toLowerCase();
        overlaps[label] = (overlaps[label] ?? 0) + overlap;
      }
    });
    const best = Object.entries(overlaps).sort((a, b) => b[1] - a[1])[0];
    const label = best ? best[0] : (segments[0]?.label ?? "discussion");
    const text = value.slice(block.start, block.end).trim();
    return {
      id: `para-${idx}`,
      label,
      text,
      start: block.start,
      end: block.end,
      reason: "Paragraph summary"
    } as Segment;
  });
}

function segmentHasOffsets(segment: Segment) {
  return (
    typeof segment.start === "number" &&
    typeof segment.end === "number" &&
    segment.end > segment.start
  );
}

function prepareSegmentsForPlanning(value: string, segments: Segment[]) {
  const sanitized = segments
    .map((segment) => {
      const text = (segment.text ?? "").trim();
      if (!text) return null;
      return {
        ...segment,
        id: segment.id ?? createSegmentId(),
        text,
        start: typeof segment.start === "number" ? segment.start : undefined,
        end: typeof segment.end === "number" ? segment.end : undefined
      };
    })
    .filter(Boolean) as Segment[];

  let searchCursor = 0;
  const withOffsets = sanitized.map((segment) => {
    if (segmentHasOffsets(segment)) {
      return segment;
    }
    const snippet = segment.text;
    if (!snippet) {
      return segment;
    }
    const nextIndex = value.indexOf(snippet, searchCursor);
    if (nextIndex !== -1) {
      searchCursor = nextIndex + snippet.length;
      return {
        ...segment,
        start: nextIndex,
        end: nextIndex + snippet.length
      };
    }
    return segment;
  });

  // Always merge consecutive same-label segments before building the graph,
  // so e.g. three consecutive supporting_evidence sentences become ONE node.
  const allHaveOffsets =
    withOffsets.length > 0 && withOffsets.every((segment) => segmentHasOffsets(segment));

  if (allHaveOffsets) {
    const sortedWithOffsets = [...withOffsets].sort(
      (a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.end ?? 0) - (b.end ?? 0)
    );
    return mergeSegmentsByLabel(value, sortedWithOffsets).map((segment) => ({
      ...segment,
      id: segment.id ?? createSegmentId()
    }));
  }

  // Fallback path: offsets missing for some segments → use paragraph aggregation
  const merged = mergeSegmentsByLabel(value, withOffsets);
  const paragraphs = aggregateParagraphSegments(value, merged);
  const fallback = paragraphs.length > 0 ? paragraphs : merged;
  return fallback.map((segment) => ({
    ...segment,
    id: segment.id ?? createSegmentId()
  }));
}

const LABEL_TO_CLASSIFICATION_MAP: Record<string, ArgumentClassification> = {
  main: "main_argument",
  thesis: "main_argument",
  claim: "main_argument",
  conclusion: "conclusion",
  key: "key_point",
  keyword: "key_point",
  idea: "key_point",
  support: "supporting_evidence",
  evidence: "supporting_evidence",
  discussion: "discussion",
  counter: "counter_argument",
  counterargument: "counter_argument",
  rebuttal: "counter_argument",
  opposition: "counter_argument",
  counter_evidence: "counter_evidence",
  counterevidence: "counter_evidence",
  "counter-evidence": "counter_evidence",
  refute: "counter_evidence",
  refutation: "counter_evidence",
  critique: "counter_evidence",
  draft: "draft"
};

function segmentLabelToClassification(label: Segment["label"]): ArgumentClassification {
  if (!label) return "discussion";
  const normalized = label.toString().trim().toLowerCase();
  return LABEL_TO_CLASSIFICATION_MAP[normalized] ?? "discussion";
}

function convertSegmentsToTextSegments(
  segments: Segment[],
  segmentNodeMap: Record<string, string>
): TextSegment[] {
  return segments.map((segment, index) => {
    const text = segment.text ?? "";
    const startOffset = typeof segment.start === "number" ? segment.start : 0;
    const fallbackEnd = startOffset + text.length;
    const endOffset = typeof segment.end === "number" ? segment.end : fallbackEnd;
    const id = segment.id ?? `legacy-segment-${index}`;
    const metadata: TextSegment["metadata"] | undefined = segment.reason
      ? { reasoning: segment.reason }
      : undefined;

    return {
      id,
      text,
      startOffset,
      endOffset,
      classification: segmentLabelToClassification(segment.label),
      confidence: 0.6,
      nodeId: segmentNodeMap[id] ?? null,
      metadata
    };
  });
}

function mergeSegmentsByLabel(value: string, segments: Segment[]) {
  const sorted = [...segments].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Segment[] = [];
  sorted.forEach((seg) => {
    const start = Math.max(0, seg.start);
    const end = Math.max(start, seg.end);
    const text = value.slice(start, end);
    if (merged.length > 0) {
      const last = merged[merged.length - 1];
      if (last.label === seg.label && start <= last.end + 1) {
        last.end = Math.max(last.end, end);
        last.text = value.slice(last.start, last.end);
        return;
      }
    }
    merged.push({ ...seg, start, end, text });
  });
  return merged;
}

function createSegmentId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `seg-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `seg-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
}

function tokenizeSentencesWithOffsets(block: string) {
  const tokens: Array<{ text: string; start: number; end: number }> = [];
  const regex = /[^.!?。！？；\n]+[.!?。！？；\n]*/g;
  let match;
  while ((match = regex.exec(block)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leading = raw.indexOf(trimmed[0]);
    const start = match.index + leading;
    const end = start + trimmed.length;
    tokens.push({ text: trimmed, start, end });
  }
  if (tokens.length === 0) {
    const fallback = block.trim();
    if (fallback.length > 0) {
      tokens.push({ text: fallback, start: 0, end: fallback.length });
    }
  }
  return tokens;
}

function resolveNodeLabel(
  nodeId: string,
  graph: DependencyGraph,
  plan?: PlanState | null
) {
  return (
    plan?.entities?.[nodeId]?.label ??
    (graph[nodeId]?.metadata?.label as string | undefined) ??
    graph[nodeId]?.type ??
    "discussion"
  );
}

function buildDraftFromGraph(
  graph: DependencyGraph,
  rootKeys: string[],
  plan?: PlanState | null
) {
  const visited = new Set<string>();
  const ordered: string[] = [];

  const walk = (nodeId: string) => {
    if (visited.has(nodeId)) return;
    const node = graph[nodeId];
    if (!node) return;
    visited.add(nodeId);
    ordered.push(nodeId);
    node.children.forEach((child) => walk(child));
  };

  rootKeys.forEach((root) => walk(root));

  let text = "";
  let cursor = 0;
  const segments: Segment[] = [];
  const segmentNodeMap: Record<string, string> = {};
  let firstBlock = true;

  ordered.forEach((nodeId) => {
    const node = graph[nodeId];
    const block = (node?.text ?? "").trim();
    if (!block) return;
    if (!firstBlock) {
      text += "\n\n";
      cursor += 2;
    }
    const blockStart = cursor;
    const tokens = tokenizeSentencesWithOffsets(block);
    text += block;
    cursor += block.length;
    const label = resolveNodeLabel(nodeId, graph, plan);
    tokens.forEach((token) => {
      const segmentId = createSegmentId();
      segments.push({
        id: segmentId,
        label,
        text: token.text,
        start: blockStart + token.start,
        end: blockStart + token.end,
        reason: `Derived from plan node ${label}`
      });
      segmentNodeMap[segmentId] = nodeId;
    });
    firstBlock = false;
  });

  return { text, segments, segmentNodeMap };
}

function createNodeId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `node-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `node-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
}

function planStateToDepGraph(plan?: PlanState | null): DependencyGraph {
  if (!plan) {
    return {};
  }
  const graph: DependencyGraph = {};
  Object.entries(plan.entities ?? {}).forEach(([nodeId, entity]) => {
    graph[nodeId] = {
      prompt: entity.text ?? "",
      type: entity.type ?? "elaboratedBy",
      text: entity.text ?? "",
      parent: null,
      children: [],
      metadata: {
        ...(entity.metadata ?? {}),
        label: entity.label
      },
      analysis: entity.analysis
    };
  });
  (plan.relationships ?? []).forEach((relationship) => {
    if (graph[relationship.source] && graph[relationship.target]) {
      graph[relationship.source].children.push(relationship.target);
      graph[relationship.target].parent = relationship.source;
    }
  });
  return graph;
}

function depGraphToPlanState(graph: DependencyGraph): PlanState {
  const entities: PlanState["entities"] = {};
  const relationships: PlanRelationship[] = [];
  Object.entries(graph).forEach(([nodeId, node]) => {
    entities[nodeId] = {
      nodeId,
      type: node.type,
      label: (node.metadata?.label as string | undefined) ?? node.type,
      text: node.text ?? node.prompt,
      metadata: node.metadata ?? {},
      analysis: node.analysis
    };
    node.children.forEach((childId) => {
      relationships.push({
        id: `${nodeId}-${childId}`,
        source: nodeId,
        target: childId,
        type: graph[childId]?.type ?? "elaboratedBy",
        metadata: {}
      });
    });
  });
  return { entities, relationships };
}

export default function WorkspacePage() {
  const {
    user,
    taskInfo,
    currentDraft,
    setCurrentDraft,
    loadingDraft,
    savingDraft,
    saveDraft,
    loadDraft,
    logout
  } = useWriting();

  const [draftTitle, setDraftTitle] = useState<string>(
    normalizeDraftTitle(taskInfo?.taskProblem)
  );
  const [draftContent, setDraftContent] = useState<string>("");
  const [segments, setSegments] = useState<Segment[]>([]);
  const [depGraph, setDepGraph] = useState<DependencyGraph>({});
  const [segmentNodeMap, setSegmentNodeMap] = useState<Record<string, string>>({});
  const textSegments = useMemo(
    () => convertSegmentsToTextSegments(segments, segmentNodeMap),
    [segments, segmentNodeMap]
  );
  const [rootKey, setRootKey] = useState<string | null>(null);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [analyzingSegments, setAnalyzingSegments] = useState(false);
  const [graphSyncing, setGraphSyncing] = useState(false);
  const [graphGenerating, setGraphGenerating] = useState(false);
  const [autoAnalyzeQueued, setAutoAnalyzeQueued] = useState(false);
  const [planState, setPlanState] = useState<PlanState | null>(
    currentDraft?.planState ?? null
  );
  const [analyzingPlan, setAnalyzingPlan] = useState(false);
  const [lazyUpdate, setLazyUpdate] = useState(false);
  const [pendingPlanUpdate, setPendingPlanUpdate] = useState(false);
  const [pendingTextSync, setPendingTextSync] = useState(false);
  const [lockMapping, setLockMapping] = useState(true);

  // View state for tab switcher
  const [viewMode, setViewMode] = useState<'priority' | 'mindmap' | 'feedback'>('priority');

  // Edge suggestion panel state
  const [selectedEdgeData, setSelectedEdgeData] = useState<EdgeClickData | null>(null);
  const [edgeCoherenceAnalysis, setEdgeCoherenceAnalysis] = useState<CoherenceAnalysis | null>(null);

  // Node strength panel state
  const [selectedNodeData, setSelectedNodeData] = useState<NodeClickData | null>(null);
  const [nodeStrengthAnalysis, setNodeStrengthAnalysis] = useState<StrengthAnalysis | null>(null);

  // Isolated segment panel state (for FeedbackVis bubbles)
  const [selectedBubbleIndex, setSelectedBubbleIndex] = useState<number | null>(null);
  const [bubbleCohesionAnalysis, setBubbleCohesionAnalysis] = useState<CohesionAnalysis | null>(null);

  const updatedAt = currentDraft?.updatedAt;
  const autosaveRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (currentDraft) {
      setDraftTitle(normalizeDraftTitle(currentDraft.title));
      setDraftContent(currentDraft.content);
      setSegments(currentDraft.segments ?? []);
      setDepGraph(currentDraft.depGraph ?? {});
      setSegmentNodeMap(currentDraft.segmentNodeMap ?? {});
      setRootKey(currentDraft.rootKey ?? null);
      setPlanState(currentDraft.planState ?? null);
      setPendingTextSync(false);
    } else if (taskInfo?.taskProblem) {
      setDraftTitle(normalizeDraftTitle(taskInfo.taskProblem));
      setDraftContent("");
      setSegments([]);
      setDepGraph({});
      setSegmentNodeMap({});
      setRootKey(null);
      setPlanState(null);
      setPendingTextSync(false);
    }
  }, [currentDraft, taskInfo?.taskProblem]);

  useEffect(() => {
    if (planState && Object.keys(planState.entities ?? {}).length > 0) {
      setDepGraph(planStateToDepGraph(planState));
    }
  }, [planState]);

  // Sync Segments to Feedback Store
  useEffect(() => {
    if (segments.length > 0) {
      // 1. Update Essay Store (Sentences)
      const sentences: Sentence[] = segments.map((seg, index) => ({
          id: index,
          content: seg.text || '',
          paragraph: 0 
      }));
      useEssayStore.getState().setEssay(sentences);

      // 2. Update Feedback Store
      const feedbacks: FeedbackItem[] = segments.map((seg, index) => ({
          id: index,
          source: 0,
          provider: "AI Analyzer",
          content: seg.text || '',
          type: segmentLabelToClassification(seg.label),
          actionability: 0.8,
          specificity: 0.8,
          justification: 1,
          sentiment: 0,
          detection: [index],
          sentence_count: 1,
          word_count: (seg.text || '').split(/\s+/).length,
          none: 1,
          length: (seg.text || '').split(/\s+/).length // Add length property for visualization sizing
      }));
      useFeedbackStore.getState().setFeedback(feedbacks);
      
      // Set default visualization settings
      const store = useSharedConfigStore.getState();
      store.setClusterDimension('type');
      store.setColorDimension('type');
      store.setNumericalDimension('length');
    }
  }, [segments]);


  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    return () => {
      if (autosaveRef.current) {
        clearTimeout(autosaveRef.current);
      }
    };
  }, []);

  const queueSave = useCallback(
    (draft: Draft) => {
      if (autosaveRef.current) {
        clearTimeout(autosaveRef.current);
      }
      autosaveRef.current = setTimeout(() => {
        saveDraft(draft).catch((err) =>
          setError(err instanceof Error ? err.message : "Failed to save.")
        );
      }, 1000);
    },
    [saveDraft]
  );

  const updatePlanState = useCallback(
    (plan: PlanState) => {
      setPlanState(plan);
      setCurrentDraft((previous) => {
        if (!previous) return previous;
        return { ...previous, planState: plan };
      });
    },
    [setCurrentDraft]
  );

  const syncPlanState = useCallback(
    (plan: PlanState) => {
      updatePlanState(plan);
      const graph = planStateToDepGraph(plan);
      setDepGraph(graph);
      setPendingPlanUpdate(true);
    },
    [updatePlanState]
  );

  const applyGraphUpdate = useCallback(
    (graph: DependencyGraph, options?: { markPending?: boolean }) => {
      setDepGraph(graph);
      setCurrentDraft((previous) => {
        if (!previous) return previous;
        const nextDraft = { ...previous, depGraph: graph };
        queueSave(nextDraft);
        return nextDraft;
      });
      if (options?.markPending !== false) {
        setPendingPlanUpdate(true);
      }
    },
    [queueSave, setCurrentDraft]
  );


  const handleSegmentFocusChange = useCallback(
    (segmentId: string | null, nodeId?: string | null) => {
      setActiveSegmentId(segmentId);
      if (nodeId) {
        setActiveNodeId(nodeId);
      } else if (segmentId && segmentNodeMap[segmentId]) {
        setActiveNodeId(segmentNodeMap[segmentId]);
      } else {
        setActiveNodeId(null);
      }

      // Sync FeedbackVis bubble highlight via shared zustand store
      const visConfig = useSharedConfigStore.getState();
      if (!segmentId) {
        visConfig.setHoveredItem(null);
        return;
      }
      const segIndex = segments.findIndex(
        (s, i) => (s.id || `segment-${i}`) === segmentId
      );
      visConfig.setHoveredItem(segIndex >= 0 ? segIndex : null);
    },
    [segmentNodeMap, segments]
  );

  const handleNodeSelectFromGraph = useCallback(
    (nodeId: string | null) => {
      setActiveNodeId(nodeId);
      const visConfig = useSharedConfigStore.getState();

      if (!nodeId) {
        setActiveSegmentId(null);
        visConfig.setHoveredItem(null);
        return;
      }
      const entry = Object.entries(segmentNodeMap).find(([, mapped]) => mapped === nodeId);
      const resolvedSegmentId = entry ? entry[0] : null;
      setActiveSegmentId(resolvedSegmentId);

      // Sync FeedbackVis bubble highlight
      if (resolvedSegmentId) {
        const segIndex = segments.findIndex(
          (s, i) => (s.id || `segment-${i}`) === resolvedSegmentId
        );
        visConfig.setHoveredItem(segIndex >= 0 ? segIndex : null);
      } else {
        visConfig.setHoveredItem(null);
      }
    },
    [segmentNodeMap, segments]
  );

  const handleFeedbackBubbleSelect = useCallback(
    (index: number) => {
      // Find the segment that corresponds to this index
      if (segments[index]) {
        const segId = segments[index].id;
        handleSegmentFocusChange(segId);

        // Analyze cohesion for the selected bubble and show panel
        // Use the actual segment ID from the segments array, not a constructed ID
        const segmentText = segments[index].text || '';
        const actualSegmentId = segId || `segment-${index}`;
        const analysis = analyzeSegmentCohesion(
          actualSegmentId,
          segmentText,
          segments,
          index // Pass the index for direct lookup
        );
        setSelectedBubbleIndex(index);
        setBubbleCohesionAnalysis(analysis);

        // Close other panels
        setSelectedEdgeData(null);
        setEdgeCoherenceAnalysis(null);
        setSelectedNodeData(null);
        setNodeStrengthAnalysis(null);
      }
    },
    [segments, handleSegmentFocusChange]
  );

  // Handle edge click to show coherence suggestions
  const handleEdgeClick = useCallback((data: EdgeClickData) => {
    setSelectedEdgeData(data);

    // Analyze coherence and generate suggestions
    const analysis = analyzeCoherence(
      data.sourceText,
      data.targetText,
      data.sourceType,
      data.targetType,
      data.coherenceScore
    );
    setEdgeCoherenceAnalysis(analysis);

    // Highlight the source node in MindMap and sync FeedbackVis bubble
    setActiveNodeId(data.sourceId);
    const visConfig = useSharedConfigStore.getState();
    const sourceNode = depGraph[data.sourceId];
    let resolvedSegmentId: string | null = null;
    if (sourceNode?.metadata?.segmentId) {
      resolvedSegmentId = sourceNode.metadata.segmentId as string;
    } else {
      const entry = Object.entries(segmentNodeMap).find(([, mapped]) => mapped === data.sourceId);
      resolvedSegmentId = entry ? entry[0] : null;
    }
    setActiveSegmentId(resolvedSegmentId);
    if (resolvedSegmentId) {
      const segIndex = segments.findIndex(
        (s, i) => (s.id || `segment-${i}`) === resolvedSegmentId
      );
      visConfig.setHoveredItem(segIndex >= 0 ? segIndex : null);
    } else {
      visConfig.setHoveredItem(null);
    }
  }, [depGraph, segmentNodeMap, segments]);

  const handleCloseEdgeSuggestionPanel = useCallback(() => {
    setSelectedEdgeData(null);
    setEdgeCoherenceAnalysis(null);
  }, []);

  // Handle node content click to show strength panel
  const handleNodeContentClick = useCallback((data: NodeClickData) => {
    setSelectedNodeData(data);
    setActiveNodeId(data.nodeId);

    // Find corresponding segment from depGraph node's metadata or segmentNodeMap
    const node = depGraph[data.nodeId];
    let resolvedSegmentId: string | null = null;
    if (node?.metadata?.segmentId) {
      resolvedSegmentId = node.metadata.segmentId as string;
    } else {
      const entry = Object.entries(segmentNodeMap).find(([, mapped]) => mapped === data.nodeId);
      resolvedSegmentId = entry ? entry[0] : null;
    }
    setActiveSegmentId(resolvedSegmentId);

    // Sync FeedbackVis bubble highlight
    const visConfig = useSharedConfigStore.getState();
    if (resolvedSegmentId) {
      const segIndex = segments.findIndex(
        (s, i) => (s.id || `segment-${i}`) === resolvedSegmentId
      );
      visConfig.setHoveredItem(segIndex >= 0 ? segIndex : null);
    } else {
      visConfig.setHoveredItem(null);
    }

    // Analyze strength using child-aware analysis
    const analysis = analyzeStrengthWithChildren(
      data.nodeId,
      data.nodeText,
      data.nodeType,
      depGraph
    );
    setNodeStrengthAnalysis(analysis);
    // Close edge panel if open
    setSelectedEdgeData(null);
    setEdgeCoherenceAnalysis(null);
  }, [depGraph, segmentNodeMap, segments]);

  const handleCloseNodeStrengthPanel = useCallback(() => {
    setSelectedNodeData(null);
    setNodeStrengthAnalysis(null);
  }, []);

  // Handle closing the isolated segment (bubble) panel
  const handleCloseIsolatedSegmentPanel = useCallback(() => {
    setSelectedBubbleIndex(null);
    setBubbleCohesionAnalysis(null);
  }, []);

  // ── Revision Priority: merge MindMap + BubbleGraph signals into one list ─
  const priorityItems = useMemo<PriorityItem[]>(
    () => buildRevisionPriority(depGraph, segments),
    [depGraph, segments]
  );

  // Jump from a PriorityItem to the relevant view.
  // Each click handler we delegate to (handleNodeContentClick / handleEdgeClick /
  // handleFeedbackBubbleSelect) already performs full three-way sync across
  // the editor, the MindMap, and the FeedbackVis (hoveredItem).
  const handlePriorityJump = useCallback(
    (item: PriorityItem) => {
      if (item.source === 'segment_cohesion') {
        setViewMode('feedback');
        if (typeof item.segmentIndex === 'number') {
          setTimeout(() => handleFeedbackBubbleSelect(item.segmentIndex!), 0);
        }
        return;
      }

      if (item.source === 'node_strength' && item.nodeId) {
        setViewMode('mindmap');
        const node = depGraph[item.nodeId];
        if (!node) return;
        const nodeType = (node.type as ArgumentClassification) || 'discussion';
        const nodeText = node.text || node.prompt || '';
        setTimeout(() => {
          handleNodeContentClick({
            nodeId: item.nodeId!,
            nodeText,
            nodeType,
          });
        }, 0);
        return;
      }

      if (item.source === 'edge_coherence' && item.nodeId && item.targetNodeId) {
        setViewMode('mindmap');
        const sourceNode = depGraph[item.nodeId];
        const targetNode = depGraph[item.targetNodeId];
        if (!sourceNode || !targetNode) return;
        const edgeData: EdgeClickData = {
          edgeId: `${item.nodeId}-${item.targetNodeId}`,
          sourceId: item.nodeId,
          targetId: item.targetNodeId,
          sourceText: sourceNode.text || sourceNode.prompt || '',
          targetText: targetNode.text || targetNode.prompt || '',
          sourceType: (sourceNode.type as ArgumentClassification) || 'discussion',
          targetType: (targetNode.type as ArgumentClassification) || 'discussion',
          coherenceScore: item.coherenceScore ?? 0.5,
        };
        setTimeout(() => handleEdgeClick(edgeData), 0);
      }
    },
    [depGraph, handleFeedbackBubbleSelect, handleNodeContentClick, handleEdgeClick]
  );

  // Handle updating segment text from isolated segment panel
  const handleUpdateSegmentText = useCallback((segmentId: string, newText: string) => {
    // Extract index from segmentId (format: "segment-N" or UUID)
    let index: number;
    const indexMatch = segmentId.match(/segment-(\d+)/);
    if (indexMatch) {
      index = parseInt(indexMatch[1], 10);
    } else {
      // Try to find by actual segment ID
      index = segments.findIndex(s => s.id === segmentId);
    }

    if (index === -1 || !segments[index]) return;

    // Update the segment
    const updatedSegments = [...segments];
    updatedSegments[index] = {
      ...updatedSegments[index],
      text: newText
    };
    setSegments(updatedSegments);

    // Also update the draft content by replacing the segment text
    // (Note: This is a simplified approach - in a real implementation,
    // you would need to properly track offsets)
    if (currentDraft) {
      const next = {
        ...currentDraft,
        segments: updatedSegments,
        updatedAt: new Date().toISOString()
      };
      setCurrentDraft(next);
      queueSave(next);
    }

    // Re-analyze cohesion with updated segments
    const analysis = analyzeSegmentCohesion(
      segmentId,
      newText,
      updatedSegments,
      index // Pass index for direct lookup
    );
    setBubbleCohesionAnalysis(analysis);

    setFeedback("Segment text updated. Cohesion recalculated.");
  }, [segments, currentDraft, setCurrentDraft, queueSave]);

  // Handle updating node text from strength panel
  const handleUpdateNodeText = useCallback((nodeId: string, newText: string) => {
    if (!depGraph[nodeId]) return;

    // Update the graph with new text
    const updatedNode = {
      ...depGraph[nodeId],
      text: newText,
      prompt: newText
    };
    const nextGraph = { ...depGraph, [nodeId]: updatedNode };

    applyGraphUpdate(nextGraph);

    // Update the selectedNodeData with new text and re-analyze strength
    setSelectedNodeData(prev => {
      if (!prev) return null;
      const updated = { ...prev, nodeText: newText };
      // Re-analyze strength with new text
      const analysis = analyzeStrength(newText, prev.nodeType);
      setNodeStrengthAnalysis(analysis);
      return updated;
    });

    setFeedback("Node text updated successfully!");
  }, [depGraph, applyGraphUpdate]);

  // Handle inserting transition word into node text
  const handleInsertTransition = useCallback((nodeId: string, newText: string) => {
    if (!depGraph[nodeId]) return;

    // Update the graph with new text
    const updatedNode = {
      ...depGraph[nodeId],
      text: newText,
      prompt: newText
    };
    const nextGraph = { ...depGraph, [nodeId]: updatedNode };

    applyGraphUpdate(nextGraph);

    // Close the panel and show feedback
    setSelectedEdgeData(null);
    setEdgeCoherenceAnalysis(null);
    setFeedback("Transition word inserted. Coherence improved!");
  }, [depGraph, applyGraphUpdate]);

  const runWithFeedback = async <T,>(
    actionKey: string,
    action: () => Promise<T>,
    onSuccess: (value: T) => void,
    successMessage?: string
  ) => {
    setBusyAction(actionKey);
    setError(null);
    try {
      const result = await action();
      onSuccess(result);
      if (successMessage) {
        setFeedback(successMessage);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Assistant request failed.";
      setError(message);
    } finally {
      setBusyAction(null);
    }
  };

  const addSuggestion = (
    type: SuggestionType,
    text: string,
    sourcePrompt?: string,
    metadata?: Record<string, unknown>
  ) => {
    const entry: Suggestion = {
      id: createSuggestionId(),
      type,
      text,
      sourcePrompt,
      createdAt: new Date().toISOString(),
      metadata
    };
    setSuggestions((previous) => [entry, ...previous]);
    setFeedback("Suggestion added to the tray.");
  };

  const handleInsertSuggestion = (suggestion: Suggestion) => {
    setDraftContent((previous) => {
      const trimmed = previous.trim();
      const insertion = suggestion.text.trim();
    const prepared = (trimmed.length > 0 ? `${trimmed}\n\n${insertion}` : insertion).replace(
      /\n{3,}/g,
      "\n\n"
    );
    if (currentDraft) {
        const next = {
          ...currentDraft,
          content: prepared,
          segments: [],
          segmentNodeMap: {},
          updatedAt: new Date().toISOString()
        };
        setCurrentDraft(next);
        queueSave(next);
      }
      setSegments([]);
    setSegmentNodeMap({});
    setActiveSegmentId(null);
    setActiveNodeId(null);
    setPendingTextSync(true);
    return prepared;
  });
};

  const handleRemoveSuggestion = (id: string) => {
    setSuggestions((previous) => previous.filter((item) => item.id !== id));
  };

  const handleClearSuggestions = () => {
    setSuggestions([]);
  };

  const handleSaveDraft = useCallback(async () => {
    if (!currentDraft) return;
    try {
      await saveDraft({ ...currentDraft, title: normalizeDraftTitle(draftTitle) });
      setFeedback("Draft saved to VISAR.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save.";
      setError(message);
    }
  }, [currentDraft, draftTitle, saveDraft]);

  const handleLoadDraft = async () => {
    if (!user) {
      setError("Sign in to load your draft.");
      return;
    }
    try {
      const draft = await loadDraft();
      if (draft) {
        setDraftTitle(normalizeDraftTitle(draft.title));
        setDraftContent(draft.content);
        setSegments(draft.segments ?? []);
        setDepGraph(draft.depGraph ?? {});
        setSegmentNodeMap(draft.segmentNodeMap ?? {});
        setRootKey(draft.rootKey ?? null);
        setPendingTextSync(false);
        setFeedback("Latest draft loaded.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load.";
      setError(message);
    }
  };

  const handleTitleChange = (value: string) => {
    setDraftTitle(value);
    if (currentDraft) {
      const next = { ...currentDraft, title: normalizeDraftTitle(value) };
      setCurrentDraft(next);
      queueSave(next);
    }
  };

  const handleContentChange = (value: string) => {
    setDraftContent(value);
    setSegments([]);
    setSegmentNodeMap({});
    setActiveSegmentId(null);
    setActiveNodeId(null);
    if (currentDraft) {
      const next = {
        ...currentDraft,
        content: value,
        segments: [],
        segmentNodeMap: {},
        updatedAt: new Date().toISOString()
      };
      setCurrentDraft(next);
      queueSave(next);
    }
    setPendingTextSync(true);
  };

  // Forward-ref to handleSuggestGraph so that handleAnalyzeSegments (defined
  // before it) can call it without creating a cyclic dependency.
  const handleSuggestGraphRef = useRef<((segs?: Segment[]) => Promise<void>) | null>(null);

  const handleAnalyzeSegments = useCallback(async () => {
    if (!draftContent.trim()) {
      setError("Please enter text before running analysis.");
      return;
    }
    setError(null);
    setAnalyzingSegments(true);
    try {
      const result = await analyzeSegments({ text: draftContent, maxSegments: 100 });
      setSegments(result);
      if (currentDraft) {
        const next = { ...currentDraft, segments: result };
        setCurrentDraft(next);
        queueSave(next);
      }
      setError(null);
      setFeedback("Text annotated. Building mind map…");
      // Auto-sync the mind map immediately after analysis succeeds. We pass
      // `result` directly because `segments` state hasn't propagated yet.
      handleSuggestGraphRef.current?.(result).catch((err) => {
        console.error('Auto-sync after analyze failed:', err);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to analyze text.");
    } finally {
      setAnalyzingSegments(false);
      setAutoAnalyzeQueued(false);
    }
  }, [currentDraft, draftContent, queueSave, setCurrentDraft]);

  useEffect(() => {
    if (!autoAnalyzeQueued || analyzingSegments) return;
    const timer = setTimeout(() => {
      handleAnalyzeSegments();
    }, 1200);
    return () => clearTimeout(timer);
  }, [autoAnalyzeQueued, analyzingSegments, handleAnalyzeSegments]);


  const handleSuggestGraph = useCallback(async (segmentsOverride?: Segment[]) => {
    const effectiveSegments = segmentsOverride ?? segments;
    if (lockMapping && depGraph && Object.keys(depGraph).length > 0 && Object.keys(segmentNodeMap).length > 0) {
      setFeedback("Mapping locked: using existing mind map.");
      setPendingTextSync(false);
      return;
    }
    if (effectiveSegments.length === 0) {
      setError("Run the analyzer to produce segments first.");
      return;
    }
    const payloadSegments = prepareSegmentsForPlanning(draftContent, effectiveSegments);
    setGraphSyncing(true);
    try {
      if (user && currentDraft) {
        const result = await syncPlanFromText({
          username: user.username,
          sessionId: currentDraft.sessionId,
          text: draftContent,
          segments: payloadSegments,
          forceReparse: !lockMapping
        });
        const graphFromPlan = planStateToDepGraph(result.plan);
        syncPlanState(result.plan);
        setSegmentNodeMap(result.segmentNodeMap ?? {});
        setRootKey(result.rootKey ?? null);
        const next = {
          ...currentDraft,
          depGraph: graphFromPlan,
          segmentNodeMap: result.segmentNodeMap ?? {},
          rootKey: result.rootKey ?? null
        };
        setCurrentDraft(next);
        queueSave(next);
        setPendingTextSync(false);
        setFeedback("Mind map synced with text.");
      } else {
        const result = await suggestGraphFromText({ text: draftContent, segments: payloadSegments });
        setDepGraph(result.depGraph);
        setSegmentNodeMap(result.segmentNodeMap ?? {});
        setRootKey(result.rootKey);
        setPendingTextSync(false);
        setFeedback("Mind map synced with text.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to suggest a graph.");
    } finally {
      setGraphSyncing(false);
    }
  }, [currentDraft, depGraph, draftContent, lockMapping, queueSave, segmentNodeMap, segments, setCurrentDraft, syncPlanState, user]);

  // Keep the forward-ref in sync so handleAnalyzeSegments can trigger auto-sync.
  useEffect(() => {
    handleSuggestGraphRef.current = handleSuggestGraph;
  }, [handleSuggestGraph]);

  useEffect(() => {
    if (!lazyUpdate || !pendingTextSync) return;
    if (analyzingSegments || graphSyncing) return;
    if (segments.length === 0) return;
    handleSuggestGraph();
  }, [
    analyzingSegments,
    graphSyncing,
    handleSuggestGraph,
    lazyUpdate,
    pendingTextSync,
    segments
  ]);

  const handleGraphChange = useCallback(
    (graph: DependencyGraph) => {
      applyGraphUpdate(graph);
    },
    [applyGraphUpdate]
  );

  const handleAddNode = useCallback(
    (parentId?: string | null) => {
      const newId = createNodeId();
      const parent = parentId ? depGraph[parentId] : null;
      const type = parent ? "elaboratedBy" : "root";
      const label = parent?.metadata?.label ?? type;
      const newNode: DependencyGraph[string] = {
        prompt: "New idea",
        type,
        text: "New idea",
        parent: parentId ?? null,
        children: [],
        metadata: {
          ...(parent?.metadata ?? {}),
          label,
          position: parent?.metadata?.position
            ? {
                x: (parent.metadata.position as { x: number; y: number }).x + 60,
                y:
                  (parent.metadata.position as { x: number; y: number }).y +
                  80
              }
            : undefined
        }
      };
      const nextGraph: DependencyGraph = { ...depGraph, [newId]: newNode };
      if (parentId && parent) {
        nextGraph[parentId] = {
          ...parent,
          children: [...parent.children, newId]
        };
      }
      applyGraphUpdate(nextGraph);
    },
    [applyGraphUpdate, depGraph]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (!depGraph[nodeId]) return;
      const nextGraph: DependencyGraph = {};
      Object.entries(depGraph).forEach(([id, node]) => {
        if (id === nodeId) {
          return;
        }
        const newChildren = node.children.filter((child) => child !== nodeId);
        const newNode = {
          ...node,
          children: newChildren,
          parent: node.parent === nodeId ? null : node.parent
        };
        nextGraph[id] = newNode;
      });
      applyGraphUpdate(nextGraph);
    },
    [applyGraphUpdate, depGraph]
  );

  const handleCommitPlanFromGraph = useCallback(async () => {
    if (!user || !currentDraft) {
      setError("Sign in to sync the plan.");
      return;
    }
    setGraphSyncing(true);
    try {
      const planPayload = depGraphToPlanState(depGraph);
      const updatedPlan = await syncPlanFromGraph({
        username: user.username,
        sessionId: currentDraft.sessionId,
        entities: planPayload.entities,
        relationships: planPayload.relationships
      });
      syncPlanState(updatedPlan);
      setFeedback("Plan saved.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save plan.";
      setError(message);
    } finally {
      setGraphSyncing(false);
    }
  }, [currentDraft, depGraph, syncPlanState, user]);

  const handleGenerateFromGraph = useCallback(async () => {
    if (!depGraph || Object.keys(depGraph).length === 0) {
      setError("Cannot generate text from an empty graph.");
      return;
    }
    const roots = rootKey
      ? [rootKey]
      : Object.keys(depGraph).filter((key) => depGraph[key].type === "root");
    if (roots.length === 0) {
      setError("Graph must contain at least one root node.");
      return;
    }
    setGraphGenerating(true);
    try {
      const result = await generateFromDepGraph({
        dependencyGraph: depGraph,
        rootKeys: roots
      });
      const nextGraph = result.depGraph ?? depGraph;
      setDepGraph(nextGraph);
      const { text: mergedText, segments: planSegments, segmentNodeMap: planSegmentMap } =
        buildDraftFromGraph(nextGraph, roots, planState);
      setDraftContent(mergedText);
      setSegments(planSegments);
      setSegmentNodeMap(planSegmentMap);
      if (currentDraft) {
        const next = {
          ...currentDraft,
          depGraph: nextGraph,
          content: mergedText,
          segments: planSegments,
          segmentNodeMap: planSegmentMap
        };
        setCurrentDraft(next);
        queueSave(next);
      }
      setPendingTextSync(false);
      if (user && currentDraft) {
        const planPayload = depGraphToPlanState(nextGraph);
        const updatedPlan = await syncPlanFromGraph({
          username: user.username,
          sessionId: currentDraft.sessionId,
          entities: planPayload.entities,
          relationships: planPayload.relationships
        });
        syncPlanState(updatedPlan);
      }
      setPendingPlanUpdate(false);
      setFeedback("Draft rebuilt from graph.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Graph to text failed.");
    } finally {
      setGraphGenerating(false);
    }
  }, [currentDraft, depGraph, planState, queueSave, rootKey, setCurrentDraft, syncPlanState, user]);

  const handleAnalyzePlan = useCallback(async () => {
    if (!user || !currentDraft) {
      setError("Sign in to analyze the plan.");
      return;
    }
    setAnalyzingPlan(true);
    try {
      const result = await analyzePlan({
        username: user.username,
        sessionId: currentDraft.sessionId
      });
      syncPlanState(result.plan);
      setFeedback("Plan analyzed.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to analyze the plan.";
      setError(message);
    } finally {
      setAnalyzingPlan(false);
    }
  }, [currentDraft, syncPlanState, user]);

  useEffect(() => {
    if (lazyUpdate && pendingPlanUpdate && !graphGenerating) {
      handleGenerateFromGraph();
    }
  }, [handleGenerateFromGraph, graphGenerating, lazyUpdate, pendingPlanUpdate]);

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <AuthPanel />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">VISAR Writing Studio</h1>
            <p className="mt-1 text-sm text-slate-500">
              Signed in as <span className="font-medium">{user.username}</span>
              {taskInfo?.taskProblem ? ` - Task: ${taskInfo.taskProblem}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-500">
            {savingDraft ? (
              <span>Saving draft...</span>
            ) : loadingDraft ? (
              <span>Loading draft...</span>
            ) : (
              updatedAt && <span>Last saved {new Date(updatedAt).toLocaleString()}</span>
            )}
            <button
              type="button"
              onClick={() => logout()}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </header>

        {(feedback || error) && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              error
                ? "border-rose-200 bg-rose-50 text-rose-600"
              : "border-emerald-200 bg-emerald-50 text-emerald-600"
            }`}
          >
            {error ?? feedback}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={lazyUpdate}
              onChange={(event) => setLazyUpdate(event.target.checked)}
            />
            Lazy update (auto rebuild draft when plan changes)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={lockMapping}
              onChange={(event) => setLockMapping(event.target.checked)}
            />
            Lock mapping (avoid re-parsing text)
          </label>
          <div className="flex flex-col items-end gap-1 text-xs">
            {pendingPlanUpdate ? (
              lazyUpdate ? (
                <span className="text-emerald-600">Plan updated. Syncing draft…</span>
              ) : (
                <span className="text-amber-600">
                  Plan updated – click “Build text from map” to refresh the draft.
                </span>
              )
            ) : (
              <span className="text-slate-500">Plan and draft are in sync.</span>
            )}
            {pendingTextSync ? (
              lazyUpdate ? (
                <span className="text-indigo-600">Text updated. Syncing mind map…</span>
              ) : (
                <span className="text-amber-600">
                  Text updated – click “Sync to mind map” to refresh the plan.
                </span>
              )
            ) : (
              <span className="text-slate-500">Text and mind map are aligned.</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          {/* Left Column: Editor */}
          <div className="flex flex-col gap-6">
            <DraftEditor
              title={draftTitle}
              onTitleChange={handleTitleChange}
              content={draftContent}
              onContentChange={handleContentChange}
              segments={textSegments}
              selectedSegmentId={activeSegmentId}
              hoveredSegmentId={hoveredSegmentId}
              onSegmentClick={(id) => handleSegmentFocusChange(id)}
              onSegmentHover={setHoveredSegmentId}
              onAnalyzeSegments={handleAnalyzeSegments}
              analyzing={analyzingSegments}
              onSave={handleSaveDraft}
              onLoadLatest={handleLoadDraft}
              saving={savingDraft}
              loading={loadingDraft}
              updatedAt={updatedAt}
            />
            
            {/* Tools Panel */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-4">
               <AssistantTools
                draftContent={draftContent}
                busyAction={busyAction}
                onTopicSentence={(argument) =>
                  runWithFeedback(
                    "topic",
                    () => fetchTopicSentence(argument),
                    (text) => addSuggestion("topicSentence", text, argument),
                    "Topic sentence ready."
                  )
                }
                onSupportingArgument={({ evidence, context }) =>
                  runWithFeedback(
                    "support",
                    () => fetchSupportingArgument(evidence, context),
                    (text) =>
                      addSuggestion(
                        "supportingArgument",
                        text,
                        `${evidence} - ${context}`
                      ),
                    "Supporting argument generated."
                  )
                }
                onCounterArgument={({ counter, context }) =>
                  runWithFeedback(
                    "counter",
                    () => fetchCounterArgument(counter, context),
                    (text) =>
                      addSuggestion("counterArgument", text, `${counter} vs ${context}`),
                    "Counterargument generated."
                  )
                }
                onElaboration={({ point, context }) =>
                  runWithFeedback(
                    "elaboration",
                    () => fetchElaboration(point, context),
                    (text) => addSuggestion("elaboration", text, `${point} - ${context}`),
                    "Elaboration drafted."
                  )
                }
                onKeywords={(argument) =>
                  runWithFeedback(
                    "keywords",
                    () => fetchKeywords(argument),
                    (keywords) => {
                      keywords.forEach((keyword) =>
                        addSuggestion("keyword", keyword, argument)
                      );
                    },
                    "Keyword ideas ready."
                  )
                }
                onWeaknesses={() =>
                  runWithFeedback(
                    "weaknesses",
                    () => fetchWeaknesses(draftContent),
                    (weaknesses) => {
                      weaknesses.forEach((item) =>
                        addSuggestion("weakness", item, "Draft analysis")
                      );
                    },
                    "Weakness review complete."
                  )
                }
                onCompletion={(prompt) =>
                  runWithFeedback(
                    "completion",
                    () => fetchCompletion(prompt),
                    (text) => addSuggestion("completion", text, prompt),
                    "Completion generated."
                  )
                }
                onRewrite={({ mode, text, instruction, weaknesses }) =>
                  runWithFeedback(
                    "rewrite",
                    () =>
                      rewriteSentence({
                        mode,
                        curSent: text,
                        basePrompt: instruction,
                        furInstruction: instruction,
                        weaknesses
                      }),
                    (candidates) => {
                      candidates.forEach((candidate) =>
                        addSuggestion(
                          "rewrite",
                          candidate,
                          `${mode}${instruction ? ` -> ${instruction}` : ""}`
                        )
                      );
                    },
                    "Rewrite candidates ready."
                  )
                }
              />
              <div className="mt-6 border-t pt-4">
                <SuggestionList
                  suggestions={suggestions}
                  onInsert={handleInsertSuggestion}
                  onRemove={handleRemoveSuggestion}
                  onClear={handleClearSuggestions}
                  onPostInsert={() => undefined}
                />
              </div>
            </div>
          </div>

          {/* Right Column: Visualization (Mind Map / Feedback) */}
          <div className="sticky top-6 flex flex-col h-[calc(100vh-3rem)] rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b bg-gray-50 flex justify-between items-center">
              <div className="flex gap-4">
                <button
                  onClick={() => setViewMode('priority')}
                  className={`pb-1 px-1 flex items-center gap-1 ${viewMode === 'priority' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
                >
                  Revision Priority
                  {priorityItems.length > 0 && (
                    <span className="ml-1 text-[10px] font-semibold bg-red-500 text-white rounded-full px-1.5 py-0.5 leading-none">
                      {priorityItems.length}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setViewMode('mindmap')}
                  className={`pb-1 px-1 ${viewMode === 'mindmap' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
                >
                  Argument Mind Map
                </button>
                <button
                  onClick={() => setViewMode('feedback')}
                  className={`pb-1 px-1 ${viewMode === 'feedback' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-600'}`}
                >
                  Feedback Overview
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleSuggestGraph()}
                  disabled={graphSyncing || viewMode !== 'mindmap'}
                  className="px-3 py-1.5 bg-white border rounded text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  {graphSyncing ? 'Syncing...' : 'Sync Map'}
                </button>
              </div>
            </div>
            <div className="flex-1 relative bg-gray-50">
              {viewMode === 'priority' ? (
                <RevisionPriorityPanel
                  items={priorityItems}
                  onJumpToItem={handlePriorityJump}
                />
              ) : viewMode === 'mindmap' ? (
                <MindMapGraph
                  graph={depGraph}
                  activeNodeId={activeNodeId}
                  onNodeSelect={handleNodeSelectFromGraph}
                  onEdgeClick={handleEdgeClick}
                  onNodeContentClick={handleNodeContentClick}
                />
              ) : (
                <FeedbackVis onBubbleSelect={handleFeedbackBubbleSelect} />
              )}
            </div>
          </div>
        </div>

        {/* Edge Suggestion Panel - appears when edge is clicked */}
        {selectedEdgeData && (
          <EdgeSuggestionPanel
            analysis={edgeCoherenceAnalysis}
            sourceText={selectedEdgeData.sourceText}
            targetText={selectedEdgeData.targetText}
            sourceType={selectedEdgeData.sourceType}
            targetType={selectedEdgeData.targetType}
            sourceNodeId={selectedEdgeData.sourceId}
            onClose={handleCloseEdgeSuggestionPanel}
            onInsertTransition={handleInsertTransition}
          />
        )}

        {/* Node Strength Panel - appears when node is clicked */}
        {selectedNodeData && (
          <NodeStrengthPanel
            analysis={nodeStrengthAnalysis}
            nodeId={selectedNodeData.nodeId}
            nodeText={selectedNodeData.nodeText}
            nodeType={selectedNodeData.nodeType}
            onClose={handleCloseNodeStrengthPanel}
            onUpdateText={handleUpdateNodeText}
          />
        )}

        {/* Isolated Segment Panel - appears when FeedbackVis bubble is clicked */}
        {selectedBubbleIndex !== null && segments[selectedBubbleIndex] && (
          <IsolatedSegmentPanel
            analysis={bubbleCohesionAnalysis}
            segmentId={segments[selectedBubbleIndex].id || `segment-${selectedBubbleIndex}`}
            segmentText={segments[selectedBubbleIndex].text || ''}
            segmentIndex={selectedBubbleIndex}
            onClose={handleCloseIsolatedSegmentPanel}
            onUpdateText={handleUpdateSegmentText}
          />
        )}

        {/* Hidden original containers to maintain structure if needed, but replaced above */}
        <div className="hidden">
           {/* Assistant Tools is already rendered in the left column now */}
        </div>
      </div>
    </main>
  );
}
