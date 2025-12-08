/**
 * Coherence Suggestion System
 *
 * Based on linguistic research:
 * - Halliday & Hasan (1976) - "Cohesion in English" - lexical cohesion theory
 * - Mann & Thompson (1988) - RST (Rhetorical Structure Theory)
 * - Crossley & McNamara (2010) - cohesion metrics and writing quality
 *
 * This module generates actionable suggestions to improve coherence
 * between argument segments in the mind map.
 */

import { ClassificationType } from './argumentAnalyzer';

// ============================================================================
// Types
// ============================================================================

export type SuggestionType =
  | 'add_transition'      // Add discourse markers
  | 'lexical_cohesion'    // Repeat key terms
  | 'restructure'         // Move to different parent
  | 'elaborate'           // Add more explanation
  | 'strengthen_evidence' // Add supporting details
  | 'clarify_relation';   // Make relationship explicit

export type SuggestionPriority = 'high' | 'medium' | 'low';

export interface CoherenceSuggestion {
  type: SuggestionType;
  priority: SuggestionPriority;
  title: string;
  description: string;
  example?: string;
  literatureRef?: string;
}

export interface CoherenceAnalysis {
  score: number;
  level: 'low' | 'medium' | 'high';
  suggestions: CoherenceSuggestion[];
  diagnosis: CoherenceDiagnosis;
}

export interface CoherenceDiagnosis {
  hasTransitionWord: boolean;
  lexicalOverlap: number;
  sharedKeywords: string[];
  missingKeywords: string[];
  relationStrength: 'weak' | 'moderate' | 'strong';
  relationshipType: string;
}

// ============================================================================
// Constants - Discourse Markers by RST Relation Type
// ============================================================================

export const TRANSITION_WORDS_BY_RELATION: Record<string, string[]> = {
  // Elaboration relations (Halliday & Hasan's "extension")
  elaboration: [
    'for example', 'for instance', 'specifically', 'in particular',
    'namely', 'such as', 'including', 'especially'
  ],
  // Result/Cause relations (RST cause-effect)
  cause: [
    'therefore', 'thus', 'hence', 'consequently', 'as a result',
    'because', 'since', 'due to', 'owing to', 'for this reason'
  ],
  // Continuation/Addition relations (Halliday & Hasan's "addition")
  addition: [
    'furthermore', 'moreover', 'additionally', 'in addition',
    'also', 'besides', 'what is more', 'equally important'
  ],
  // Contrast relations (RST contrast/antithesis)
  contrast: [
    'however', 'nevertheless', 'nonetheless', 'on the other hand',
    'in contrast', 'conversely', 'although', 'despite', 'yet', 'but'
  ],
  // Summary relations
  summary: [
    'in conclusion', 'to summarize', 'in summary', 'overall',
    'in brief', 'to conclude', 'finally', 'ultimately'
  ],
  // Evidence relations
  evidence: [
    'according to', 'based on', 'research shows', 'studies indicate',
    'data suggests', 'evidence shows', 'as demonstrated by'
  ]
};

// All transition words flattened
export const ALL_TRANSITION_WORDS = Object.values(TRANSITION_WORDS_BY_RELATION).flat();

// ============================================================================
// Core Analysis Functions
// ============================================================================

/**
 * Analyze coherence between two text segments and generate suggestions
 */
export function analyzeCoherence(
  sourceText: string,
  targetText: string,
  sourceType: ClassificationType,
  targetType: ClassificationType,
  coherenceScore: number
): CoherenceAnalysis {
  const diagnosis = diagnoseCoherence(sourceText, targetText, sourceType, targetType);
  const suggestions = generateSuggestions(diagnosis, sourceType, targetType, coherenceScore);

  return {
    score: coherenceScore,
    level: coherenceScore < 0.4 ? 'low' : coherenceScore < 0.7 ? 'medium' : 'high',
    suggestions,
    diagnosis
  };
}

/**
 * Diagnose why coherence might be low
 */
function diagnoseCoherence(
  sourceText: string,
  targetText: string,
  sourceType: ClassificationType,
  targetType: ClassificationType
): CoherenceDiagnosis {
  const sourceNorm = sourceText.toLowerCase();
  const targetNorm = targetText.toLowerCase();

  // Check for transition words
  const hasTransitionWord = ALL_TRANSITION_WORDS.some(tw => sourceNorm.includes(tw));

  // Calculate lexical overlap
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had',
    'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'can',
    'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
    'and', 'but', 'or', 'if', 'because', 'while', 'although', 'this', 'that', 'it', 'its'
  ]);

  const getKeywords = (text: string) =>
    text.replace(/[^\w\s]/g, '').split(/\s+/)
      .filter(w => w.length > 3 && !stopWords.has(w));

  const sourceKeywords = new Set(getKeywords(sourceNorm));
  const targetKeywords = new Set(getKeywords(targetNorm));

  const sharedKeywords = [...sourceKeywords].filter(w => targetKeywords.has(w));
  const missingKeywords = [...targetKeywords].filter(w => !sourceKeywords.has(w)).slice(0, 5);

  const union = new Set([...sourceKeywords, ...targetKeywords]);
  const lexicalOverlap = union.size > 0 ? sharedKeywords.length / union.size : 0;

  // Determine relation strength based on type pairing
  const relationStrength = getRelationStrength(sourceType, targetType);
  const relationshipType = getRelationshipType(sourceType, targetType);

  return {
    hasTransitionWord,
    lexicalOverlap,
    sharedKeywords,
    missingKeywords,
    relationStrength,
    relationshipType
  };
}

