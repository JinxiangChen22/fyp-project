/**
 * Text Analysis Service
 * Handles AI-powered text classification and mind map generation
 * Based on VISAR paper's approach with chain-of-thought prompting
 */

import {
  ArgumentClassification,
  TextSegment,
  MindMapNode,
  AnalysisResult,
  createSegmentId,
  createNodeId,
  CLASSIFICATION_CONFIG,
  inferRelationType,
} from './argumentTypes';

// ============================================================================
// Text Parsing
// ============================================================================

/**
 * Split text into sentences for classification
 */
export function splitIntoSentences(text: string): string[] {
  // Handle common sentence endings while preserving structure
  const sentenceRegex = /[^.!?]*[.!?]+(?:\s|$)|[^.!?]+$/g;
  const matches = text.match(sentenceRegex);
  
  if (!matches) return [text.trim()].filter(Boolean);
  
  return matches
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

/**
 * Split text into paragraphs
 */
export function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(p => p.length > 0);
}

/**
 * Get the offset position of each segment in original text
 */
export function getSegmentOffsets(
  text: string,
  segments: string[]
): Array<{ text: string; startOffset: number; endOffset: number }> {
  const result: Array<{ text: string; startOffset: number; endOffset: number }> = [];
  let currentPos = 0;
  
  for (const segment of segments) {
    const start = text.indexOf(segment, currentPos);
    if (start !== -1) {
      result.push({
        text: segment,
        startOffset: start,
        endOffset: start + segment.length
      });
      currentPos = start + segment.length;
    }
  }
  
  return result;
}

// ============================================================================
// Classification Prompts
// ============================================================================

const CLASSIFICATION_SYSTEM_PROMPT = `You are an expert text analyst specializing in argumentative writing. Your task is to classify text segments according to their argumentative function.

Classification Categories:
1. main_argument (Purple) - Core thesis or central theme. The primary claim the author wants to prove.
2. key_point (Blue) - Important supporting statements that directly support the main argument.
3. supporting_evidence (Green) - Facts, statistics, research results, expert opinions, or examples that prove a point.
4. discussion (Yellow) - Exploration of ideas, connections between concepts, elaboration on points.
5. counter_argument (Orange) - Opposing viewpoints, alternative perspectives, or challenges to the main argument.
6. counter_evidence (Red) - Facts or data that oppose or challenge the author's claims.
7. draft (Gray) - Incomplete thoughts, preliminary ideas, or content needing revision.

For each segment, analyze:
- What argumentative role does this text play?
- How does it relate to the overall argument structure?
- What is the confidence level of this classification?

Respond in JSON format.`;

const CLASSIFICATION_USER_PROMPT = (text: string, context?: string) => `
${context ? `Context of the full text:\n${context}\n\n` : ''}
Classify the following text segment:

"${text}"

Respond with JSON:
{
  "classification": "one of: main_argument, key_point, supporting_evidence, discussion, counter_argument, counter_evidence, draft",
  "confidence": 0.0-1.0,
  "reasoning": "Brief explanation of why this classification was chosen",
  "keywords": ["key", "words", "from", "text"],
  "summary": "A brief 10-word summary for mind map node"
}`;

const BATCH_CLASSIFICATION_PROMPT = (segments: string[], context: string) => `
Analyze the following argumentative text and classify each segment.

Full Text Context:
${context}

Segments to classify:
${segments.map((s, i) => `[${i}] "${s}"`).join('\n')}

For each segment, determine:
1. Its argumentative classification
2. Its relationship to other segments
3. How it contributes to the overall argument

Respond with a JSON array:
[
  {
    "index": 0,
    "classification": "main_argument|key_point|supporting_evidence|discussion|counter_argument|counter_evidence|draft",
    "confidence": 0.0-1.0,
    "reasoning": "why this classification",
    "summary": "10-word summary for mind map",
    "parentIndex": null or index of parent segment,
    "relationToParent": "supports|elaborates|evidences|counters|refutes|synthesizes"
  },
  ...
]`;

// ============================================================================
// AI Classification Service
// ============================================================================

interface ClassificationResponse {
  classification: ArgumentClassification;
  confidence: number;
  reasoning: string;
  keywords: string[];
  summary: string;
}

interface BatchClassificationResponse {
  index: number;
  classification: ArgumentClassification;
  confidence: number;
  reasoning: string;
  summary: string;
  parentIndex: number | null;
  relationToParent: string | null;
}

/**
 * Call AI API to classify a single text segment
 */
