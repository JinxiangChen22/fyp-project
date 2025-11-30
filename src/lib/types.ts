export type SuggestionType =
  | "topicSentence"
  | "supportingArgument"
  | "counterArgument"
  | "elaboration"
  | "keyword"
  | "prompt"
  | "weakness"
  | "rewrite"
  | "completion";

export interface Suggestion {
  id: string;
  type: SuggestionType;
  text: string;
  sourcePrompt?: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface Draft {
  sessionId: string;
  title: string;
  content: string;
  flowSlice?: string;
  editorSlice?: string;
  depGraph?: DependencyGraph;
  segments?: Segment[];
  segmentNodeMap?: Record<string, string>;
  rootKey?: string | null;
  planState?: PlanState;
  updatedAt: string;
}

export type SegmentLabel =
  | "main"
  | "thesis"
  | "claim"
  | "key"
  | "keyword"
  | "idea"
  | "support"
  | "evidence"
  | "discussion"
  | "counter"
  | string;

export interface Segment {
  id: string;
  label: SegmentLabel;
  text: string;
  start: number;
  end: number;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface DependencyNode {
  prompt: string;
  type: string;
  text?: string;
  parent?: string | null;
  children: string[];
  metadata?: Record<string, unknown>;
  isImplemented?: boolean;
  needsUpdate?: boolean;
  analysis?: {
    supportingEvidence?: string[];
    counterArguments?: string[];
    weaknesses?: string[];
    reasoning?: { step: string; result: string }[];
  };
}

export type DependencyGraph = Record<string, DependencyNode>;

export interface UserProfile {
  username: string;
  condition: string;
}

export interface WritingTaskInfo {
  taskProblem?: string;
  taskDescription?: string;
}

export interface LoginResult {
  status: "success" | "fail";
  message: string;
  preload: boolean;
  editorState?: string;
  flowSlice?: string;
  editorSlice?: string;
  taskProblem?: string;
  taskDescription?: string;
}

export interface DraftResponse {
  status: "success" | "fail";
  message: string;
  editorState?: string;
  flowSlice?: string;
  editorSlice?: string;
  depGraph?: DependencyGraph;
  draft?: Draft;
  planState?: PlanState;
}

export interface SaveDraftPayload {
  username: string;
  condition: string;
  draft: Draft;
}

export interface SuggestionGroup {
  label: string;
  suggestions: Suggestion[];
}

export interface PlanEntity {
  nodeId: string;
  type: string;
  label?: string;
  text: string;
  metadata?: Record<string, unknown>;
  analysis?: {
    supportingEvidence?: string[];
    counterArguments?: string[];
    weaknesses?: string[];
    reasoning?: { step: string; result: string }[];
  };
}

export interface PlanRelationship {
  id: string;
  source: string;
  target: string;
  type: string;
  metadata?: Record<string, unknown>;
}

export interface PlanState {
  entities: Record<string, PlanEntity>;
  relationships: PlanRelationship[];
  updatedAt?: string;
}

export interface GoalAspectSuggestion {
  id: string;
  title: string;
  summary: string;
  rationale?: string;
}

export interface DiscussionPointSuggestion {
  id: string;
  aspectId: string;
  label?: string;
  text: string;
  rationale?: string;
  relationType?: string;
}

export interface SparkSuggestion {
  id: string;
  text: string;
  reason?: string;
  label?: string;
}