/**
 * Get the expected relation strength based on argument types
 */
function getRelationStrength(
  sourceType: ClassificationType,
  targetType: ClassificationType
): 'weak' | 'moderate' | 'strong' {
  // Strong relations (direct support)
  if (
    (sourceType === 'supporting_evidence' && targetType === 'key_point') ||
    (sourceType === 'key_point' && targetType === 'main_argument') ||
    (sourceType === 'counter_evidence' && targetType === 'counter_argument')
  ) {
    return 'strong';
  }

  // Moderate relations
  if (
    (sourceType === 'discussion' && targetType === 'key_point') ||
    (sourceType === 'supporting_evidence' && targetType === 'main_argument')
  ) {
    return 'moderate';
  }

  return 'weak';
}

/**
 * Get the rhetorical relationship type name
 */
function getRelationshipType(
  sourceType: ClassificationType,
  targetType: ClassificationType
): string {
  if (sourceType === 'supporting_evidence') return 'Evidence → Claim';
  if (sourceType === 'key_point') return 'Support → Thesis';
  if (sourceType === 'counter_argument') return 'Counter → Argument';
  if (sourceType === 'counter_evidence') return 'Refutation';
  if (sourceType === 'discussion') return 'Elaboration';
  return 'General Connection';
}

// ============================================================================
// Suggestion Generation
// ============================================================================

/**
 * Generate actionable suggestions based on diagnosis
 */
function generateSuggestions(
  diagnosis: CoherenceDiagnosis,
  sourceType: ClassificationType,
  targetType: ClassificationType,
  coherenceScore: number
): CoherenceSuggestion[] {
  const suggestions: CoherenceSuggestion[] = [];

  // 1. Transition word suggestions
  if (!diagnosis.hasTransitionWord) {
    const transitionSuggestion = getTransitionSuggestion(sourceType, targetType);
    if (transitionSuggestion) {
      suggestions.push(transitionSuggestion);
    }
  }

  // 2. Lexical cohesion suggestions
  if (diagnosis.lexicalOverlap < 0.15 && diagnosis.missingKeywords.length > 0) {
    suggestions.push({
      type: 'lexical_cohesion',
      priority: coherenceScore < 0.4 ? 'high' : 'medium',
      title: 'Strengthen Lexical Cohesion',
      description: `This segment doesn't share key vocabulary with its parent. Consider incorporating these key terms to create stronger thematic connections.`,
      example: `Try using terms like: "${diagnosis.missingKeywords.slice(0, 3).join('", "')}"`,
      literatureRef: 'Halliday & Hasan (1976) - Lexical cohesion creates text unity through vocabulary chains'
    });
  }

  // 3. Elaboration suggestions for evidence
  if (sourceType === 'supporting_evidence' && coherenceScore < 0.5) {
    suggestions.push({
      type: 'elaborate',
      priority: 'medium',
      title: 'Explain Evidence Connection',
      description: 'Add a brief explanation of how this evidence supports the argument. Don\'t assume the reader will make the connection.',
      example: 'Add: "This demonstrates that..." or "This evidence shows..."',
      literatureRef: 'Crossley & McNamara (2010) - Explicit connections improve perceived coherence'
    });
  }

  // 4. Counter-argument suggestions
  if (sourceType === 'counter_argument' && !diagnosis.hasTransitionWord) {
    suggestions.push({
      type: 'clarify_relation',
      priority: 'high',
      title: 'Signal the Counter-Argument',
      description: 'Counter-arguments need clear signals to show the reader you\'re presenting an opposing view.',
      example: 'Start with: "However,", "On the other hand,", or "Critics argue that..."',
      literatureRef: 'Mann & Thompson (1988) - Contrast relations require explicit marking'
    });
  }

  // 5. Restructure suggestion for very low coherence
  if (coherenceScore < 0.3 && diagnosis.lexicalOverlap < 0.1) {
    suggestions.push({
      type: 'restructure',
      priority: 'high',
      title: 'Consider Restructuring',
      description: 'This segment has very low connection to its parent. It might belong under a different argument or need to be rewritten to fit better.',
      example: 'Ask: "Does this point directly support the parent argument, or would it fit better elsewhere?"',
      literatureRef: 'RST Theory - Coherent text has clear hierarchical relationships'
    });
  }

  // 6. Strengthen evidence suggestion
  if (sourceType === 'supporting_evidence' && diagnosis.sharedKeywords.length < 2) {
    suggestions.push({
      type: 'strengthen_evidence',
      priority: coherenceScore < 0.4 ? 'high' : 'low',
      title: 'Connect Evidence to Claim',
      description: 'The evidence should clearly relate to the claim it supports. Use similar terminology to make the connection obvious.',
      example: `Reference the main concept: "${diagnosis.missingKeywords[0] || 'the key idea'}" in your evidence.`,
      literatureRef: 'Toulmin Model - Evidence must clearly warrant the claim'
    });
  }

  // Sort by priority
  const priorityOrder: Record<SuggestionPriority, number> = { high: 0, medium: 1, low: 2 };
  suggestions.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  return suggestions.slice(0, 3); // Return top 3 suggestions
}

