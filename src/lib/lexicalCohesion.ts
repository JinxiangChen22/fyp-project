/**
 * Lexical Cohesion Analysis
 *
 * Based on Halliday & Hasan (1976) - "Cohesion in English"
 *
 * Lexical cohesion is created through:
 * 1. Reiteration - repetition, synonymy, superordinate terms
 * 2. Collocation - words that tend to co-occur
 *
 * This module calculates cohesion between text segments to identify:
 * - Strongly connected paragraphs (clustered together)
 * - Isolated paragraphs (lacking lexical ties to others)
 */

import { Segment } from './types';

// ============================================================================
// Types
// ============================================================================

export interface CohesionAnalysis {
  segmentId: string;
  cohesionScore: number;  // 0-1, average similarity to other segments
  isIsolated: boolean;    // true if below isolation threshold
  connections: CohesionConnection[];
  sharedKeywords: string[];
  suggestions: CohesionSuggestion[];
}

export interface CohesionConnection {
  targetId: string;
  similarity: number;
  sharedTerms: string[];
}

export interface CohesionSuggestion {
  type: 'add_keyword' | 'add_reference' | 'add_transition';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  suggestedTerms?: string[];
  example?: string;
  literatureRef?: string;
}

export interface CohesionMatrix {
  segments: string[];  // segment IDs
  matrix: number[][];  // similarity matrix
  isolated: string[];  // IDs of isolated segments
}

// ============================================================================
// Constants
// ============================================================================

// Threshold for considering a segment "isolated"
// Lowered from 0.15 to 0.05 based on typical Jaccard similarity values in argumentative text
const ISOLATION_THRESHOLD = 0.05;

// Minimum similarity to form a connection
const CONNECTION_THRESHOLD = 0.02;

// Score amplification factor - raw Jaccard scores are typically very low (0.02-0.15)
// We amplify them to make the UI more meaningful while preserving relative ordering
// Formula: amplified = min(1, raw * AMPLIFICATION_FACTOR)
const AMPLIFICATION_FACTOR = 10;

// Stop words to exclude from keyword extraction (English)
const ENGLISH_STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing',
  'will', 'would', 'could', 'should', 'may', 'might', 'can', 'must',
  'shall', 'need', 'dare', 'ought', 'used', 'to', 'of', 'in', 'for',
  'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through', 'during',
  'before', 'after', 'above', 'below', 'between', 'under', 'again',
  'further', 'then', 'once', 'here', 'there', 'when', 'where', 'why',
  'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
  'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
  'just', 'also', 'now', 'and', 'but', 'or', 'if', 'because', 'while',
  'although', 'this', 'that', 'these', 'those', 'it', 'its', 'they',
  'them', 'their', 'theirs', 'we', 'us', 'our', 'ours', 'you', 'your',
  'yours', 'he', 'him', 'his', 'she', 'her', 'hers', 'i', 'me', 'my',
  'mine', 'who', 'whom', 'whose', 'which', 'what', 'any', 'both',
  'however', 'therefore', 'thus', 'hence', 'moreover', 'furthermore',
  'additionally', 'first', 'second', 'third', 'finally', 'next', 'last',
  'one', 'two', 'three', 'many', 'much', 'something', 'anything',
  'everything', 'nothing', 'someone', 'anyone', 'everyone', 'noone'
]);

// Chinese stop words (common function words, particles, etc.)
const CHINESE_STOP_WORDS = new Set([
  '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '一个',
  '上', '也', '很', '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好',
  '自己', '这', '那', '她', '他', '它', '们', '这个', '那个', '什么', '怎么',
  '为什么', '哪', '哪个', '哪里', '谁', '多少', '几', '如何', '怎样',
  '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '哈', '嘿', '喂',
  '但', '但是', '然而', '不过', '可是', '而', '而且', '并且', '或者', '还是',
  '因为', '所以', '因此', '如果', '虽然', '尽管', '即使', '无论', '不管',
  '把', '被', '给', '对', '向', '从', '比', '跟', '与', '及', '以',
  '这样', '那样', '这么', '那么', '如此', '非常', '十分', '特别', '更', '最',
  '能', '可以', '应该', '必须', '需要', '想', '要', '得', '地', '之',
  '个', '些', '种', '件', '只', '次', '下', '点', '等', '等等'
]);

