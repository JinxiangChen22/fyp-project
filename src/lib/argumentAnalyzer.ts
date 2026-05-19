/**
 * Argument Analyzer - Core AI Analysis Module
 * Based on VISAR paper's chain-of-thought approach
 * 
 * This module handles:
 * 1. Text segmentation
 * 2. AI-powered classification
 * 3. Hierarchical structure detection
 */

import { DependencyGraph, DependencyNode } from './types';

// ============================================================================
// Types
// ============================================================================

export type ClassificationType =
  | 'main_argument'      // 主要论点 - 紫色
  | 'conclusion'         // 结论 - 棕色
  | 'key_point'          // 关键点 - 蓝色
  | 'supporting_evidence'// 支持证据 - 绿色
  | 'discussion'         // 讨论点 - 黄色
  | 'counter_argument'   // 反对论点 - 橙色
  | 'counter_evidence'   // 反对证据 - 红色
  | 'draft';             // 草稿点 - 灰色

export interface ClassificationColors {
  bg: string;
  border: string;
  text: string;
  highlight: string;
}

export const CLASSIFICATION_STYLES: Record<ClassificationType, ClassificationColors> = {
  main_argument: {
    bg: 'rgba(147, 51, 234, 0.15)',
    border: '#9333ea',
    text: '#7c3aed',
    highlight: 'rgba(147, 51, 234, 0.3)'
  },
  conclusion: {
    bg: 'rgba(146, 64, 14, 0.15)',
    border: '#92400E',
    text: '#78350F',
    highlight: 'rgba(146, 64, 14, 0.3)'
  },
  key_point: {
    bg: 'rgba(59, 130, 246, 0.15)',
    border: '#3b82f6',
    text: '#2563eb',
    highlight: 'rgba(59, 130, 246, 0.3)'
  },
  supporting_evidence: {
    bg: 'rgba(34, 197, 94, 0.15)',
    border: '#22c55e',
    text: '#16a34a',
    highlight: 'rgba(34, 197, 94, 0.3)'
  },
  discussion: {
    bg: 'rgba(234, 179, 8, 0.15)',
    border: '#eab308',
    text: '#ca8a04',
    highlight: 'rgba(234, 179, 8, 0.3)'
  },
  counter_argument: {
    bg: 'rgba(249, 115, 22, 0.15)',
    border: '#f97316',
    text: '#ea580c',
    highlight: 'rgba(249, 115, 22, 0.3)'
  },
  counter_evidence: {
    bg: 'rgba(239, 68, 68, 0.15)',
    border: '#ef4444',
    text: '#dc2626',
    highlight: 'rgba(239, 68, 68, 0.3)'
  },
  draft: {
    bg: 'rgba(156, 163, 175, 0.15)',
    border: '#9ca3af',
    text: '#6b7280',
    highlight: 'rgba(156, 163, 175, 0.3)'
  }
};

export const CLASSIFICATION_LABELS: Record<ClassificationType, string> = {
  main_argument: 'Main Argument',
  conclusion: 'Conclusion',
  key_point: 'Key Point',
  supporting_evidence: 'Supporting Evidence',
  discussion: 'Discussion',
  counter_argument: 'Counter Argument',
  counter_evidence: 'Counter Evidence',
  draft: 'Draft Point'
};

// Analyzed text segment
export interface AnalyzedSegment {
  id: string;
  text: string;
  startOffset: number;
  endOffset: number;
  classification: ClassificationType;
  confidence: number;
  summary: string;
  parentSegmentId: string | null;
  relationType: RelationType | null;
  nodeId: string | null; // Linked mind map node
  layer?: number;        // Layout layer (0=root, 1=L1, etc)
  verticalIndex?: number; // Vertical order index
}

// Relation types between segments/nodes
export type RelationType = 
  | 'supports'    // Key point supports main argument
  | 'evidences'   // Evidence supports a point
  | 'counters'    // Counter argument opposes
  | 'refutes'     // Counter evidence refutes
  | 'elaborates'  // Discussion elaborates
  | 'synthesizes'; // Combines multiple points

// Mind map node
export interface MindMapNode {
  id: string;
  classification: ClassificationType;
  content: string;
  summary: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId: string | null;
  childIds: string[];
  segmentIds: string[];
  collapsed: boolean;
  depth: number;
}

