/**
 * Argument Strength Analysis
 *
 * Based on:
 * - Walton (2006) - "Fundamentals of Critical Argumentation"
 * - Toulmin (1958) - "The Uses of Argument"
 *
 * Evaluates the strength of individual argument nodes based on:
 * 1. Evidence Type (statistical > case-based > opinion)
 * 2. Source Credibility (citations, references)
 * 3. Hedging/Certainty (modal verbs, qualifiers)
 * 4. Specificity (concrete details vs vague claims)
 */

import { ClassificationType } from './argumentAnalyzer';

// ============================================================================
// Types
// ============================================================================

export type StrengthLevel = 'weak' | 'moderate' | 'strong';

export interface StrengthAnalysis {
  score: number;  // 0-1
  level: StrengthLevel;
  dimensions: StrengthDimensions;
  suggestions: StrengthSuggestion[];
}

export interface StrengthDimensions {
  evidenceType: {
    score: number;
    type: 'statistical' | 'case' | 'opinion' | 'none';
    detected: string[];
  };
  sourceCredibility: {
    score: number;
    hasCitation: boolean;
    detected: string[];
  };
  hedging: {
    score: number;  // Higher = more certain
    level: 'uncertain' | 'moderate' | 'certain';
    detected: string[];
  };
  specificity: {
    score: number;
    hasNumbers: boolean;
    hasNames: boolean;
    detected: string[];
  };
}

export interface StrengthSuggestion {
  type: 'add_evidence' | 'add_citation' | 'reduce_hedging' | 'add_specifics';
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  example?: string;
  literatureRef?: string;
}

// ============================================================================
// Detection Patterns
// ============================================================================

// Evidence type indicators
const STATISTICAL_MARKERS = [
  'percent', '%', 'statistics', 'data shows', 'survey', 'study found',
  'research indicates', 'according to data', 'analysis reveals',
  'majority', 'minority', 'average', 'median', 'correlation'
];

const CASE_MARKERS = [
  'for example', 'for instance', 'such as', 'case study', 'specifically',
  'in particular', 'namely', 'consider', 'take the case of', 'illustration'
];

const OPINION_MARKERS = [
  'i think', 'i believe', 'in my opinion', 'personally', 'i feel',
  'it seems', 'arguably', 'one might say', 'some say', 'people think'
];

// Source credibility indicators
const CITATION_MARKERS = [
  'according to', 'research by', 'study by', 'as stated by',
  'published in', 'reported by', 'cited in', 'findings from',
  'et al', '(\\d{4})', 'professor', 'dr\\.', 'university',
  'journal', 'report', 'analysis by'
];

// Hedging indicators (uncertainty markers)
const HEDGING_MARKERS = [
  'might', 'may', 'could', 'possibly', 'perhaps', 'probably',
  'likely', 'unlikely', 'seems', 'appears', 'suggests',
  'somewhat', 'relatively', 'fairly', 'rather', 'quite'
];

// Certainty indicators
const CERTAINTY_MARKERS = [
  'certainly', 'definitely', 'clearly', 'obviously', 'undoubtedly',
  'without doubt', 'absolutely', 'always', 'never', 'must',
  'proven', 'established', 'demonstrated', 'confirmed'
];

// ============================================================================
// Core Analysis Functions
// ============================================================================

/**
 * Analyze the argumentative strength of a text segment
 */
export function analyzeStrength(
  text: string,
  nodeType: ClassificationType
): StrengthAnalysis {
  const normalizedText = text.toLowerCase();

  // Analyze each dimension
  const evidenceType = analyzeEvidenceType(normalizedText);
  const sourceCredibility = analyzeSourceCredibility(normalizedText);
  const hedging = analyzeHedging(normalizedText);
  const specificity = analyzeSpecificity(text); // Keep original case for names

  const dimensions: StrengthDimensions = {
    evidenceType,
    sourceCredibility,
    hedging,
    specificity
  };

  // Calculate overall score with weights based on node type
  const weights = getWeightsForNodeType(nodeType);
  const score = calculateOverallScore(dimensions, weights);

  // Determine level
  const level: StrengthLevel = score < 0.4 ? 'weak' : score < 0.7 ? 'moderate' : 'strong';

  // Generate suggestions
  const suggestions = generateStrengthSuggestions(dimensions, nodeType, score);

  return {
    score,
    level,
    dimensions,
    suggestions
  };
}

/**
 * Analyze evidence type in text
 */