export async function classifySegment(
  text: string,
  apiKey: string,
  context?: string
): Promise<ClassificationResponse> {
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
          { role: 'system', content: CLASSIFICATION_SYSTEM_PROMPT },
          { role: 'user', content: CLASSIFICATION_USER_PROMPT(text, context) }
        ],
        temperature: 0.3,
        response_format: { type: 'json_object' }
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices[0]?.message?.content;
    
    if (!content) {
      throw new Error('No content in response');
    }

    const parsed = JSON.parse(content);
    
    // Validate classification
    const validClassifications: ArgumentClassification[] = [
      'main_argument', 'key_point', 'supporting_evidence',
      'discussion', 'counter_argument', 'counter_evidence', 'draft'
    ];
    
    if (!validClassifications.includes(parsed.classification)) {
      parsed.classification = 'draft';
    }

    return {
      classification: parsed.classification,
      confidence: Math.min(1, Math.max(0, parsed.confidence || 0.5)),
      reasoning: parsed.reasoning || '',
      keywords: parsed.keywords || [],
      summary: parsed.summary || text.slice(0, 50)
    };
  } catch (error) {
    console.error('Classification error:', error);
    // Default fallback
    return {
      classification: 'draft',
      confidence: 0.3,
      reasoning: 'Classification failed, marked as draft',
      keywords: [],
      summary: text.slice(0, 50)
    };
  }
}

/**
 * Batch classify multiple segments for efficiency
 */
export async function classifyBatch(
  segments: string[],
  apiKey: string,
  fullText: string
): Promise<BatchClassificationResponse[]> {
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
          { role: 'system', content: CLASSIFICATION_SYSTEM_PROMPT },
          { role: 'user', content: BATCH_CLASSIFICATION_PROMPT(segments, fullText) }
        ],
        temperature: 0.3,
        max_tokens: 4000,
        response_format: { type: 'json_object' }
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices[0]?.message?.content;
    
    if (!content) {
      throw new Error('No content in response');
    }

    const parsed = JSON.parse(content);
    const results = Array.isArray(parsed) ? parsed : parsed.segments || parsed.classifications || [];
    
    // Validate and normalize results
    return results.map((r: any, i: number) => ({
      index: r.index ?? i,
      classification: validateClassification(r.classification),
      confidence: Math.min(1, Math.max(0, r.confidence || 0.5)),
      reasoning: r.reasoning || '',
      summary: r.summary || segments[i]?.slice(0, 50) || '',
      parentIndex: typeof r.parentIndex === 'number' ? r.parentIndex : null,
      relationToParent: r.relationToParent || null
    }));
  } catch (error) {
    console.error('Batch classification error:', error);
    // Return default classifications
    return segments.map((seg, i) => ({
      index: i,
      classification: 'draft' as ArgumentClassification,
      confidence: 0.3,
      reasoning: 'Batch classification failed',
      summary: seg.slice(0, 50),
      parentIndex: null,
      relationToParent: null
    }));
  }
}

function validateClassification(cls: string): ArgumentClassification {
  const valid: ArgumentClassification[] = [
    'main_argument', 'key_point', 'supporting_evidence',
    'discussion', 'counter_argument', 'counter_evidence', 'draft'
  ];
  return valid.includes(cls as ArgumentClassification) 
    ? (cls as ArgumentClassification) 
    : 'draft';
}

// ============================================================================
// Full Analysis Pipeline
// ============================================================================

/**
 * Analyze full text and generate segments + mind map structure
 */
export async function analyzeText(
  text: string,
  apiKey: string,
  options: {
    granularity: 'sentence' | 'paragraph';
    lazyMode?: boolean;
  } = { granularity: 'sentence' }
): Promise<AnalysisResult> {
  // 1. Split text into segments
  const rawSegments = options.granularity === 'sentence'
    ? splitIntoSentences(text)
    : splitIntoParagraphs(text);
  
  const segmentOffsets = getSegmentOffsets(text, rawSegments);
  
  // 2. Classify all segments
  const classifications = await classifyBatch(rawSegments, apiKey, text);
  
  // 3. Build TextSegment objects
  const segments: TextSegment[] = segmentOffsets.map((offset, i) => {
    const cls = classifications[i] || {
      classification: 'draft' as ArgumentClassification,
      confidence: 0.3,
      reasoning: '',
      summary: offset.text.slice(0, 50)
    };
    
    return {
      id: createSegmentId(),
      text: offset.text,
      startOffset: offset.startOffset,
      endOffset: offset.endOffset,
      classification: cls.classification,
      confidence: cls.confidence,
      nodeId: null, // Will be linked after mind map generation
      metadata: {
        keywords: [],
        reasoning: cls.reasoning,
        suggestions: []
      }
    };
  });
  
  // 4. Build mind map structure
  const { nodes, rootId, segmentNodeMap, nodeSegmentMap } = buildMindMap(
    segments,
    classifications
  );
  
  // 5. Update segment nodeId references
  segments.forEach(seg => {
    seg.nodeId = segmentNodeMap[seg.id] || null;
  });
  
  return {
    segments,
    nodes,
    rootId,
    segmentNodeMap,
    nodeSegmentMap
  };
}

