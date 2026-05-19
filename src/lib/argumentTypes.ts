/**
 * VISAR-style Argument Classification System
 * Based on Toulmin's argument model and the VISAR paper
 *
 * 8 Classification Categories:
 * 1. Main Argument (Purple) - Core thesis/theme (opening)
 * 2. Conclusion (Brown) - Closing summary that wraps the essay
 * 3. Key Points (Blue) - Supporting statements for main argument
 * 4. Supporting Evidence (Green) - Facts, statistics, research
 * 5. Discussion Points (Yellow) - Detailed exploration, connections
 * 6. Counter Arguments (Orange) - Opposing viewpoints
 * 7. Counter Evidence (Red) - Facts opposing the arguments
 * 8. Draft Points (Gray) - Preliminary/incomplete content
 */

// ============================================================================
// Classification Types
// ============================================================================

export type ArgumentClassification =
  | 'main_argument'      // Purple - Opening thesis
  | 'conclusion'         // Brown  - Closing summary
  | 'key_point'          // Blue   - Supporting statements
  | 'supporting_evidence'// Green  - Facts, data, research
  | 'discussion'         // Yellow - Exploration, connections
  | 'counter_argument'   // Orange - Opposing viewpoints
  | 'counter_evidence'   // Red    - Opposing facts
  | 'draft';             // Gray   - Incomplete content

export interface ClassificationConfig {
  id: ArgumentClassification;
  label: string;
  description: string;
  color: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
  nodeShape: 'rectangle' | 'rounded' | 'diamond' | 'hexagon';
}

export const CLASSIFICATION_CONFIG: Record<ArgumentClassification, ClassificationConfig> = {
  main_argument: {
    id: 'main_argument',
    label: 'Main Argument',
    description: 'Core thesis or theme of the article',
    color: '#8B5CF6',      // Purple
    bgColor: '#F3E8FF',
    borderColor: '#8B5CF6',
    textColor: '#6B21A8',
    nodeShape: 'rectangle'
  },
  conclusion: {
    id: 'conclusion',
    label: 'Conclusion',
    description: 'Closing summary that wraps the essay',
    color: '#92400E',      // Brown
    bgColor: '#FEF3C7',
    borderColor: '#92400E',
    textColor: '#78350F',
    nodeShape: 'rectangle'
  },
  key_point: {
    id: 'key_point',
    label: 'Key Point',
    description: 'Specific statements supporting the main argument',
    color: '#3B82F6',      // Blue
    bgColor: '#DBEAFE',
    borderColor: '#3B82F6',
    textColor: '#1E40AF',
    nodeShape: 'rounded'
  },
  supporting_evidence: {
    id: 'supporting_evidence',
    label: 'Supporting Evidence',
    description: 'Facts, statistics, research results, expert opinions',
    color: '#22C55E',      // Green
    bgColor: '#DCFCE7',
    borderColor: '#22C55E',
    textColor: '#166534',
    nodeShape: 'rounded'
  },
  discussion: {
    id: 'discussion',
    label: 'Discussion',
    description: 'Detailed exploration, connections between viewpoints',
    color: '#EAB308',      // Yellow
    bgColor: '#FEF9C3',
    borderColor: '#EAB308',
    textColor: '#A16207',
    nodeShape: 'rounded'
  },
  counter_argument: {
    id: 'counter_argument',
    label: 'Counter Argument',
    description: 'Opposing viewpoints or challenges to the main argument',
    color: '#F97316',      // Orange
    bgColor: '#FFEDD5',
    borderColor: '#F97316',
    textColor: '#C2410C',
    nodeShape: 'hexagon'
  },
  counter_evidence: {
    id: 'counter_evidence',
    label: 'Counter Evidence',
    description: 'Facts opposing the key points or supporting evidence',
    color: '#EF4444',      // Red
    bgColor: '#FEE2E2',
    borderColor: '#EF4444',
    textColor: '#B91C1C',
    nodeShape: 'diamond'
  },
  draft: {
    id: 'draft',
    label: 'Draft',
    description: 'Preliminary content needing further revision',
    color: '#6B7280',      // Gray
    bgColor: '#F3F4F6',
    borderColor: '#6B7280',
    textColor: '#374151',
    nodeShape: 'rounded'
  }
};

// ============================================================================
// Text Segment Types
// ============================================================================

export interface TextSegment {
  id: string;
  text: string;
  startOffset: number;
  endOffset: number;
  classification: ArgumentClassification;
  confidence: number;  // 0-1, how confident the classification is
  nodeId: string | null;  // Link to mind map node
  metadata?: {
    keywords?: string[];
    reasoning?: string;
    suggestions?: string[];
  };
}

// ============================================================================
// Mind Map Node Types
// ============================================================================

export type NodeRelationType = 
  | 'supports'           // Key point supports main argument
  | 'elaborates'         // Discussion elaborates on a point
  | 'evidences'          // Evidence supports a claim
  | 'counters'           // Counter argument opposes
  | 'refutes'            // Counter evidence refutes
  | 'synthesizes';       // Discussion synthesizes multiple points

export interface MindMapNode {
  id: string;
  classification: ArgumentClassification;
  content: string;
  summary: string;  // Short summary for node display
  position: { x: number; y: number };
  parentId: string | null;
  childIds: string[];
  segmentIds: string[];  // Links to text segments
  relations: NodeRelation[];
  collapsed: boolean;
  metadata?: {
    createdAt: number;
    updatedAt: number;
    order: number;  // Order among siblings
    depth: number;  // Depth in tree
    strength?: number;  // Argument strength 0-1
    weaknesses?: string[];
    suggestions?: string[];
  };
}

