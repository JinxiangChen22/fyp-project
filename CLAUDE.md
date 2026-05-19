# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

VISAR Writing Studio is an AI-powered argumentative writing assistant built with Next.js 15, React 18, and TypeScript. It helps users structure and visualize arguments through:
- A rich text editor (Tiptap) with segment highlighting
- An interactive mind map (ReactFlow) for argument structure visualization
- D3.js-based feedback bubble visualization for coherence analysis
- AI-powered text analysis and suggestions via a Python/Flask backend

## Build & Development Commands

```bash
# Install dependencies
npm install

# Run development server (port 3000)
npm run dev

# Build for production
npm run build

# Start production server
npm start

# Lint code
npm run lint

# Generate Prisma client (required before first run)
npx prisma generate
```

## Backend Server

The frontend connects to a Python Flask backend (default: `http://127.0.0.1:5000`). The backend source is at [VISAR-main/gpt-writing-backend/server.py](VISAR-main/gpt-writing-backend/server.py).

Configure backend URL via:
- `NEXT_PUBLIC_VISAR_API_URL` — VISAR Flask backend URL
- `NEXT_PUBLIC_API_BASE_URL` — alternative API base URL

### Starting the Python Backend

```bash
cd VISAR-main/gpt-writing-backend
pip install -r requirements.txt
python server.py
```

The backend uses **MongoDB** for persistence (not Prisma/SQLite) and supports two LLM providers via `LLM_PROVIDER` env var: `deepseek` (default) or `openai`.

## Environment Variables

Copy `env.example` to `.env.local`:

```
OPENAI_API_KEY=                         # Required if LLM_PROVIDER=openai
DATABASE_URL="file:./dev.db"            # Prisma SQLite (Student/Submission/ActivityEvent)
NEXT_PUBLIC_API_BASE_URL=               # Next.js API route base URL
NEXT_PUBLIC_VISAR_API_URL=             # Flask backend URL (default: http://127.0.0.1:5000)
SENDGRID_API_KEY=                       # Optional: email notifications
SENDGRID_FROM_EMAIL=                    # Optional: sender email
```

## Architecture

### State Management

Two parallel state systems:
- **WritingContext** ([src/context/WritingContext.tsx](src/context/WritingContext.tsx)): Auth, draft, and session state. Handles user login, draft load/save, segment-node mapping, and lazy/lock update modes.
- **Zustand vis-store** ([src/lib/vis-store.ts](src/lib/vis-store.ts)): Visualization-only state — feedback bubbles, essay sentences, revision history, UI config (cluster/color/numerical dimensions).

### Core Data Types ([src/lib/types.ts](src/lib/types.ts))

- `Draft`: Session data with `content`, `segments`, `depGraph`, `segmentNodeMap`, `planState`
- `Segment`: Text span with `label` (one of 7 argument types), `start`/`end` offsets, optional `reason`
- `DependencyNode`: Hierarchical argument node with `prompt`, `type`, `children[]`, `analysis` (evidence/counter/weaknesses)
- `PlanState` / `PlanEntity` / `PlanRelationship`: Backend planning graph entities

### Argument Classification System ([src/lib/argumentTypes.ts](src/lib/argumentTypes.ts))

Seven categories based on Toulmin's argument model:

| Type | Color | Mind Map Shape |
|------|-------|----------------|
| `main_argument` | Purple (#8B5CF6) | Rectangle |
| `key_point` | Blue (#3B82F6) | Rounded |
| `supporting_evidence` | Green (#22C55E) | Rounded |
| `discussion` | Yellow (#EAB308) | Rounded |
| `counter_argument` | Orange (#F97316) | Hexagon |
| `counter_evidence` | Red (#EF4444) | Diamond |
| `draft` | Gray (#6B7280) | Rounded |

### Key Components

- **WorkspacePage** ([src/components/WorkspacePage.tsx](src/components/WorkspacePage.tsx)): Top-level orchestrator. Manages the three-panel layout (editor, mind map, feedback vis), coordinates segment analysis, and wires together WritingContext and Zustand state.
- **MindMapGraph** ([src/components/MindMapGraph.tsx](src/components/MindMapGraph.tsx)): ReactFlow graph with custom `ArgumentNode`. Handles drag-to-connect, node CRUD, edge coherence coloring, and `EdgeSuggestionPanel`.
- **ArgumentNode** ([src/components/mindmap/ArgumentNode.tsx](src/components/mindmap/ArgumentNode.tsx)): Custom ReactFlow node with type-specific shapes, strength indicators, and inline editing.
- **FeedbackVis** ([src/components/FeedbackVis/FeedbackVis.tsx](src/components/FeedbackVis/FeedbackVis.tsx)): D3.js force-directed circle-pack with clustering by argument type/provider and coherence-based coloring.
- **DraftEditor** ([src/components/DraftEditor.tsx](src/components/DraftEditor.tsx)): Tiptap editor with custom segment highlight extension and real-time text analysis.

### API Integration ([src/lib/api.ts](src/lib/api.ts))

All Flask backend calls go through typed functions here. Key groups:
- Segment analysis: `analyzeSegments()`
- Plan sync: `syncPlanFromText()`, `syncPlanFromGraph()`
- Text generation: `fetchTopicSentence()`, `fetchSupportingArgument()`, `fetchCounterArgument()`, `rewriteSentence()`
- Draft persistence: `loadDraft()`, `saveDraft()`

### Analysis Pipeline ([src/lib/argumentAnalyzer.ts](src/lib/argumentAnalyzer.ts))

Client-side chain-of-thought classification:
1. Parse text into sentences/paragraphs
2. Batch classify with GPT-4o-mini via Next.js API route
3. Build hierarchical `MindMapNode` structure
4. Calculate coherence scores between connected nodes (cosine similarity via `fast-cosine-similarity`)

Argument strength scoring in [src/lib/argumentStrength.ts](src/lib/argumentStrength.ts) uses Walton (2006) argumentation theory. Coherence suggestions in [src/lib/coherenceSuggestions.ts](src/lib/coherenceSuggestions.ts) use RST (Rhetorical Structure Theory).

### Segment-Node Mapping

Text segments map bidirectionally to mind map nodes:
- `segmentNodeMap`: `Record<segmentId, nodeId>` — which node owns each segment
- `nodeToSegments`: `Record<nodeId, segmentId[]>` — which segments belong to each node

Stored on the `Draft` object and persisted to MongoDB via the Flask backend on save.

### Update Modes (in WritingContext)

- **Lazy update**: Auto-rebuild draft text when the plan/graph changes
- **Lock mapping**: Preserve existing segment-node relationships during re-analysis (prevents re-classification from clobbering manual assignments)

### Coherence Visualization

Edge colors in the mind map encode argument coherence strength:
- Green (0.7–1.0): Strong coherence
- Yellow (0.4–0.7): Moderate coherence
- Red (0–0.4): Weak coherence

## Database

The Prisma schema ([prisma/schema.prisma](prisma/schema.prisma)) defines `Student`, `Submission`, and `ActivityEvent` models backed by SQLite — used for teacher/admin dashboard features only. The writing workspace itself persists drafts and plans to **MongoDB** via the Flask backend, not via Prisma.

## Testing

No test suite is configured. There is no Jest/Vitest setup.

## Flask Backend Endpoint Reference

Key endpoints in [VISAR-main/gpt-writing-backend/server.py](VISAR-main/gpt-writing-backend/server.py):

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/analyzeSegments` | POST | Classify text into labeled segments |
| `/syncFromText` | POST | Build plan state from text |
| `/syncFromGraph` | POST | Build plan state from dep graph |
| `/generateFromDepGraph` | POST | Generate draft text from graph |
| `/rewrite` | POST | Rewrite sentence (alternative/refine/fix modes) |
| `/implementTopicSentence` | POST | Generate topic sentence for node |
| `/implementSupportingArgument` | POST | Generate supporting argument |
| `/implementCounterArgument` | POST | Generate counter argument |
| `/getWeakness` | POST | Identify argument weaknesses |
| `/saveDraft` | POST | Persist draft + plan to MongoDB |
| `/loadDraft` | POST | Load latest draft from MongoDB |
| `/entities` | POST/PUT/DELETE | CRUD plan entities |
| `/relationships` | POST/DELETE | CRUD plan relationships |
