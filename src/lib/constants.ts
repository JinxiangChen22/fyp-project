export const LABEL_COLORS: Record<string, string> = {
  // Main Argument - Purple
  main: "#8B5CF6",
  thesis: "#8B5CF6",
  claim: "#8B5CF6",
  
  // Key Point - Blue
  key: "#3B82F6",
  keyword: "#3B82F6",
  idea: "#3B82F6",
  
  // Discussion - Yellow
  discussion: "#EAB308",
  elaboration: "#EAB308",
  analysis: "#EAB308",
  
  // Support - Green
  support: "#22C55E",
  evidence: "#22C55E",
  example: "#22C55E",
  
  // Counter - Orange
  counter: "#F97316",
  counterargument: "#F97316",
  rebuttal: "#F97316"
};

export const LABEL_GROUPS: Record<string, string[]> = {
  main: ["main", "thesis", "claim"],
  key: ["key", "keyword", "idea"],
  support: ["support", "evidence", "example"],
  discussion: ["discussion", "analysis", "elaboration"],
  counter: ["counter", "counterargument", "rebuttal"]
};

export const SEGMENT_COLOR_GROUPS = [
  { color: LABEL_COLORS.main, label: "Main claim / Thesis" },
  { color: LABEL_COLORS.support, label: "Supporting evidence" },
  { color: LABEL_COLORS.discussion, label: "Discussion / Elaboration" },
  { color: LABEL_COLORS.key, label: "Key ideas / Keywords" },
  { color: LABEL_COLORS.counter, label: "Counterarguments" }
];