// Combined stop words
const STOP_WORDS = new Set([...ENGLISH_STOP_WORDS, ...CHINESE_STOP_WORDS]);

// Common academic/argumentative collocations
const COLLOCATION_PAIRS: [string, string][] = [
  ['research', 'study'],
  ['research', 'findings'],
  ['evidence', 'support'],
  ['evidence', 'shows'],
  ['data', 'analysis'],
  ['argument', 'claim'],
  ['argument', 'evidence'],
  ['conclusion', 'evidence'],
  ['theory', 'practice'],
  ['cause', 'effect'],
  ['problem', 'solution'],
  ['advantage', 'disadvantage'],
  ['positive', 'negative'],
  ['increase', 'decrease'],
];

// ============================================================================
// Core Analysis Functions
// ============================================================================

/**
 * Extract meaningful keywords from text
 * Based on Halliday & Hasan's lexical items (content words)
 */
export function extractKeywords(text: string): string[] {
  const normalized = text.toLowerCase();
  const words = normalized
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word =>
      word.length > 2 &&
      !STOP_WORDS.has(word) &&
      !/^\d+$/.test(word)
    );

  // Count word frequency
  const wordCount = new Map<string, number>();
  words.forEach(word => {
    wordCount.set(word, (wordCount.get(word) || 0) + 1);
  });

  // Return unique words sorted by frequency
  return Array.from(wordCount.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word);
}

/**
 * Calculate Jaccard similarity between two sets of keywords
 * Core measure for lexical reiteration (Halliday & Hasan 1976)
 */
export function calculateJaccardSimilarity(
  keywords1: string[],
  keywords2: string[]
): number {
  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);

  const intersection = new Set([...set1].filter(x => set2.has(x)));
  const union = new Set([...set1, ...set2]);

  if (union.size === 0) return 0;
  return intersection.size / union.size;
}

/**
 * Check for collocation relationships
 * Based on Halliday & Hasan's collocation as cohesive device
 */
export function calculateCollocationBonus(
  keywords1: string[],
  keywords2: string[]
): number {
  let bonus = 0;
  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);

  for (const [word1, word2] of COLLOCATION_PAIRS) {
    if ((set1.has(word1) && set2.has(word2)) ||
        (set1.has(word2) && set2.has(word1))) {
      bonus += 0.1;
    }
  }

  return Math.min(bonus, 0.3); // Cap at 0.3
}

/**
 * Calculate lexical cohesion between two segments
 */
export function calculateLexicalCohesion(
  text1: string,
  text2: string
): { similarity: number; sharedTerms: string[] } {
  const keywords1 = extractKeywords(text1);
  const keywords2 = extractKeywords(text2);

  // Find shared terms (reiteration)
  const sharedTerms = keywords1.filter(k => keywords2.includes(k));

  // Calculate base similarity
  const jaccardSim = calculateJaccardSimilarity(keywords1, keywords2);

  // Add collocation bonus
  const collocationBonus = calculateCollocationBonus(keywords1, keywords2);

  // Combined similarity
  const similarity = Math.min(1, jaccardSim + collocationBonus);

  return { similarity, sharedTerms };
}

/**
 * Build cohesion matrix for all segments
 */
export function buildCohesionMatrix(segments: Segment[]): CohesionMatrix {
  const n = segments.length;
  const segmentIds = segments.map(s => s.id || `segment-${segments.indexOf(s)}`);
  const matrix: number[][] = Array(n).fill(null).map(() => Array(n).fill(0));

  // Calculate pairwise similarities
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const { similarity } = calculateLexicalCohesion(
        segments[i].text || '',
        segments[j].text || ''
      );
      matrix[i][j] = similarity;
      matrix[j][i] = similarity;
    }
    matrix[i][i] = 1; // Self-similarity is 1
  }

  // Find isolated segments
  const isolated: string[] = [];
  for (let i = 0; i < n; i++) {
    const avgSimilarity = calculateAverageSimilarity(matrix[i], i);
    if (avgSimilarity < ISOLATION_THRESHOLD) {
      isolated.push(segmentIds[i]);
    }
  }

  return { segments: segmentIds, matrix, isolated };
}