function analyzeEvidenceType(text: string): StrengthDimensions['evidenceType'] {
  const detected: string[] = [];
  let type: 'statistical' | 'case' | 'opinion' | 'none' = 'none';
  let score = 0.2; // Base score

  // Check for statistical evidence (strongest)
  const hasStatistical = STATISTICAL_MARKERS.some(marker => {
    if (text.includes(marker)) {
      detected.push(marker);
      return true;
    }
    return false;
  });

  if (hasStatistical) {
    type = 'statistical';
    score = 0.9;
  } else {
    // Check for case-based evidence
    const hasCase = CASE_MARKERS.some(marker => {
      if (text.includes(marker)) {
        detected.push(marker);
        return true;
      }
      return false;
    });

    if (hasCase) {
      type = 'case';
      score = 0.6;
    } else {
      // Check for opinion markers (weakest)
      const hasOpinion = OPINION_MARKERS.some(marker => {
        if (text.includes(marker)) {
          detected.push(marker);
          return true;
        }
        return false;
      });

      if (hasOpinion) {
        type = 'opinion';
        score = 0.3;
      }
    }
  }

  return { score, type, detected };
}

/**
 * Analyze source credibility
 */
function analyzeSourceCredibility(text: string): StrengthDimensions['sourceCredibility'] {
  const detected: string[] = [];
  let hasCitation = false;

  CITATION_MARKERS.forEach(marker => {
    const regex = new RegExp(marker, 'i');
    if (regex.test(text)) {
      detected.push(marker);
      hasCitation = true;
    }
  });

  // Check for year patterns like (2020) or 2020
  const yearPattern = /\b(19|20)\d{2}\b/;
  if (yearPattern.test(text)) {
    detected.push('year reference');
    hasCitation = true;
  }

  const score = hasCitation ? (detected.length >= 2 ? 0.9 : 0.6) : 0.2;

  return { score, hasCitation, detected };
}

/**
 * Analyze hedging/certainty level
 */
function analyzeHedging(text: string): StrengthDimensions['hedging'] {
  const detected: string[] = [];
  let hedgingCount = 0;
  let certaintyCount = 0;

  HEDGING_MARKERS.forEach(marker => {
    if (text.includes(marker)) {
      detected.push(marker);
      hedgingCount++;
    }
  });

  CERTAINTY_MARKERS.forEach(marker => {
    if (text.includes(marker)) {
      detected.push(marker);
      certaintyCount++;
    }
  });

  // Calculate score: more certainty = higher score, more hedging = lower score
  let score = 0.5; // Neutral baseline
  let level: 'uncertain' | 'moderate' | 'certain' = 'moderate';

  if (certaintyCount > hedgingCount) {
    score = Math.min(0.9, 0.5 + (certaintyCount - hedgingCount) * 0.15);
    level = 'certain';
  } else if (hedgingCount > certaintyCount) {
    score = Math.max(0.2, 0.5 - (hedgingCount - certaintyCount) * 0.1);
    level = 'uncertain';
  }

  return { score, level, detected };
}

/**
 * Analyze specificity (numbers, names, concrete details)
 */
