import { DependencyGraph, Segment } from './types';
import { analyzeStrengthWithChildren } from './argumentStrength';
import { analyzeCoherence } from './coherenceSuggestions';
import { analyzeSegmentCohesion, buildCohesionMatrix, calculateLexicalCohesion } from './lexicalCohesion';
import { ClassificationType } from './argumentAnalyzer';

export type PrioritySource = 'node_strength' | 'edge_coherence' | 'segment_cohesion';
export type PriorityLevel = 'critical' | 'high' | 'medium' | 'low';

export interface PriorityItem {
  id: string;
  source: PrioritySource;
  level: PriorityLevel;
  urgency: number;
  title: string;
  description: string;
  action: string;
  preview: string;
  nodeId?: string;
  targetNodeId?: string;
  segmentId?: string;
  segmentIndex?: number;
  coherenceScore?: number;
  nodeType?: ClassificationType;
}

const NODE_STRENGTH_THRESHOLD = 0.65;
const EDGE_COHERENCE_THRESHOLD = 0.55;
const SEGMENT_COHESION_THRESHOLD = 0.4;

function urgencyToLevel(urgency: number): PriorityLevel {
  if (urgency >= 0.75) return 'critical';
  if (urgency >= 0.55) return 'high';
  if (urgency >= 0.35) return 'medium';
  return 'low';
}

function nodeUrgency(score: number): number {
  if (score >= NODE_STRENGTH_THRESHOLD) return 0;
  return Math.min(1, (NODE_STRENGTH_THRESHOLD - score) / NODE_STRENGTH_THRESHOLD);
}

function edgeUrgency(score: number): number {
  if (score >= EDGE_COHERENCE_THRESHOLD) return 0;
  return Math.min(1, (EDGE_COHERENCE_THRESHOLD - score) / EDGE_COHERENCE_THRESHOLD);
}

function segmentUrgency(score: number, isIsolated: boolean): number {
  if (isIsolated) return Math.max(0.7, (SEGMENT_COHESION_THRESHOLD - score) / SEGMENT_COHESION_THRESHOLD);
  if (score >= SEGMENT_COHESION_THRESHOLD) return 0;
  return Math.min(1, (SEGMENT_COHESION_THRESHOLD - score) / SEGMENT_COHESION_THRESHOLD);
}

function truncate(text: string, max = 70): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : t.slice(0, max - 1) + '…';
}

function nodeStrengthDescription(score: number, nodeType: ClassificationType): string {
  const label = nodeType.replace(/_/g, ' ');
  if (score < 0.4)  return `This ${label} has very weak supporting evidence.`;
  if (score < 0.55) return `This ${label} needs stronger evidence or more specific details.`;
  return `This ${label} could be more convincing with additional support.`;
}

function nodeStrengthAction(score: number, nodeType: ClassificationType): string {
  if (nodeType === 'supporting_evidence' || nodeType === 'counter_evidence') {
    return score < 0.4
      ? 'Add statistical data or a credible citation.'
      : 'Increase specificity — add numbers, names, or dates.';
  }
  if (nodeType === 'main_argument' || nodeType === 'key_point') {
    return 'Add child evidence nodes to back up this claim.';
  }
  if (nodeType === 'counter_argument') {
    return 'Provide evidence or a credible source for this counter-argument.';
  }
  return 'Strengthen this section with more detail.';
}

function edgeCoherenceAction(sourceType: ClassificationType, targetType: ClassificationType): string {
  const pair = `${sourceType}→${targetType}`;
  const actions: Partial<Record<string, string>> = {
    'key_point→supporting_evidence': 'Add a transition like "For example," or "Specifically,".',
    'main_argument→key_point':       'Add a transition like "First," or "One key reason is".',
    'key_point→counter_argument':    'Add a concessive marker like "However," or "On the other hand,".',
    'counter_argument→counter_evidence': 'Add "For instance," or "This is evidenced by".',
    'supporting_evidence→key_point': 'Add a summary marker like "Therefore," or "This shows that".',
  };
  return actions[pair] ?? 'Add a discourse marker to make the logical connection explicit.';
}

function segmentAction(isIsolated: boolean): string {
  return isIsolated
    ? 'This sentence shares no key terms with neighbours. Reiterate a keyword from earlier.'
    : 'Strengthen lexical ties — repeat a key term or add a referring expression.';
}