/**
 * Build mind map structure from classified segments
 */
function buildMindMap(
  segments: TextSegment[],
  classifications: BatchClassificationResponse[]
): {
  nodes: Record<string, MindMapNode>;
  rootId: string;
  segmentNodeMap: Record<string, string>;
  nodeSegmentMap: Record<string, string[]>;
} {
  const nodes: Record<string, MindMapNode> = {};
  const segmentNodeMap: Record<string, string> = {};
  const nodeSegmentMap: Record<string, string[]> = {};
  
  // Find or create root (main argument)
  let rootId: string | null = null;
  const mainArgIdx = classifications.findIndex(c => c.classification === 'main_argument');
  
  if (mainArgIdx !== -1) {
    rootId = createNodeId();
    const segment = segments[mainArgIdx];
    const cls = classifications[mainArgIdx];
    
    nodes[rootId] = {
      id: rootId,
      classification: 'main_argument',
      content: segment.text,
      summary: cls.summary,
      position: { x: 400, y: 50 },
      parentId: null,
      childIds: [],
      segmentIds: [segment.id],
      relations: [],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: 0,
        depth: 0
      }
    };
    
    segmentNodeMap[segment.id] = rootId;
    nodeSegmentMap[rootId] = [segment.id];
  } else {
    // Create a synthetic root if no main argument found
    rootId = createNodeId();
    nodes[rootId] = {
      id: rootId,
      classification: 'main_argument',
      content: 'Main Topic',
      summary: 'Main Topic',
      position: { x: 400, y: 50 },
      parentId: null,
      childIds: [],
      segmentIds: [],
      relations: [],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: 0,
        depth: 0
      }
    };
    nodeSegmentMap[rootId] = [];
  }
  
  // Group segments by classification type
  const groupedByType: Record<ArgumentClassification, number[]> = {
    main_argument: [],
    conclusion: [],
    key_point: [],
    supporting_evidence: [],
    discussion: [],
    counter_argument: [],
    counter_evidence: [],
    draft: []
  };
  
  classifications.forEach((cls, idx) => {
    if (idx !== mainArgIdx) {
      groupedByType[cls.classification].push(idx);
    }
  });
  
  // Build hierarchy: Main -> Key Points -> Evidence/Discussion
  // Also: Main -> Counter Arguments -> Counter Evidence
  
  let yOffset = 150;
  const xSpacing = 250;
  const ySpacing = 120;
  
  // Add Key Points as children of root
  const keyPointNodes: string[] = [];
  groupedByType.key_point.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'key_point',
      content: segment.text,
      summary: cls.summary,
      position: { x: 100 + order * xSpacing, y: yOffset },
      parentId: rootId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [{
        targetId: rootId!,
        type: 'supports'
      }],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth: 1
      }
    };
    
    nodes[rootId!].childIds.push(nodeId);
    keyPointNodes.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  yOffset += ySpacing;
  
  // Add Supporting Evidence under Key Points (distribute evenly)
  groupedByType.supporting_evidence.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    // Find best parent - either specified or distribute among key points
    let parentId = rootId!;
    if (cls.parentIndex !== null && segmentNodeMap[segments[cls.parentIndex]?.id]) {
      parentId = segmentNodeMap[segments[cls.parentIndex].id];
    } else if (keyPointNodes.length > 0) {
      parentId = keyPointNodes[order % keyPointNodes.length];
    }
    
    const parentNode = nodes[parentId];
    const siblingCount = parentNode?.childIds.length || 0;
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'supporting_evidence',
      content: segment.text,
      summary: cls.summary,
      position: { 
        x: (parentNode?.position.x || 100) - 100 + siblingCount * 150, 
        y: yOffset + siblingCount * 30
      },
      parentId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [{
        targetId: parentId,
        type: 'evidences'
      }],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth: 2
      }
    };
    
    nodes[parentId].childIds.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  // Add Counter Arguments
  const counterArgNodes: string[] = [];
  groupedByType.counter_argument.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'counter_argument',
      content: segment.text,
      summary: cls.summary,
      position: { x: 600 + order * xSpacing, y: yOffset },
      parentId: rootId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [{
        targetId: rootId!,
        type: 'counters'
      }],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth: 1
      }
    };
    
    nodes[rootId!].childIds.push(nodeId);
    counterArgNodes.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  yOffset += ySpacing;
  
  // Add Counter Evidence under Counter Arguments
  groupedByType.counter_evidence.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    let parentId = rootId!;
    if (cls.parentIndex !== null && segmentNodeMap[segments[cls.parentIndex]?.id]) {
      parentId = segmentNodeMap[segments[cls.parentIndex].id];
    } else if (counterArgNodes.length > 0) {
      parentId = counterArgNodes[order % counterArgNodes.length];
    }
    
    const parentNode = nodes[parentId];
    const siblingCount = parentNode?.childIds.length || 0;
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'counter_evidence',
      content: segment.text,
      summary: cls.summary,
      position: { 
        x: (parentNode?.position.x || 600) - 50 + siblingCount * 120, 
        y: yOffset + siblingCount * 25
      },
      parentId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [{
        targetId: parentId,
        type: 'refutes'
      }],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth: 2
      }
    };
    
    nodes[parentId].childIds.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  // Add Discussion points
  groupedByType.discussion.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    // Discussion can connect to various parents
    let parentId = rootId!;
    if (cls.parentIndex !== null && segmentNodeMap[segments[cls.parentIndex]?.id]) {
      parentId = segmentNodeMap[segments[cls.parentIndex].id];
    }
    
    const parentNode = nodes[parentId];
    const depth = (parentNode?.metadata?.depth || 0) + 1;
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'discussion',
      content: segment.text,
      summary: cls.summary,
      position: { 
        x: 350 + order * 180, 
        y: yOffset + 50
      },
      parentId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [{
        targetId: parentId,
        type: 'elaborates'
      }],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth
      }
    };
    
    nodes[parentId].childIds.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  // Add Draft points (as floating or under discussion)
  groupedByType.draft.forEach((idx, order) => {
    const segment = segments[idx];
    const cls = classifications[idx];
    const nodeId = createNodeId();
    
    nodes[nodeId] = {
      id: nodeId,
      classification: 'draft',
      content: segment.text,
      summary: cls.summary,
      position: { x: 50 + order * 150, y: yOffset + 150 },
      parentId: rootId,
      childIds: [],
      segmentIds: [segment.id],
      relations: [],
      collapsed: false,
      metadata: {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order,
        depth: 1
      }
    };
    
    nodes[rootId!].childIds.push(nodeId);
    segmentNodeMap[segment.id] = nodeId;
    nodeSegmentMap[nodeId] = [segment.id];
  });
  
  return { nodes, rootId: rootId!, segmentNodeMap, nodeSegmentMap };
}