function analyzeSpecificity(text: string): StrengthDimensions['specificity'] {
  const detected: string[] = [];

  // Check for numbers
  const numberPattern = /\b\d+(\.\d+)?%?\b/g;
  const numbers = text.match(numberPattern);
  const hasNumbers = numbers !== null && numbers.length > 0;
  if (hasNumbers) {
    detected.push(...numbers.slice(0, 3));
  }

  // Check for proper nouns (capitalized words not at start of sentence)
  const namePattern = /(?<=[.!?]\s+|\n)[A-Z][a-z]+|(?<=\s)[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g;
  const names = text.match(namePattern);
  const hasNames = names !== null && names.length > 0;
  if (hasNames) {
    detected.push(...names.slice(0, 3));
  }

  // Calculate score
  let score = 0.3; // Base score
  if (hasNumbers) score += 0.3;
  if (hasNames) score += 0.2;
  if (detected.length > 3) score += 0.2;

  return {
    score: Math.min(1, score),
    hasNumbers,
    hasNames,
    detected
  };
}

/**
 * Get dimension weights based on node type
 */
function getWeightsForNodeType(nodeType: ClassificationType): Record<string, number> {
  switch (nodeType) {
    case 'supporting_evidence':
    case 'counter_evidence':
      // Evidence nodes should prioritize actual evidence
      return { evidenceType: 0.4, sourceCredibility: 0.3, hedging: 0.1, specificity: 0.2 };
    case 'main_argument':
    case 'key_point':
      // Claims should be clear and well-supported
      return { evidenceType: 0.2, sourceCredibility: 0.2, hedging: 0.3, specificity: 0.3 };
    case 'counter_argument':
      // Counter arguments need credibility
      return { evidenceType: 0.3, sourceCredibility: 0.3, hedging: 0.2, specificity: 0.2 };
    default:
      return { evidenceType: 0.25, sourceCredibility: 0.25, hedging: 0.25, specificity: 0.25 };
  }
}

/**
 * Calculate overall strength score
 */
function calculateOverallScore(
  dimensions: StrengthDimensions,
  weights: Record<string, number>
): number {
  return (
    dimensions.evidenceType.score * weights.evidenceType +
    dimensions.sourceCredibility.score * weights.sourceCredibility +
    dimensions.hedging.score * weights.hedging +
    dimensions.specificity.score * weights.specificity
  );
}

/**
 * Generate improvement suggestions
 */
function generateStrengthSuggestions(
  dimensions: StrengthDimensions,
  nodeType: ClassificationType,
  overallScore: number
): StrengthSuggestion[] {
  const suggestions: StrengthSuggestion[] = [];

  // Evidence type suggestions
  if (dimensions.evidenceType.score < 0.5) {
    suggestions.push({
      type: 'add_evidence',
      priority: nodeType.includes('evidence') ? 'high' : 'medium',
      title: 'Add Supporting Evidence',
      description: dimensions.evidenceType.type === 'opinion'
        ? 'This reads as personal opinion. Consider adding data or examples to strengthen your argument.'
        : 'Consider adding statistical data or specific examples to support this claim.',
      example: 'Try: "Research shows that..." or "For example, in 2023..."',
      literatureRef: 'Walton (2006) - Evidence strengthens argument acceptability'
    });
  }

  // Source credibility suggestions
  if (dimensions.sourceCredibility.score < 0.5 && nodeType !== 'discussion') {
    suggestions.push({
      type: 'add_citation',
      priority: 'medium',
      title: 'Add Source Reference',
      description: 'Adding credible sources increases the persuasive power of your argument.',
      example: 'Try: "According to [source]..." or "Studies by [researcher] show..."',
      literatureRef: 'Toulmin (1958) - Backing provides authority for warrants'
    });
  }

  // Hedging suggestions
  if (dimensions.hedging.level === 'uncertain' && nodeType === 'main_argument') {
    suggestions.push({
      type: 'reduce_hedging',
      priority: 'medium',
      title: 'Strengthen Your Claim',
      description: 'Your main argument uses uncertain language. Consider making your stance clearer.',
      example: 'Replace "might be" with "is" or provide evidence for your uncertainty',
      literatureRef: 'Biber & Finegan (1989) - Stance markers affect perceived authority'
    });
  }

  // Specificity suggestions
  if (dimensions.specificity.score < 0.5) {
    suggestions.push({
      type: 'add_specifics',
      priority: overallScore < 0.4 ? 'high' : 'low',
      title: 'Add Specific Details',
      description: 'Concrete details make arguments more compelling and memorable.',
      example: 'Add specific numbers, names, dates, or locations',
      literatureRef: 'Walton (2006) - Specificity increases argument relevance'
    });
  }

  // Sort by priority
  const priorityOrder = { high: 0, medium: 1, low: 2 };
  suggestions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  return suggestions.slice(0, 3);
}

// ============================================================================
// Helper Functions for UI
// ============================================================================

/**
 * Get color for strength level
 */
export function getStrengthColor(score: number): string {
  if (score >= 0.7) return '#10b981'; // Green
  if (score >= 0.4) return '#f59e0b'; // Amber
  return '#ef4444'; // Red
}

/**
 * Get border width based on strength (2-6px)
 */
export function getStrengthBorderWidth(score: number): number {
  return 2 + score * 4; // 2px to 6px
}

/**
 * Get human-readable label for strength level
 */
export function getStrengthLevelLabel(level: StrengthLevel): string {
  switch (level) {
    case 'weak': return 'Weak Argument';
    case 'moderate': return 'Moderate Argument';
    case 'strong': return 'Strong Argument';
  }
}

/**
 * Get icon for suggestion type
 */
export function getStrengthSuggestionIcon(type: StrengthSuggestion['type']): string {
  switch (type) {
    case 'add_evidence': return '📊';
    case 'add_citation': return '📚';
    case 'reduce_hedging': return '💪';
    case 'add_specifics': return '🎯';
  }
}

/**
 * Get color for suggestion priority
 */
export function getStrengthPriorityColor(priority: StrengthSuggestion['priority']): string {
  switch (priority) {
    case 'high': return '#ef4444';
    case 'medium': return '#f59e0b';
    case 'low': return '#10b981';
  }
}