export function buildRevisionPriority(
  depGraph: DependencyGraph,
  segments: Segment[]
): PriorityItem[] {
  const items: PriorityItem[] = [];

  // 1. Node-strength issues
  for (const nodeId of Object.keys(depGraph)) {
    const node = depGraph[nodeId];
    if (!node) continue;
    const nodeType = (node.type as ClassificationType) || 'discussion';
    if (nodeType === 'discussion' || nodeType === 'draft') continue;
    const text = node.text || node.prompt || '';
    if (!text.trim()) continue;

    const analysis = analyzeStrengthWithChildren(nodeId, text, nodeType, depGraph);
    const urgency = nodeUrgency(analysis.score);
    if (urgency <= 0) continue;

    items.push({
      id: `node-${nodeId}`,
      source: 'node_strength',
      level: urgencyToLevel(urgency),
      urgency,
      title: `Weak ${nodeType.replace(/_/g, ' ')}`,
      description: nodeStrengthDescription(analysis.score, nodeType),
      action: nodeStrengthAction(analysis.score, nodeType),
      preview: truncate(text),
      nodeId,
      nodeType,
    });
  }

  // 2. Edge-coherence issues
  for (const sourceId of Object.keys(depGraph)) {
    const sourceNode = depGraph[sourceId];
    if (!sourceNode) continue;
    for (const targetId of sourceNode.children) {
      const targetNode = depGraph[targetId];
      if (!targetNode) continue;
      const sourceType = (sourceNode.type as ClassificationType) || 'discussion';
      const targetType = (targetNode.type as ClassificationType) || 'discussion';
      const sourceText = sourceNode.text || sourceNode.prompt || '';
      const targetText = targetNode.text || targetNode.prompt || '';
      if (!sourceText.trim() || !targetText.trim()) continue;

      const { similarity } = calculateLexicalCohesion(sourceText, targetText);
      const coherenceScore = similarity;
      const analysis = analyzeCoherence(sourceText, targetText, sourceType, targetType, coherenceScore);
      const urgency = edgeUrgency(analysis.score);
      if (urgency <= 0) continue;

      items.push({
        id: `edge-${sourceId}-${targetId}`,
        source: 'edge_coherence',
        level: urgencyToLevel(urgency),
        urgency,
        title: 'Weak logical connection',
        description: `The link from "${truncate(sourceText, 35)}" → "${truncate(targetText, 35)}" lacks coherence.`,
        action: edgeCoherenceAction(sourceType, targetType),
        preview: truncate(`${truncate(sourceText, 30)} → ${truncate(targetText, 30)}`),
        nodeId: sourceId,
        targetNodeId: targetId,
        coherenceScore,
        nodeType: sourceType,
      });
    }
  }

  // 3. Segment-cohesion (BubbleGraph) issues
  if (segments.length >= 2) {
    const matrix = buildCohesionMatrix(segments);
    segments.forEach((segment, index) => {
      const segmentId = segment.id || `segment-${index}`;
      const text = segment.text || '';
      if (!text.trim()) return;

      const analysis = analyzeSegmentCohesion(segmentId, text, segments, matrix);
      const urgency = segmentUrgency(analysis.cohesionScore, analysis.isIsolated);
      if (urgency <= 0) return;

      items.push({
        id: `seg-${segmentId}`,
        source: 'segment_cohesion',
        level: urgencyToLevel(urgency),
        urgency,
        title: analysis.isIsolated
          ? `Isolated sentence (#${index + 1})`
          : `Weak cohesion in sentence #${index + 1}`,
        description: analysis.isIsolated
          ? `Sentence ${index + 1} shares no significant keywords with the rest of the essay.`
          : `Sentence ${index + 1} has weak lexical ties to surrounding sentences.`,
        action: segmentAction(analysis.isIsolated),
        preview: truncate(text),
        segmentId,
        segmentIndex: index,
      });
    });
  }

  items.sort((a, b) => b.urgency - a.urgency);
  return items.slice(0, 20);
}

export function summarizeForLLM(items: PriorityItem[], limit = 8): string {
  if (items.length === 0) return 'No revision issues detected.';
  const labels: Record<PrioritySource, string> = {
    node_strength:    'Node',
    edge_coherence:   'Edge',
    segment_cohesion: 'Sentence',
  };
  return items.slice(0, limit).map((item, i) => {
    const tag = labels[item.source];
    return `${i + 1}. [${tag} · ${item.level}] ${item.title}\n   Excerpt: "${item.preview}"\n   Suggested fix: ${item.action}`;
  }).join('\n');
}

export function hashPriorityItems(items: PriorityItem[], limit = 8): string {
  const body = items.slice(0, limit).map(i => `${i.id}|${i.urgency.toFixed(2)}`).join('§');
  let hash = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) {
    hash ^= body.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function getPriorityLevelColor(level: PriorityLevel): string {
  switch (level) {
    case 'critical': return '#ef4444';
    case 'high':     return '#f97316';
    case 'medium':   return '#f59e0b';
    case 'low':      return '#10b981';
  }
}

export function getPriorityLevelBg(level: PriorityLevel): string {
  switch (level) {
    case 'critical': return '#fef2f2';
    case 'high':     return '#fff7ed';
    case 'medium':   return '#fffbeb';
    case 'low':      return '#f0fdf4';
  }
}

export function getPrioritySourceIcon(source: PrioritySource): string {
  switch (source) {
    case 'node_strength':    return '🧱';
    case 'edge_coherence':   return '🔗';
    case 'segment_cohesion': return '💬';
  }
}

export function getPrioritySourceLabel(source: PrioritySource): string {
  switch (source) {
    case 'node_strength':    return 'Node';
    case 'edge_coherence':   return 'Edge';
    case 'segment_cohesion': return 'Sentence';
  }
}

export function countByLevel(items: PriorityItem[]): Record<PriorityLevel, number> {
  const counts: Record<PriorityLevel, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const item of items) counts[item.level]++;
  return counts;
}