// ============================================================================
// Incremental Update (Lazy Mode)
// ============================================================================

/**
 * Update analysis when text changes (for lazy mode)
 * Only re-analyzes changed portions
 */
export async function updateAnalysis(
  newText: string,
  previousResult: AnalysisResult,
  apiKey: string,
  options: {
    granularity: 'sentence' | 'paragraph';
  } = { granularity: 'sentence' }
): Promise<AnalysisResult> {
  const newSegmentTexts = options.granularity === 'sentence'
    ? splitIntoSentences(newText)
    : splitIntoParagraphs(newText);
  
  const previousTexts = previousResult.segments.map(s => s.text);
  
  // Find changed segments (simple diff)
  const addedTexts: string[] = [];
  const removedSegmentIds: string[] = [];
  const unchangedSegments: TextSegment[] = [];
  
  // Check which segments are unchanged
  newSegmentTexts.forEach(text => {
    const existing = previousResult.segments.find(s => s.text === text);
    if (existing) {
      unchangedSegments.push(existing);
    } else {
      addedTexts.push(text);
    }
  });
  
  // Find removed segments
  previousResult.segments.forEach(seg => {
    if (!newSegmentTexts.includes(seg.text)) {
      removedSegmentIds.push(seg.id);
    }
  });
  
  // If minimal changes, do incremental update
  if (addedTexts.length <= 3 && removedSegmentIds.length <= 3) {
    // Classify only new segments
    const newClassifications = await classifyBatch(addedTexts, apiKey, newText);
    const offsets = getSegmentOffsets(newText, addedTexts);
    
    const newSegments: TextSegment[] = offsets.map((offset, i) => ({
      id: createSegmentId(),
      text: offset.text,
      startOffset: offset.startOffset,
      endOffset: offset.endOffset,
      classification: newClassifications[i]?.classification || 'draft',
      confidence: newClassifications[i]?.confidence || 0.5,
      nodeId: null,
      metadata: {
        reasoning: newClassifications[i]?.reasoning
      }
    }));
    
    // Merge with unchanged and rebuild
    const allSegments = [...unchangedSegments, ...newSegments]
      .sort((a, b) => {
        const aPos = newText.indexOf(a.text);
        const bPos = newText.indexOf(b.text);
        return aPos - bPos;
      });
    
    // Update offsets
    allSegments.forEach(seg => {
      const start = newText.indexOf(seg.text);
      if (start !== -1) {
        seg.startOffset = start;
        seg.endOffset = start + seg.text.length;
      }
    });
    
    // Rebuild mind map with merged segments
    // For simplicity, we'll keep unchanged nodes and add new ones
    const updatedNodes = { ...previousResult.nodes };
    
    // Remove nodes for deleted segments
    removedSegmentIds.forEach(segId => {
      const nodeId = previousResult.segmentNodeMap[segId];
      if (nodeId && updatedNodes[nodeId]) {
        // Remove from parent's children
        const parentId = updatedNodes[nodeId].parentId;
        if (parentId && updatedNodes[parentId]) {
          updatedNodes[parentId].childIds = updatedNodes[parentId].childIds.filter(
            id => id !== nodeId
          );
        }
        delete updatedNodes[nodeId];
      }
    });
    
    // Add nodes for new segments
    const updatedSegmentNodeMap = { ...previousResult.segmentNodeMap };
    const updatedNodeSegmentMap = { ...previousResult.nodeSegmentMap };
    
    newSegments.forEach((seg, i) => {
      const cls = newClassifications[i];
      const nodeId = createNodeId();
      
      // Determine parent based on classification
      let parentId = previousResult.rootId;
      
      updatedNodes[nodeId] = {
        id: nodeId,
        classification: seg.classification,
        content: seg.text,
        summary: cls?.summary || seg.text.slice(0, 50),
        position: { x: 400, y: 300 + i * 100 },
        parentId,
        childIds: [],
        segmentIds: [seg.id],
        relations: [],
        collapsed: false,
        metadata: {
          createdAt: Date.now(),
          updatedAt: Date.now(),
          order: i,
          depth: 1
        }
      };
      
      if (parentId && updatedNodes[parentId]) {
        updatedNodes[parentId].childIds.push(nodeId);
      }
      
      seg.nodeId = nodeId;
      updatedSegmentNodeMap[seg.id] = nodeId;
      updatedNodeSegmentMap[nodeId] = [seg.id];
    });
    
    return {
      segments: allSegments,
      nodes: updatedNodes,
      rootId: previousResult.rootId,
      segmentNodeMap: updatedSegmentNodeMap,
      nodeSegmentMap: updatedNodeSegmentMap
    };
  }
  
  // If significant changes, do full re-analysis
  return analyzeText(newText, apiKey, options);
}

// ============================================================================
// Export Functions
// ============================================================================

export function exportToJSON(result: AnalysisResult): string {
  return JSON.stringify(result, null, 2);
}

export function exportToMarkdown(result: AnalysisResult): string {
  let md = '# Argument Analysis\n\n';
  
  // Group segments by classification
  const grouped: Record<ArgumentClassification, TextSegment[]> = {
    main_argument: [],
    conclusion: [],
    key_point: [],
    supporting_evidence: [],
    discussion: [],
    counter_argument: [],
    counter_evidence: [],
    draft: []
  };
  
  result.segments.forEach(seg => {
    grouped[seg.classification].push(seg);
  });
  
  // Output each category
  Object.entries(CLASSIFICATION_CONFIG).forEach(([key, config]) => {
    const segs = grouped[key as ArgumentClassification];
    if (segs.length > 0) {
      md += `## ${config.label}\n\n`;
      segs.forEach(seg => {
        md += `- ${seg.text}\n`;
      });
      md += '\n';
    }
  });
  
  return md;
}
