import {
  DependencyGraph,
  DiscussionPointSuggestion,
  Draft,
  DraftResponse,
  GoalAspectSuggestion,
  LoginResult,
  PlanEntity,
  PlanRelationship,
  PlanState,
  SaveDraftPayload,
  Segment,
  Suggestion
} from "./types";

const DEFAULT_BASE_URL = "http://127.0.0.1:5000";

function resolveBaseUrl() {
  const env = process.env.NEXT_PUBLIC_VISAR_API_URL?.trim();
  if (!env) {
    return DEFAULT_BASE_URL;
  }
  return env.replace(/\/+$/, "");
}

const API_BASE = resolveBaseUrl();

async function sendJson<T>(path: string, body: unknown, method: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await response.json();
  if (!response.ok) {
    const message =
      typeof data?.message === "string"
        ? data.message
        : `Request to ${path} failed with status ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  return await sendJson<T>(path, body, "POST");
}

async function putJson<T>(path: string, body: unknown): Promise<T> {
  return await sendJson<T>(path, body, "PUT");
}

async function deleteJson<T>(path: string, body: unknown): Promise<T> {
  return await sendJson<T>(path, body, "DELETE");
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`);
  if (!response.ok) {
    throw new Error(`Request to ${path} failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

export async function signupUser(payload: {
  username: string;
  password: string;
  condition: string;
}): Promise<LoginResult> {
  const result = await postJson<LoginResult>("/signup", payload);
  if (result.status === "fail") {
    throw new Error(result.message ?? "Unable to sign up.");
  }
  return result;
}

export async function loginUser(payload: {
  username: string;
  password: string;
  condition: string;
}): Promise<LoginResult> {
  const result = await postJson<LoginResult>("/login", payload);
  if (result.status === "fail") {
    throw new Error(result.message ?? "Unable to login.");
  }
  return result;
}

export async function loadLatestDraft(payload: {
  username: string;
}): Promise<DraftResponse> {
  return await postJson<DraftResponse>("/loadDraft", payload);
}

export async function saveDraft(payload: SaveDraftPayload): Promise<void> {
  const { username, condition, draft } = payload;
  const planState = draft.planState ?? { entities: {}, relationships: [] };
  const requestBody = {
    username,
    condition,
    sessionId: draft.sessionId,
    draft: {
      title: draft.title,
      content: draft.content,
      segments: draft.segments ?? [],
      segmentNodeMap: draft.segmentNodeMap ?? {},
      rootKey: draft.rootKey ?? null,
      planState
    },
    depGraph: draft.depGraph ?? {},
    planState,
    editorState: draft.content,
    flowSlice: draft.flowSlice ?? "",
    editorSlice: draft.editorSlice ?? ""
  };

  const result = await postJson<{ status: string; message: string }>(
    "/saveDraft",
    requestBody
  );

  if (result.status === "fail") {
    throw new Error(result.message ?? "Unable to save draft.");
  }
}

export async function fetchTopicSentence(prompt: string) {
  const result = await postJson<{ response: string }>(
    "/implementTopicSentence",
    { prompt }
  );
  return result.response.trim();
}

export async function fetchSupportingArgument(prompt: string, context: string) {
  const result = await postJson<{ response: string }>(
    "/implementSupportingArgument",
    { prompt, context }
  );
  return result.response.trim();
}

export async function fetchCounterArgument(prompt: string, context: string) {
  const result = await postJson<{ response: string }>(
    "/implementCounterArgument",
    { prompt, context }
  );
  return result.response.trim();
}

export async function fetchElaboration(prompt: string, context: string) {
  const result = await postJson<{ response: string }>(
    "/implementElaboration",
    { prompt, context }
  );
  return result.response.trim();
}

export async function fetchKeywordSentence(prompt: string, context: string) {
  const result = await postJson<{ response: string }>(
    "/implementKeyword",
    { prompt, context }
  );
  return result.response.trim();
}

export async function fetchKeywords(prompt: string) {
  const result = await postJson<{ response: string[] }>("/keyword", { prompt });
  return result.response;
}

export async function fetchDiscussionPrompts(
  keywords: string[],
  context: string
) {
  const result = await postJson<{
    response: { keyword: string; prompt: string }[];
  }>("/prompts", { keywords, context });
  return result.response;
}

export async function fetchWeaknesses(context: string) {
  const result = await postJson<{ response: string[] }>(
    "/getWeakness",
    { context }
  );
  return result.response;
}

export async function fetchSupportingEvidence(context: string) {
  const result = await postJson<{ response: string[] }>(
    "/supportingArguments",
    { context }
  );
  return result.response;
}

export async function fetchCounterArguments(context: string, keyword: string) {
  const result = await postJson<{ response: string[] }>(
    "/counterArguments",
    { context, keyword }
  );
  return result.response;
}

export async function fetchCompletion(prompt: string) {
  const result = await postJson<{ completion: string }>(
    "/completion",
    { prompt }
  );
  return result.completion.trim();
}

export async function rewriteSentence(payload: {
  mode: "alternative" | "refine" | "fix";
  curSent: string;
  basePrompt?: string;
  furInstruction?: string;
  weaknesses?: string[];
}) {
  const requestBody = {
    mode: payload.mode,
    curSent: payload.curSent,
    basePrompt: payload.basePrompt ?? "",
    furInstruction: payload.furInstruction ?? "",
    weaknesses: payload.weaknesses ?? []
  };

  const result = await postJson<{ candidates: string[] }>(
    "/rewrite",
    requestBody
  );
  return result.candidates;
}

export async function analyzeSegments(payload: {
  text: string;
  labels?: string[];
  maxSegments?: number;
}): Promise<Segment[]> {
  const result = await postJson<{ segments: Segment[] }>(
    "/analyzeSegments",
    payload
  );
  return result.segments;
}

export async function suggestGraphFromText(payload: {
  text: string;
  segments: Segment[];
}): Promise<{
  depGraph: DependencyGraph;
  rootKey: string;
  segmentNodeMap: Record<string, string>;
}> {
  return await postJson<{
    depGraph: DependencyGraph;
    rootKey: string;
    segmentNodeMap: Record<string, string>;
  }>("/suggestGraphFromText", payload);
}

export async function generateFromDepGraph(payload: {
  dependencyGraph: DependencyGraph;
  rootKeys: string[];
}): Promise<{ depGraph: DependencyGraph; error?: string }> {
  return await postJson<{ depGraph: DependencyGraph; error?: string }>(
    "/generateFromDepGraph",
    payload
  );
}

export async function healthCheck() {
  return await getJson<{ status: string }>("/");
}

export async function fetchPlanState(payload: {
  username: string;
  sessionId: string | number;
}): Promise<PlanState> {
  const query = new URLSearchParams({
    username: payload.username,
    sessionId: String(payload.sessionId)
  }).toString();
  const result = await getJson<{ status: string; plan: PlanState }>(
    `/planState?${query}`
  );
  return result.plan ?? { entities: {}, relationships: [] };
}

export async function createOrUpdateEntity(payload: {
  username: string;
  sessionId: string | number;
  entity: Partial<PlanEntity>;
}): Promise<PlanState> {
  const result = await postJson<{ status: string; plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] } }>(
    "/entities",
    payload
  );
  return {
    entities: result.plan.entities,
    relationships: result.plan.relationships
  };
}

export async function updateEntity(payload: {
  username: string;
  sessionId: string | number;
  nodeId: string;
  entity: Partial<PlanEntity>;
}): Promise<PlanState> {
  const result = await putJson<{ status: string; plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] } }>(
    `/entities/${payload.nodeId}`,
    payload
  );
  return {
    entities: result.plan.entities,
    relationships: result.plan.relationships
  };
}

export async function deleteEntity(payload: {
  username: string;
  sessionId: string | number;
  nodeId: string;
}): Promise<PlanState> {
  const result = await deleteJson<{ status: string; plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] } }>(
    `/entities/${payload.nodeId}`,
    payload
  );
  return {
    entities: result.plan.entities,
    relationships: result.plan.relationships
  };
}

export async function createRelationship(payload: {
  username: string;
  sessionId: string | number;
  source: string;
  target: string;
  type: string;
  metadata?: Record<string, unknown>;
}): Promise<PlanState> {
  const result = await postJson<{ status: string; plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] } }>(
    "/relationships",
    payload
  );
  return {
    entities: result.plan.entities,
    relationships: result.plan.relationships
  };
}

export async function deleteRelationship(payload: {
  username: string;
  sessionId: string | number;
  relationshipId: string;
}): Promise<PlanState> {
  const result = await deleteJson<{ status: string; plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] } }>(
    `/relationships/${payload.relationshipId}`,
    payload
  );
  return {
    entities: result.plan.entities,
    relationships: result.plan.relationships
  };
}

export async function analyzePlan(payload: {
  username: string;
  sessionId: string | number;
  nodeIds?: string[];
  instructions?: string;
}): Promise<{ analysis: unknown[]; plan: PlanState }> {
  const result = await postJson<{
    status: string;
    analysis: unknown[];
    plan: { entities: Record<string, PlanEntity>; relationships: PlanRelationship[] };
  }>("/analyzePlan", payload);
  return {
    analysis: result.analysis,
    plan: {
      entities: result.plan.entities,
      relationships: result.plan.relationships
    }
  };
}

export async function cotExpand(payload: {
  username: string;
  sessionId: string | number;
  nodeId?: string;
  text?: string;
  prompt?: string;
}): Promise<unknown> {
  const result = await postJson<{ status: string; expansion: unknown }>(
    "/cotExpand",
    payload
  );
  return result.expansion;
}

export async function syncPlanFromGraph(payload: {
  username: string;
  sessionId: string | number;
  entities?: Record<string, PlanEntity>;
  relationships?: PlanRelationship[];
  dependencyGraph?: DependencyGraph;
}): Promise<PlanState> {
  const result = await postJson<{ status: string; plan: PlanState }>(
    "/syncFromGraph",
    payload
  );
  return result.plan;
}

export async function syncPlanFromText(payload: {
  username: string;
  sessionId: string | number;
  text: string;
  segments?: Segment[];
  forceReparse?: boolean;
}): Promise<{
  plan: PlanState;
  rootKey?: string;
  segmentNodeMap?: Record<string, string>;
}> {
  return await postJson<{
    status: string;
    plan: PlanState;
    rootKey?: string;
    segmentNodeMap?: Record<string, string>;
  }>("/syncFromText", payload);
}

export async function elaborateGoals(payload: {
  text: string;
  count?: number;
}): Promise<GoalAspectSuggestion[]> {
  const result = await postJson<{ status: string; aspects: GoalAspectSuggestion[] }>(
    "/goalElaborate",
    payload
  );
  return result.aspects ?? [];
}

export async function generateDiscussionPoints(payload: {
  text: string;
  aspects: GoalAspectSuggestion[];
}): Promise<
  {
    aspectId: string;
    title: string;
    points: DiscussionPointSuggestion[];
  }[]
> {
  const result = await postJson<{
    status: string;
    aspects: {
      aspectId: string;
      title: string;
      points: DiscussionPointSuggestion[];
    }[];
  }>("/goalDiscussionPoints", payload);
  return result.aspects ?? [];
}

export async function applyGoalExpansion(payload: {
  username: string;
  sessionId: string | number;
  parentNodeId?: string | null;
  aspects: Array<{
    id?: string;
    title: string;
    summary?: string;
    rationale?: string;
    discussionPoints?: DiscussionPointSuggestion[];
  }>;
}): Promise<PlanState> {
  const result = await postJson<{ status: string; plan: PlanState }>(
    "/goalApply",
    payload
  );
  return result.plan;
}

export async function generateSparks(payload: {
  text: string;
  mode: "counter" | "weakness" | "evidence";
}): Promise<SparkSuggestion[]> {
  const result = await postJson<{ status: string; sparks: SparkSuggestion[] }>(
    "/argumentativeSparks",
    payload
  );
  return result.sparks ?? [];
}