export interface NodeRelation {
  targetId: string;
  type: NodeRelationType;
  label?: string;
  coherenceStrength?: number;  // 0-1, strength of coherence between nodes
}

// Edge between mind map nodes
export interface MindMapEdge {
  id: string;
  source: string;
  target: string;
  relationship: NodeRelationType;
  label?: string;
  coherenceStrength?: number;  // 0-1, strength of coherence between nodes
}

// Coherence strength color mapping
export const COHERENCE_COLORS = {
  strong: '#22C55E',    // Green - strong coherence (0.7-1.0)
  moderate: '#EAB308',  // Yellow - moderate coherence (0.4-0.7)
  weak: '#EF4444',      // Red - weak coherence (0-0.4)
};

export function getCoherenceColor(strength: number): string {
  if (strength >= 0.7) return COHERENCE_COLORS.strong;
  if (strength >= 0.4) return COHERENCE_COLORS.moderate;
  return COHERENCE_COLORS.weak;
}

export function getCoherenceLabel(strength: number): string {
  if (strength >= 0.7) return 'Strong';
  if (strength >= 0.4) return 'Moderate';
  return 'Weak';
}

// ============================================================================
// Mind Map Structure
// ============================================================================

export interface MindMapState {
  nodes: Record<string, MindMapNode>;
  rootId: string | null;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  visibleClassifications: Set<ArgumentClassification>;
  layout: 'tree' | 'radial' | 'force';
}

// ============================================================================
// Sync State
// ============================================================================

export interface SyncState {
  lastTextUpdate: number;
  lastMapUpdate: number;
  pendingTextSync: boolean;
  pendingMapSync: boolean;
  isAnalyzing: boolean;
  isSyncing: boolean;
}

// ============================================================================
// Analysis Result
// ============================================================================

export interface AnalysisResult {
  segments: TextSegment[];
  nodes: Record<string, MindMapNode>;
  rootId: string;
  segmentNodeMap: Record<string, string>;  // segmentId -> nodeId
  nodeSegmentMap: Record<string, string[]>;  // nodeId -> segmentIds
}

// ============================================================================
// Helper Functions
// ============================================================================

export function getClassificationColor(classification: ArgumentClassification): string {
  return CLASSIFICATION_CONFIG[classification]?.color ?? '#6B7280';
}

export function getClassificationBgColor(classification: ArgumentClassification): string {
  return CLASSIFICATION_CONFIG[classification]?.bgColor ?? '#F3F4F6';
}

export function getClassificationLabel(classification: ArgumentClassification): string {
  return CLASSIFICATION_CONFIG[classification]?.label ?? 'Unknown';
}

export function createSegmentId(): string {
  return `seg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

export function createNodeId(): string {
  return `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Get allowed child classifications based on parent classification
export function getAllowedChildTypes(parentType: ArgumentClassification): ArgumentClassification[] {
  switch (parentType) {
    case 'main_argument':
      return ['key_point', 'counter_argument', 'discussion'];
    case 'conclusion':
      return [];  // Conclusions are leaf nodes — they wrap up, not branch out
    case 'key_point':
      return ['supporting_evidence', 'discussion', 'counter_argument'];
    case 'supporting_evidence':
      return ['counter_evidence', 'discussion'];
    case 'discussion':
      return ['key_point', 'supporting_evidence', 'counter_argument', 'draft'];
    case 'counter_argument':
      return ['counter_evidence', 'discussion', 'key_point'];
    case 'counter_evidence':
      return ['discussion', 'supporting_evidence'];
    case 'draft':
      return ['key_point', 'supporting_evidence', 'discussion', 'draft'];
    default:
      return ['key_point', 'supporting_evidence', 'discussion', 'draft'];
  }
}

// Get relation type based on parent and child classifications
export function inferRelationType(
  parentType: ArgumentClassification,
  childType: ArgumentClassification
): NodeRelationType {
  if (childType === 'counter_argument' || childType === 'counter_evidence') {
    return childType === 'counter_argument' ? 'counters' : 'refutes';
  }
  if (childType === 'supporting_evidence') {
    return 'evidences';
  }
  if (childType === 'discussion') {
    return parentType === 'main_argument' ? 'elaborates' : 'synthesizes';
  }
  return 'supports';
}

// Calculate node depth in the tree
export function calculateNodeDepth(
  nodeId: string,
  nodes: Record<string, MindMapNode>
): number {
  const node = nodes[nodeId];
  if (!node || !node.parentId) return 0;
  return 1 + calculateNodeDepth(node.parentId, nodes);
}

// Get all descendant node IDs
export function getDescendantIds(
  nodeId: string,
  nodes: Record<string, MindMapNode>
): string[] {
  const node = nodes[nodeId];
  if (!node) return [];
  
  const descendants: string[] = [];
  for (const childId of node.childIds) {
    descendants.push(childId);
    descendants.push(...getDescendantIds(childId, nodes));
  }
  return descendants;
}

// Get all ancestor node IDs
export function getAncestorIds(
  nodeId: string,
  nodes: Record<string, MindMapNode>
): string[] {
  const node = nodes[nodeId];
  if (!node || !node.parentId) return [];
  
  return [node.parentId, ...getAncestorIds(node.parentId, nodes)];
}