// Connection between nodes
export interface NodeConnection {
  id: string;
  sourceId: string;
  targetId: string;
  relationType: RelationType;
  coherenceStrength: number;  // 0-1, strength of coherence between nodes
}

// Complete analysis result
export interface AnalysisState {
  segments: AnalyzedSegment[];
  nodes: Record<string, MindMapNode>;
  connections: NodeConnection[];
  rootNodeId: string | null;
  // Bidirectional maps
  segmentToNode: Record<string, string>;
  nodeToSegments: Record<string, string[]>;
}

// ============================================================================
// ID Generators
// ============================================================================

let segmentCounter = 0;
let nodeCounter = 0;

export function generateSegmentId(): string {
  return `seg_${Date.now()}_${++segmentCounter}`;
}

export function generateNodeId(): string {
  return `node_${Date.now()}_${++nodeCounter}`;
}

export function generateConnectionId(): string {
  return `conn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// ============================================================================
// Text Parsing
// ============================================================================

/**
 * Split text into sentences
 */
export function parseIntoSentences(text: string): string[] {
  if (!text.trim()) return [];
  
  // Match sentences ending with . ! ? or end of text
  const regex = /[^.!?]*[.!?]+(?:\s|$)|[^.!?]+$/g;
  const matches = text.match(regex);
  
  if (!matches) return [text.trim()].filter(Boolean);
  
  return matches
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

/**
 * Split text into paragraphs
 */
export function parseIntoParagraphs(text: string): string[] {
  if (!text.trim()) return [];
  
  return text
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(p => p.length > 0);
}

/**
 * Calculate offsets for each segment in original text
 */
export function calculateOffsets(
  fullText: string,
  segments: string[]
): Array<{ text: string; start: number; end: number }> {
  const results: Array<{ text: string; start: number; end: number }> = [];
  let searchStart = 0;
  
  for (const segment of segments) {
    const index = fullText.indexOf(segment, searchStart);
    if (index !== -1) {
      results.push({
        text: segment,
        start: index,
        end: index + segment.length
      });
      searchStart = index + segment.length;
    }
  }
  
  return results;
}

// ============================================================================
// AI Classification Prompts
// ============================================================================

const SYSTEM_PROMPT = `You are an expert in argumentative writing analysis. Analyze text segments and classify them according to their argumentative function.

## Classification Categories:

1. **main_argument** (主要论点)
   - The core thesis or central claim of the text
   - The primary position the author wants to establish
   - Usually appears early or is built towards

2. **key_point** (关键点)
   - Important statements that directly support the main argument
   - Sub-claims that strengthen the central thesis
   - Often introduces a new aspect of the argument

3. **supporting_evidence** (支持证据)
   - Facts, statistics, research findings
   - Expert opinions or citations
   - Concrete examples that prove a point
   - Data that validates claims

4. **discussion** (讨论点)
   - Exploration and elaboration of ideas
   - Connections between different concepts
   - Analysis and interpretation
   - Synthesis of multiple viewpoints

5. **counter_argument** (反对论点)
   - Opposing viewpoints or alternative perspectives
   - Challenges to the main argument
   - Acknowledgment of different positions
   - "However", "On the other hand" indicators

6. **counter_evidence** (反对证据)
   - Facts or data that oppose the main claims
   - Evidence supporting counter arguments
   - Information that challenges the thesis

7. **draft** (草稿点)
   - Incomplete or underdeveloped thoughts
   - Preliminary ideas needing expansion
   - Content requiring revision

## Layout Instructions:
To assist in visualizing the argument map, please also determine:
- **mindmap_layer**: The hierarchical depth (0 for main argument, 1 for key points, 2 for evidence/discussion).
- **mindmap_vertical_index**: An integer (0, 1, 2...) representing the vertical display order. Ensure nodes are spaced out logically (e.g. if Layer 1 has 3 nodes, they should have distinct vertical indices like 0, 1, 2).

## Output Format:
Respond with a JSON object containing the analysis results.`;

function createBatchAnalysisPrompt(segments: string[], context: string): string {
  return `Analyze the following argumentative text. The full context is provided, followed by specific segments to classify.

## Full Text Context:
${context}

## Segments to Analyze:
${segments.map((s, i) => `[${i}] "${s}"`).join('\n')}

## Task:
For each segment, determine:
1. Its argumentative classification
2. Confidence level (0.0-1.0)
3. A brief summary (max 15 words)
4. Which segment it relates to (parentIndex) and how (relationType)
5. Layout hints (mindmap_layer, mindmap_vertical_index)

## Response Format (JSON):
{
  "analysis": [
    {
      "index": 0,
      "classification": "main_argument|key_point|supporting_evidence|discussion|counter_argument|counter_evidence|draft",
      "confidence": 0.85,
      "summary": "Brief summary for mind map display",
      "parentIndex": null,
      "relationType": null,
      "mindmap_layer": 0,
      "mindmap_vertical_index": 0
    },
    {
      "index": 1,
      "classification": "key_point",
      "confidence": 0.9,
      "summary": "Key supporting point",
      "parentIndex": 0,
      "relationType": "supports",
      "mindmap_layer": 1,
      "mindmap_vertical_index": 1
    }
  ]
}

Relation types: supports, evidences, counters, refutes, elaborates, synthesizes`;
}

// ============================================================================
// AI Classification
// ============================================================================

interface AIClassificationResult {
  index: number;
  classification: ClassificationType;
  confidence: number;
  summary: string;
  parentIndex: number | null;
  relationType: RelationType | null;
  mindmap_layer?: number;
  mindmap_vertical_index?: number;
}

/**
 * Call AI API for batch classification
 */
export async function classifyWithAI(
  segments: string[],
  fullText: string,
  apiKey: string
): Promise<AIClassificationResult[]> {
  if (!apiKey || segments.length === 0) {
    return segments.map((_, i) => ({
      index: i,
      classification: 'draft' as ClassificationType,
      confidence: 0.3,
      summary: segments[i].slice(0, 50),
      parentIndex: null,
      relationType: null
    }));
  }

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: createBatchAnalysisPrompt(segments, fullText) }
        ],
        temperature: 0.3,
        max_tokens: 4000,
        response_format: { type: 'json_object' }
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('API Error:', error);
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error('Empty response from API');
    }

    const parsed = JSON.parse(content);
    const results = parsed.analysis || parsed.segments || parsed;

    if (!Array.isArray(results)) {
      throw new Error('Invalid response format');
    }

    return results.map((r: any, i: number) => ({
      index: r.index ?? i,
      classification: validateClassification(r.classification),
      confidence: clamp(r.confidence || 0.5, 0, 1),
      summary: r.summary || segments[i]?.slice(0, 50) || '',
      parentIndex: typeof r.parentIndex === 'number' ? r.parentIndex : null,
      relationType: validateRelationType(r.relationType),
      mindmap_layer: typeof r.mindmap_layer === 'number' ? r.mindmap_layer : undefined,
      mindmap_vertical_index: typeof r.mindmap_vertical_index === 'number' ? r.mindmap_vertical_index : undefined
    }));

  } catch (error) {
    console.error('Classification error:', error);
    // Return fallback classifications
    return segments.map((seg, i) => ({
      index: i,
      classification: 'draft' as ClassificationType,
      confidence: 0.3,
      summary: seg.slice(0, 50),
      parentIndex: null,
      relationType: null
    }));
  }
}

function validateClassification(cls: string): ClassificationType {
  const valid: ClassificationType[] = [
    'main_argument', 'key_point', 'supporting_evidence',
    'discussion', 'counter_argument', 'counter_evidence', 'draft'
  ];
  return valid.includes(cls as ClassificationType) 
    ? (cls as ClassificationType) 
    : 'draft';
}

function validateRelationType(rel: string | null): RelationType | null {
  if (!rel) return null;
  const valid: RelationType[] = [
    'supports', 'evidences', 'counters', 'refutes', 'elaborates', 'synthesizes'
  ];
  return valid.includes(rel as RelationType) ? (rel as RelationType) : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// ============================================================================
// Coherence Calculation
// ============================================================================

/**
 * Calculate coherence score between two text segments
 * Uses multiple heuristics:
 * 1. Lexical overlap (shared words)
 * 2. Transition word detection
 * 3. Relation type bonus
 * 
 * Returns a score from 0 to 1
 */
export function calculateCoherence(
  sourceText: string,
  targetText: string,
  relationType: RelationType
): number {
  // Normalize texts
  const normalizeText = (text: string) => 
    text.toLowerCase().replace(/[^\w\s]/g, '');
  
  const sourceNorm = normalizeText(sourceText);
  const targetNorm = normalizeText(targetText);
  
  // Get words (excluding common stop words)
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'dare',
    'ought', 'used', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by',
    'from', 'as', 'into', 'through', 'during', 'before', 'after', 'above',
    'below', 'between', 'under', 'again', 'further', 'then', 'once', 'here',
    'there', 'when', 'where', 'why', 'how', 'all', 'each', 'few', 'more',
    'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own',
    'same', 'so', 'than', 'too', 'very', 's', 't', 'just', 'don', 'now',
    'and', 'but', 'or', 'if', 'because', 'while', 'although', 'this', 'that',
    'these', 'those', 'it', 'its'
  ]);
  
  const getWords = (text: string) => 
    text.split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w));
  
  const sourceWords = new Set(getWords(sourceNorm));
  const targetWords = new Set(getWords(targetNorm));
  
  // 1. Calculate lexical overlap (Jaccard similarity)
  const intersection = new Set([...sourceWords].filter(w => targetWords.has(w)));
  const union = new Set([...sourceWords, ...targetWords]);
  const lexicalOverlap = union.size > 0 ? intersection.size / union.size : 0;
  
  // 2. Detect transition words/phrases that indicate coherence
  const coherenceMarkers = [
    'therefore', 'thus', 'hence', 'consequently', 'as a result',
    'furthermore', 'moreover', 'additionally', 'in addition',
    'for example', 'for instance', 'specifically', 'in particular',
    'similarly', 'likewise', 'in the same way',
    'however', 'nevertheless', 'nonetheless', 'on the other hand',
    'in contrast', 'conversely', 'alternatively',
    'because', 'since', 'due to', 'owing to', 'as',
    'first', 'second', 'third', 'finally', 'lastly',
    'in conclusion', 'to summarize', 'in summary',
    'according to', 'based on', 'research shows', 'studies indicate'
  ];
  
  const hasCoherenceMarker = coherenceMarkers.some(marker => 
    sourceNorm.includes(marker)
  );
  const markerBonus = hasCoherenceMarker ? 0.15 : 0;
  
  // 3. Relation type bonus - some relations indicate stronger coherence
  const relationBonus: Record<RelationType, number> = {
    'supports': 0.2,
    'evidences': 0.25,
    'elaborates': 0.15,
    'synthesizes': 0.2,
    'counters': 0.1,  // Counter arguments can still be coherent
    'refutes': 0.05
  };
  const relBonus = relationBonus[relationType] || 0;
  
  // 4. Length similarity bonus (very long or very short mismatches may indicate poor coherence)
  const lengthRatio = Math.min(sourceText.length, targetText.length) / 
                      Math.max(sourceText.length, targetText.length);
  const lengthBonus = lengthRatio > 0.3 ? 0.05 : 0;
  
  // Combine scores with weights
  const baseScore = lexicalOverlap * 0.4;  // 40% from lexical overlap
  const totalScore = baseScore + markerBonus + relBonus + lengthBonus;
  
  // Normalize to 0-1 range
  return clamp(totalScore, 0, 1);
}

/**
 * Get coherence level label based on score
 */
export function getCoherenceLevel(score: number): 'low' | 'medium' | 'high' {
  if (score < 0.3) return 'low';
  if (score < 0.6) return 'medium';
  return 'high';
}

// ============================================================================
// Full Analysis Pipeline
// ============================================================================

/**
 * Convenience wrapper for ArgumentWorkspace
 */
export async function analyzeArgumentText(text: string): Promise<AnalysisState> {
  return analyzeFullText(text, {
    granularity: 'sentence',
    apiKey: process.env.NEXT_PUBLIC_OPENAI_API_KEY || ''
  });
}

export interface AnalyzeOptions {
  granularity: 'sentence' | 'paragraph';
  apiKey: string;
}

/**
 * Complete text analysis pipeline
 * 1. Parse text into segments
 * 2. Classify each segment with AI
 * 3. Build hierarchical structure
 * 4. Generate mind map nodes
 */
export async function analyzeFullText(
  text: string,
  options: AnalyzeOptions
): Promise<AnalysisState> {
  // 1. Parse text
  const rawSegments = options.granularity === 'sentence'
    ? parseIntoSentences(text)
    : parseIntoParagraphs(text);

  if (rawSegments.length === 0) {
    return createEmptyState();
  }

  // 2. Calculate offsets
  const offsets = calculateOffsets(text, rawSegments);

  // 3. Classify with AI
  const classifications = await classifyWithAI(
    rawSegments,
    text,
    options.apiKey
  );

  // 4. Build segments
  const segments: AnalyzedSegment[] = offsets.map((offset, i) => {
    const cls = classifications[i];
    return {
      id: generateSegmentId(),
      text: offset.text,
      startOffset: offset.start,
      endOffset: offset.end,
      classification: cls?.classification || 'draft',
      confidence: cls?.confidence || 0.5,
      summary: cls?.summary || offset.text.slice(0, 50),
      parentSegmentId: cls?.parentIndex !== null 
        ? null  // Will be resolved after all segments created
        : null,
      relationType: cls?.relationType || null,
      nodeId: null,
      layer: cls?.mindmap_layer,
      verticalIndex: cls?.mindmap_vertical_index
    };
  });

  // Resolve parent segment IDs
  classifications.forEach((cls, i) => {
    if (cls.parentIndex !== null && cls.parentIndex >= 0 && cls.parentIndex < segments.length) {
      segments[i].parentSegmentId = segments[cls.parentIndex].id;
    }
  });

  // 5. Build mind map structure
  const { nodes, connections, rootNodeId, segmentToNode, nodeToSegments } = 
    buildMindMapFromSegments(segments);

  // 6. Link segments to nodes
  segments.forEach(seg => {
    seg.nodeId = segmentToNode[seg.id] || null;
  });

  return {
    segments,
    nodes,
    connections,
    rootNodeId,
    segmentToNode,
    nodeToSegments
  };
}

function createEmptyState(): AnalysisState {
  return {
    segments: [],
    nodes: {},
    connections: [],
    rootNodeId: null,
    segmentToNode: {},
    nodeToSegments: {}
  };
}

// ============================================================================
// Mind Map Builder
// ============================================================================

interface BuildResult {
  nodes: Record<string, MindMapNode>;
  connections: NodeConnection[];
  rootNodeId: string | null;
  segmentToNode: Record<string, string>;
  nodeToSegments: Record<string, string[]>;
}

/**
 * Build mind map structure from analyzed segments
 * 
 * Layout Strategy:
 * - Uses a tree layout algorithm to prevent overlapping
 * - Distributes nodes hierarchically
 */
function buildMindMapFromSegments(segments: AnalyzedSegment[]): BuildResult {
  const nodes: Record<string, MindMapNode> = {};
  const connections: NodeConnection[] = [];
  const segmentToNode: Record<string, string> = {};
  const nodeToSegments: Record<string, string[]> = {};

  if (segments.length === 0) {
    return { nodes, connections, rootNodeId: null, segmentToNode, nodeToSegments };
  }

  // Group segments by classification
  const groups: Record<ClassificationType, AnalyzedSegment[]> = {
    main_argument: [],
    conclusion: [],
    key_point: [],
    supporting_evidence: [],
    discussion: [],
    counter_argument: [],
    counter_evidence: [],
    draft: []
  };

  segments.forEach(seg => {
    groups[seg.classification].push(seg);
  });

  let rootNodeId: string | null = null;

  // 1. Create root node (main argument)
  if (groups.main_argument.length > 0) {
    const mainSeg = groups.main_argument[0];
    const nodeId = generateNodeId();
    rootNodeId = nodeId;

    nodes[nodeId] = createNode({
      id: nodeId,
      classification: 'main_argument',
      content: mainSeg.text,
      summary: mainSeg.summary,
      x: 0,
      y: 0,
      depth: 0,
      segmentIds: [mainSeg.id],
      layer: 0,
      verticalIndex: 0
    });

    segmentToNode[mainSeg.id] = nodeId;
    nodeToSegments[nodeId] = [mainSeg.id];

    // Add remaining main arguments as merged content
    groups.main_argument.slice(1).forEach(seg => {
      nodes[nodeId].segmentIds.push(seg.id);
      segmentToNode[seg.id] = nodeId;
      nodeToSegments[nodeId].push(seg.id);
    });
  } else {
    // Create synthetic root
    const nodeId = generateNodeId();
    rootNodeId = nodeId;
    
    nodes[nodeId] = createNode({
      id: nodeId,
      classification: 'main_argument',
      content: '主要论点',
      summary: '主要论点',
      x: 0,
      y: 0,
      depth: 0,
      segmentIds: [],
      layer: 0,
      verticalIndex: 0
    });
    
    nodeToSegments[nodeId] = [];
  }

  // 2. Create other nodes and hierarchy
  // Helper to create node and link
  const createAndLink = (seg: AnalyzedSegment, defaultParentId: string, relType: RelationType) => {
    const nodeId = generateNodeId();
    let parentId = defaultParentId;
    
    // Try to find parent from segment's parent
    if (seg.parentSegmentId && segmentToNode[seg.parentSegmentId]) {
      parentId = segmentToNode[seg.parentSegmentId];
    }
    
    const parentNode = nodes[parentId];
    if (!parentNode) return; // Should not happen if root exists

    const depth = (parentNode.depth || 0) + 1;

    nodes[nodeId] = createNode({
      id: nodeId,
      classification: seg.classification,
      content: seg.text,
      summary: seg.summary,
      x: 0,
      y: 0,
      depth,
      parentId,
      segmentIds: [seg.id],
      layer: seg.layer,
      verticalIndex: seg.verticalIndex
    });

    if (!nodes[parentId].childIds.includes(nodeId)) {
      nodes[parentId].childIds.push(nodeId);
    }
    
    // Calculate coherence between source and target nodes
    const sourceContent = seg.text;
    const targetContent = parentNode.content;
    const coherence = calculateCoherence(sourceContent, targetContent, relType);
    
    connections.push({
      id: generateConnectionId(),
      sourceId: nodeId,
      targetId: parentId,
      relationType: relType,
      coherenceStrength: coherence
    });

    segmentToNode[seg.id] = nodeId;
    nodeToSegments[nodeId] = [seg.id];
  };

  // Process groups in logical order
  if (rootNodeId) {
    groups.key_point.forEach(seg => createAndLink(seg, rootNodeId!, 'supports'));
    
    // Supporting evidence should ideally attach to key points if not specified
    // But here we rely on createAndLink to find parent or default to root
    // To make it better, we could try to distribute them if no parent?
    // For now, let's keep simple linking.
    groups.supporting_evidence.forEach(seg => createAndLink(seg, rootNodeId!, 'evidences'));
    
    groups.counter_argument.forEach(seg => createAndLink(seg, rootNodeId!, 'counters'));
    groups.counter_evidence.forEach(seg => createAndLink(seg, rootNodeId!, 'refutes'));
    groups.discussion.forEach(seg => createAndLink(seg, rootNodeId!, 'elaborates'));
    groups.draft.forEach(seg => createAndLink(seg, rootNodeId!, 'elaborates'));
  }

  // 3. Apply Layout (Simple Method)
  // Ensure every node has a position. If LLM didn't provide index, we assign one simply.
  
  // Group by depth/layer to assign missing vertical indices
  const nodesByDepth: Record<number, MindMapNode[]> = {};
  Object.values(nodes).forEach(node => {
      const depth = Math.floor(node.x / 300); // Infer depth from X if set, or usage node.depth
      const d = node.depth || 0; // Use logical depth
      if (!nodesByDepth[d]) nodesByDepth[d] = [];
      nodesByDepth[d].push(node);
  });

  // Assign positions for nodes that might have defaulted to 0,0 (if LLM missed them)
  // or just re-verify layout to prevent overlaps if LLM gave duplicates
  
  // We can just re-layout everything using the simple formula locally
  // This guarantees "Simple Method" even if LLM fails.
  const layerCounts: Record<number, number> = {};
  
  // Sort nodes by their existing vertical index hints if any, or by insertion order
  // This preserves LLM's intended order if present
  Object.values(nodes).forEach(node => {
      const layer = node.depth; // Use logical depth (0, 1, 2...)
      
      // If x is not set correctly (e.g. 0 but depth 1), fix it
      node.x = layer * 300;
      
      // Determine Y
      // We track how many nodes are in this layer to stack them
      const currentCount = layerCounts[layer] || 0;
      
      // If node has specific vertical index from LLM, use it but scaling
      // But LLM might give sparse indices. 
      // Let's just stack them simply to be safe and "scattered"
      // Or use LLM index if available
      
      let vIndex = currentCount;
      // If we want to respect LLM vertical index:
      // But simplest is just simple stacking 
      
      node.y = vIndex * 150;
      
      layerCounts[layer] = currentCount + 1;
  });

  return { nodes, connections, rootNodeId, segmentToNode, nodeToSegments };
}

function createNode(config: {
  id: string;
  classification: ClassificationType;
  content: string;
  summary: string;
  x: number;
  y: number;
  depth: number;
  parentId?: string | null;
  segmentIds: string[];
  layer?: number;
  verticalIndex?: number;
}): MindMapNode {
  // Use AI layout if provided
  let finalX = config.x;
  let finalY = config.y;

  if (typeof config.layer === 'number' && typeof config.verticalIndex === 'number') {
      finalX = config.layer * 300;
      finalY = config.verticalIndex * 150;
  }

  return {
    id: config.id,
    classification: config.classification,
    content: config.content,
    summary: config.summary,
    x: finalX,
    y: finalY,
    width: 200,
    height: 80,
    parentId: config.parentId || null,
    childIds: [],
    segmentIds: config.segmentIds,
    collapsed: false,
    depth: config.depth
  };
}

// ============================================================================
// Incremental Update (Lazy Mode)
// ============================================================================

/**
 * Incrementally update analysis when text changes
 * Only re-analyzes changed portions for efficiency
 */
export async function updateAnalysis(
  newText: string,
  previousState: AnalysisState,
  options: AnalyzeOptions
): Promise<AnalysisState> {
  const newRawSegments = options.granularity === 'sentence'
    ? parseIntoSentences(newText)
    : parseIntoParagraphs(newText);

  const previousTexts = new Set(previousState.segments.map(s => s.text));
  const newTexts = new Set(newRawSegments);

  // Find what changed
  const addedTexts = newRawSegments.filter(t => !previousTexts.has(t));
  const removedTexts = previousState.segments.filter(s => !newTexts.has(s.text));
  const unchangedSegments = previousState.segments.filter(s => newTexts.has(s.text));

  // If minimal changes, do incremental update
  if (addedTexts.length <= 5 && removedTexts.length <= 5) {
    // Classify new segments
    let newClassifications: AIClassificationResult[] = [];
    if (addedTexts.length > 0) {
      newClassifications = await classifyWithAI(addedTexts, newText, options.apiKey);
    }

    const addedOffsets = calculateOffsets(newText, addedTexts);
    
    const newSegments: AnalyzedSegment[] = addedOffsets.map((offset, i) => ({
      id: generateSegmentId(),
      text: offset.text,
      startOffset: offset.start,
      endOffset: offset.end,
      classification: newClassifications[i]?.classification || 'draft',
      confidence: newClassifications[i]?.confidence || 0.5,
      summary: newClassifications[i]?.summary || offset.text.slice(0, 50),
      parentSegmentId: null,
      relationType: newClassifications[i]?.relationType || null,
      nodeId: null,
      layer: newClassifications[i]?.mindmap_layer,
      verticalIndex: newClassifications[i]?.mindmap_vertical_index
    }));

    // Merge and re-order segments
    const allSegments = [...unchangedSegments, ...newSegments];
    
    // Update offsets based on new text positions
    allSegments.forEach(seg => {
      const start = newText.indexOf(seg.text);
      if (start !== -1) {
        seg.startOffset = start;
        seg.endOffset = start + seg.text.length;
      }
    });

    // Sort by offset
    allSegments.sort((a, b) => a.startOffset - b.startOffset);

    // Rebuild mind map
    const { nodes, connections, rootNodeId, segmentToNode, nodeToSegments } =
      buildMindMapFromSegments(allSegments);

    allSegments.forEach(seg => {
      seg.nodeId = segmentToNode[seg.id] || null;
    });

    return {
      segments: allSegments,
      nodes,
      connections,
      rootNodeId,
      segmentToNode,
      nodeToSegments
    };
  }

  // Significant changes - do full re-analysis
  return analyzeFullText(newText, options);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get segment by position in text
 */
export function getSegmentAtOffset(
  state: AnalysisState,
  offset: number
): AnalyzedSegment | null {
  return state.segments.find(
    seg => offset >= seg.startOffset && offset < seg.endOffset
  ) || null;
}

/**
 * Get node for a segment
 */
export function getNodeForSegment(
  state: AnalysisState,
  segmentId: string
): MindMapNode | null {
  const nodeId = state.segmentToNode[segmentId];
  return nodeId ? state.nodes[nodeId] : null;
}

/**
 * Get segments for a node
 */
export function getSegmentsForNode(
  state: AnalysisState,
  nodeId: string
): AnalyzedSegment[] {
  const segmentIds = state.nodeToSegments[nodeId] || [];
  return segmentIds
    .map(id => state.segments.find(s => s.id === id))
    .filter((s): s is AnalyzedSegment => s !== undefined);
}

/**
 * Update node position
 */
export function updateNodePosition(
  state: AnalysisState,
  nodeId: string,
  x: number,
  y: number
): AnalysisState {
  const node = state.nodes[nodeId];
  if (!node) return state;

  return {
    ...state,
    nodes: {
      ...state.nodes,
      [nodeId]: {
        ...node,
        x,
        y
      }
    }
  };
}

/**
 * Toggle node collapse
 */
export function toggleNodeCollapse(
  state: AnalysisState,
  nodeId: string
): AnalysisState {
  const node = state.nodes[nodeId];
  if (!node) return state;

  return {
    ...state,
    nodes: {
      ...state.nodes,
      [nodeId]: {
        ...node,
        collapsed: !node.collapsed
      }
    }
  };
}

/**
 * Find node by segment ID
 */
export function findNodeBySegmentId(
  state: AnalysisState,
  segmentId: string
): MindMapNode | null {
  const nodeId = state.segmentToNode[segmentId];
  return nodeId ? state.nodes[nodeId] || null : null;
}

/**
 * Find segment by node ID
 */
export function findSegmentsByNodeId(
  state: AnalysisState,
  nodeId: string
): AnalyzedSegment[] {
  const segmentIds = state.nodeToSegments[nodeId] || [];
  return segmentIds
    .map(id => state.segments.find(s => s.id === id))
    .filter((s): s is AnalyzedSegment => s !== undefined);
}

/**
 * Get all visible nodes (respecting collapse state)
 */
export function getVisibleNodes(state: AnalysisState): MindMapNode[] {
  const visibleNodes: MindMapNode[] = [];
  const collapsedAncestors = new Set<string>();
  
  // Find all collapsed nodes
  Object.values(state.nodes).forEach(node => {
    if (node.collapsed) {
      collapsedAncestors.add(node.id);
    }
  });
  
  // Check if a node has a collapsed ancestor
  const hasCollapsedAncestor = (node: MindMapNode): boolean => {
    let current = node;
    while (current.parentId) {
      if (collapsedAncestors.has(current.parentId)) {
        return true;
      }
      current = state.nodes[current.parentId];
      if (!current) break;
    }
    return false;
  };
  
  Object.values(state.nodes).forEach(node => {
    if (!hasCollapsedAncestor(node)) {
      visibleNodes.push(node);
    }
  });
  
  return visibleNodes;
}

/**
 * Get connections for visible nodes only
 */
export function getVisibleConnections(state: AnalysisState): NodeConnection[] {
  const visibleNodeIds = new Set(getVisibleNodes(state).map(n => n.id));
  
  return state.connections.filter(
    conn => visibleNodeIds.has(conn.sourceId) && visibleNodeIds.has(conn.targetId)
  );
}