/**
 * Calculate average similarity for a row (excluding self)
 */
function calculateAverageSimilarity(row: number[], selfIndex: number): number {
  const others = row.filter((_, i) => i !== selfIndex);
  if (others.length === 0) return 0;
  return others.reduce((sum, val) => sum + val, 0) / others.length;
}

/**
 * Analyze cohesion for a single segment
 * @param segmentId - The segment identifier
 * @param segmentText - The text content of the segment
 * @param allSegments - All segments for comparison
 * @param knownIndexOrMatrix - Either the known index of the segment, or a pre-computed cohesion matrix
 */
export function analyzeSegmentCohesion(
  segmentId: string,
  segmentText: string,
  allSegments: Segment[],
  knownIndexOrMatrix?: number | CohesionMatrix
): CohesionAnalysis {
  // Determine segment index
  let segmentIndex: number;
  let matrix: CohesionMatrix;

  if (typeof knownIndexOrMatrix === 'number') {
    // Index was directly provided
    segmentIndex = knownIndexOrMatrix;
    matrix = buildCohesionMatrix(allSegments);
  } else {
    // Try to find index by ID matching
    segmentIndex = allSegments.findIndex((s, i) => {
      const sId = s.id || `segment-${i}`;
      return sId === segmentId;
    });
    matrix = knownIndexOrMatrix || buildCohesionMatrix(allSegments);
  }

  if (segmentIndex === -1 || segmentIndex >= allSegments.length) {
    return {
      segmentId,
      cohesionScore: 0,
      isIsolated: true,
      connections: [],
      sharedKeywords: [],
      suggestions: []
    };
  }

  // Calculate connections
  const connections: CohesionConnection[] = [];
  const allSharedKeywords = new Set<string>();

  allSegments.forEach((segment, i) => {
    if (i === segmentIndex) return;

    const targetId = segment.id || `segment-${i}`;
    const rawSimilarity = matrix.matrix[segmentIndex][i];

    if (rawSimilarity >= CONNECTION_THRESHOLD) {
      const { sharedTerms } = calculateLexicalCohesion(
        segmentText,
        segment.text || ''
      );

      // Amplify similarity for display purposes
      const amplifiedSimilarity = Math.min(1, rawSimilarity * AMPLIFICATION_FACTOR);

      connections.push({
        targetId,
        similarity: amplifiedSimilarity,
        sharedTerms
      });

      sharedTerms.forEach(term => allSharedKeywords.add(term));
    }
  });

  // Sort connections by similarity
  connections.sort((a, b) => b.similarity - a.similarity);

  // Calculate overall cohesion score (raw, for isolation check)
  const rawCohesionScore = calculateAverageSimilarity(
    matrix.matrix[segmentIndex],
    segmentIndex
  );

  // Amplify cohesion score for display
  const cohesionScore = Math.min(1, rawCohesionScore * AMPLIFICATION_FACTOR);

  // Check if isolated (use raw score for accurate determination)
  const isIsolated = rawCohesionScore < ISOLATION_THRESHOLD;

  // Generate suggestions
  const suggestions = generateCohesionSuggestions(
    segmentText,
    allSegments,
    segmentIndex,
    isIsolated,
    Array.from(allSharedKeywords)
  );

  return {
    segmentId,
    cohesionScore,
    isIsolated,
    connections: connections.slice(0, 5), // Top 5 connections
    sharedKeywords: Array.from(allSharedKeywords).slice(0, 10),
    suggestions
  };
}

/**
 * Generate improvement suggestions for a segment
 */