/**
 * Get appropriate transition word suggestion based on argument types
 */
function getTransitionSuggestion(
  sourceType: ClassificationType,
  targetType: ClassificationType
): CoherenceSuggestion | null {
  let relationCategory: keyof typeof TRANSITION_WORDS_BY_RELATION;
  let description: string;

  // Determine which type of transition word to suggest
  if (sourceType === 'supporting_evidence') {
    relationCategory = 'evidence';
    description = 'Evidence segments benefit from explicit markers that signal their supporting role.';
  } else if (sourceType === 'counter_argument' || sourceType === 'counter_evidence') {
    relationCategory = 'contrast';
    description = 'Counter-arguments need contrast markers to clearly signal the opposing viewpoint.';
  } else if (sourceType === 'key_point' && targetType === 'main_argument') {
    relationCategory = 'cause';
    description = 'Key points should show how they lead to or support the main argument.';
  } else if (sourceType === 'discussion') {
    relationCategory = 'elaboration';
    description = 'Discussion segments should signal that they are expanding on the previous point.';
  } else {
    relationCategory = 'addition';
    description = 'Adding a transition word helps readers follow the logical flow of your argument.';
  }

  const words = TRANSITION_WORDS_BY_RELATION[relationCategory];
  const exampleWords = words.slice(0, 3).join('", "');

  return {
    type: 'add_transition',
    priority: 'high',
    title: 'Add a Transition Word',
    description,
    example: `Consider starting with: "${exampleWords}"`,
    literatureRef: 'Halliday & Hasan (1976) - Conjunctive cohesion signals logical relationships'
  };
}

// ============================================================================
// Helper Functions for UI
// ============================================================================

/**
 * Get color for suggestion priority
 */
export function getSuggestionPriorityColor(priority: SuggestionPriority): string {
  switch (priority) {
    case 'high': return '#ef4444'; // Red
    case 'medium': return '#f59e0b'; // Amber
    case 'low': return '#10b981'; // Green
  }
}

/**
 * Get icon name for suggestion type
 */
export function getSuggestionIcon(type: SuggestionType): string {
  switch (type) {
    case 'add_transition': return '🔗';
    case 'lexical_cohesion': return '📝';
    case 'restructure': return '🔄';
    case 'elaborate': return '💡';
    case 'strengthen_evidence': return '📊';
    case 'clarify_relation': return '🎯';
  }
}

/**
 * Get human-readable label for coherence level
 */
export function getCoherenceLevelLabel(level: 'low' | 'medium' | 'high'): string {
  switch (level) {
    case 'low': return 'Weak Connection';
    case 'medium': return 'Moderate Connection';
    case 'high': return 'Strong Connection';
  }
}

// ============================================================================
// Quick Fix Functions
// ============================================================================

/**
 * Get recommended transition word based on source argument type
 * Returns a single best transition word for the Quick Fix feature
 */
export function getRecommendedTransition(
  sourceType: ClassificationType,
  targetType: ClassificationType
): { word: string; category: string } {
  // Counter arguments/evidence need contrast markers
  if (sourceType === 'counter_argument' || sourceType === 'counter_evidence') {
    return { word: 'However', category: 'contrast' };
  }

  // Evidence needs evidence markers
  if (sourceType === 'supporting_evidence') {
    return { word: 'For example', category: 'evidence' };
  }

  // Key points supporting main argument need cause/result markers
  if (sourceType === 'key_point' && targetType === 'main_argument') {
    return { word: 'Therefore', category: 'cause' };
  }

  // Discussion/elaboration
  if (sourceType === 'discussion') {
    return { word: 'Specifically', category: 'elaboration' };
  }

  // Default: addition marker
  return { word: 'Furthermore', category: 'addition' };
}

/**
 * Apply transition word to text
 * Inserts the transition word at the beginning of the text
 */
export function applyTransitionToText(text: string, transition: string): string {
  const trimmed = text.trim();
  if (!trimmed) return transition + ', ';

  // Check if text already starts with a transition word
  const lowerText = trimmed.toLowerCase();
  const hasExistingTransition = ALL_TRANSITION_WORDS.some(tw => lowerText.startsWith(tw));
  if (hasExistingTransition) {
    return trimmed; // Don't add another transition
  }

  // Capitalize first letter of original text becomes lowercase after transition
  const firstChar = trimmed[0];
  const restOfText = trimmed.slice(1);
  const modifiedText = firstChar.toLowerCase() + restOfText;

  return `${transition}, ${modifiedText}`;
}
