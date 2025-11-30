"use client";

import {
  Dispatch,
  ReactNode,
  SetStateAction,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState
} from "react";
import {
  loadLatestDraft,
  loginUser,
  saveDraft as saveDraftApi,
  signupUser
} from "@/lib/api";
import { Draft, DependencyGraph, UserProfile, WritingTaskInfo } from "@/lib/types";

type AuthMode = "login" | "signup";

interface AuthenticatePayload {
  username: string;
  password: string;
  condition: string;
  mode: AuthMode;
}

interface WritingContextValue {
  user: UserProfile | null;
  taskInfo: WritingTaskInfo | null;
  currentDraft: Draft | null;
  setCurrentDraft: Dispatch<SetStateAction<Draft | null>>;
  authenticating: boolean;
  loadingDraft: boolean;
  savingDraft: boolean;
  authenticate: (payload: AuthenticatePayload) => Promise<void>;
  loadDraft: () => Promise<Draft | null>;
  saveDraft: (draft: Draft) => Promise<void>;
  logout: () => void;
}

const WritingContext = createContext<WritingContextValue | undefined>(undefined);

function createSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}`;
}

function initialDraft(title?: string, content?: string): Draft {
  return {
    sessionId: createSessionId(),
    title: title ?? "Untitled Draft",
    content: content ?? "",
    flowSlice: "",
    editorSlice: "",
    depGraph: {},
    segments: [],
    segmentNodeMap: {},
    rootKey: null,
    planState: { entities: {}, relationships: [] },
    updatedAt: new Date().toISOString()
  };
}

export function WritingProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [taskInfo, setTaskInfo] = useState<WritingTaskInfo | null>(null);
  const [currentDraft, setCurrentDraft] = useState<Draft | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [loadingDraftState, setLoadingDraftState] = useState(false);
  const [savingDraftState, setSavingDraftState] = useState(false);

  const authenticate = useCallback(async (payload: AuthenticatePayload) => {
    setAuthenticating(true);
    try {
      const { username, password, condition, mode } = payload;
      const result =
        mode === "signup"
          ? await signupUser({ username, password, condition })
          : await loginUser({ username, password, condition });

      if (result.status === "fail") {
        throw new Error(result.message ?? "Authentication failed.");
      }

      setUser({ username, condition });
      setTaskInfo({
        taskProblem: result.taskProblem,
        taskDescription: result.taskDescription
      });

      const preloadedContent =
        result.preload && typeof result.editorState === "string"
          ? result.editorState
          : "";
      setCurrentDraft(
        initialDraft(result.taskProblem ?? "Untitled Draft", preloadedContent)
      );
    } finally {
      setAuthenticating(false);
    }
  }, []);

  const loadDraft = useCallback(async () => {
    if (!user) {
      throw new Error("You must sign in before loading drafts.");
    }

    setLoadingDraftState(true);
    try {
      const result = await loadLatestDraft({ username: user.username });
      if (result.status === "fail") {
        throw new Error(result.message ?? "Unable to load draft.");
      }

      const draft = initialDraft(
        taskInfo?.taskProblem ?? currentDraft?.title,
        result.editorState ?? currentDraft?.content ?? ""
      );

      draft.flowSlice = result.flowSlice ?? "";
      draft.editorSlice = result.editorSlice ?? "";
      const storedDraft = (result.draft as Draft | undefined) ?? null;
      const storedGraph = (result.depGraph as DependencyGraph | undefined) ?? null;
      if (storedDraft?.sessionId) {
        draft.sessionId = storedDraft.sessionId;
      }
      draft.depGraph = storedGraph ?? storedDraft?.depGraph ?? draft.depGraph;
      draft.segments = storedDraft?.segments ?? draft.segments;
      draft.segmentNodeMap = storedDraft?.segmentNodeMap ?? draft.segmentNodeMap;
      draft.rootKey = storedDraft?.rootKey ?? draft.rootKey;
      draft.updatedAt = new Date().toISOString();
      draft.planState =
        result.planState ??
        storedDraft?.planState ??
        { entities: {}, relationships: [] };

      setCurrentDraft(draft);
      return draft;
    } finally {
      setLoadingDraftState(false);
    }
  }, [currentDraft, taskInfo, user]);

  const saveDraft = useCallback(
    async (draft: Draft) => {
      if (!user) {
        throw new Error("You must sign in before saving drafts.");
      }

      setSavingDraftState(true);
      try {
        const enrichedDraft: Draft = {
          ...draft,
          updatedAt: new Date().toISOString()
        };
        await saveDraftApi({
          username: user.username,
          condition: user.condition,
          draft: enrichedDraft
        });
        setCurrentDraft(enrichedDraft);
      } finally {
        setSavingDraftState(false);
      }
    },
    [user]
  );

  const logout = useCallback(() => {
    setUser(null);
    setTaskInfo(null);
    setCurrentDraft(null);
  }, []);

  const value = useMemo<WritingContextValue>(
    () => ({
      user,
      taskInfo,
      currentDraft,
      setCurrentDraft,
      authenticating,
      loadingDraft: loadingDraftState,
      savingDraft: savingDraftState,
      authenticate,
      loadDraft,
      saveDraft,
      logout
    }),
    [
      authenticate,
      authenticating,
      currentDraft,
      loadDraft,
      loadingDraftState,
      logout,
      saveDraft,
      savingDraftState,
      taskInfo,
      user
    ]
  );

  return (
    <WritingContext.Provider value={value}>{children}</WritingContext.Provider>
  );
}

export function useWriting() {
  const ctx = useContext(WritingContext);
  if (!ctx) {
    throw new Error("useWriting must be used within a WritingProvider");
  }
  return ctx;
}