function generateCohesionSuggestions(
  segmentText: string,
  allSegments: Segment[],
  segmentIndex: number,
  isIsolated: boolean,
  sharedKeywords: string[]
): CohesionSuggestion[] {
  const suggestions: CohesionSuggestion[] = [];
  const segmentKeywords = extractKeywords(segmentText);

  // Find keywords from other segments that could be referenced
  const otherKeywords = new Set<string>();
  allSegments.forEach((segment, i) => {
    if (i !== segmentIndex) {
      extractKeywords(segment.text || '').forEach(k => otherKeywords.add(k));
    }
  });

  // Keywords in other segments but not in this one
  const missingKeywords = Array.from(otherKeywords)
    .filter(k => !segmentKeywords.includes(k))
    .slice(0, 5);

  if (isIsolated) {
    // High priority suggestions for isolated segments
    suggestions.push({
      type: 'add_keyword',
      priority: 'high',
      title: 'Add Shared Vocabulary',
      description: 'This paragraph lacks lexical ties to others. Consider using key terms from related paragraphs.',
      suggestedTerms: missingKeywords.slice(0, 3),
      example: missingKeywords.length > 0
        ? `Consider incorporating: "${missingKeywords.slice(0, 3).join('", "')}"`
        : 'Use vocabulary from your main argument throughout.',
      literatureRef: 'Halliday & Hasan (1976) - Lexical reiteration creates textual cohesion'
    });

    suggestions.push({
      type: 'add_reference',
      priority: 'high',
      title: 'Add Backward Reference',
      description: 'Connect this paragraph to previous ideas using explicit references.',
      example: 'Add phrases like "As mentioned earlier...", "Building on this point...", "This relates to..."',
      literatureRef: 'Halliday & Hasan (1976) - Reference as cohesive device'
    });
  }

  if (sharedKeywords.length < 2) {
    suggestions.push({
      type: 'add_transition',
      priority: isIsolated ? 'high' : 'medium',
      title: 'Strengthen Transitions',
      description: 'Add transitional phrases to connect this paragraph to the overall argument.',
      example: 'Use connectives: "Furthermore...", "In contrast...", "Consequently..."',
      literatureRef: 'Halliday & Hasan (1976) - Conjunction as cohesive tie'
    });
  }

  if (!isIsolated && missingKeywords.length > 0) {
    suggestions.push({
      type: 'add_keyword',
      priority: 'low',
      title: 'Consider Additional Key Terms',
      description: 'These terms appear in related paragraphs and could strengthen connections.',
      suggestedTerms: missingKeywords,
      literatureRef: 'Halliday & Hasan (1976) - Collocation as cohesive device'
    });
  }

  return suggestions;
}

/**
 * Get all isolated segments from a set of segments
 */
export function getIsolatedSegments(segments: Segment[]): string[] {
  const matrix = buildCohesionMatrix(segments);
  return matrix.isolated;
}

/**
 * Calculate force strengths for D3 force simulation
 * Returns values suitable for D3 force-directed layout
 */
export function calculateForceStrengths(
  segments: Segment[]
): { nodes: Array<{ id: string; cohesion: number }>; links: Array<{ source: string; target: string; strength: number }> } {
  const matrix = buildCohesionMatrix(segments);
  const n = segments.length;

  // Create nodes with cohesion scores
  const nodes = segments.map((segment, i) => ({
    id: segment.id || `segment-${i}`,
    cohesion: calculateAverageSimilarity(matrix.matrix[i], i)
  }));

  // Create links for segments with significant similarity
  const links: Array<{ source: string; target: string; strength: number }> = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const similarity = matrix.matrix[i][j];
      if (similarity >= CONNECTION_THRESHOLD) {
        links.push({
          source: matrix.segments[i],
          target: matrix.segments[j],
          strength: similarity
        });
      }
    }
  }

  return { nodes, links };
}

// ============================================================================
// Helper Functions for UI
// ============================================================================

/**
 * Get color based on cohesion score (already amplified)
 */
export function getCohesionColor(score: number): string {
  if (score >= 0.6) return '#10b981'; // Green - well connected
  if (score >= 0.35) return '#f59e0b'; // Amber - moderate
  return '#ef4444'; // Red - isolated
}

/**
 * Get label for cohesion level (already amplified)
 */
export function getCohesionLabel(score: number): string {
  if (score >= 0.6) return 'Well Connected';
  if (score >= 0.35) return 'Moderate Connection';
  return 'Isolated';
}

/**
 * Get icon for suggestion type
 */
export function getCohesionSuggestionIcon(type: CohesionSuggestion['type']): string {
  switch (type) {
    case 'add_keyword': return '🔗';
    case 'add_reference': return '↩️';
    case 'add_transition': return '➡️';
  }
}
