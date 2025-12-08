# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

VISAR Writing Studio is an AI-powered argumentative writing assistant built with Next.js 15, React 18, and TypeScript. It helps users structure and visualize arguments through:
- A rich text editor with segment highlighting
- An interactive mind map for argument structure visualization
- D3.js-based feedback bubble visualization for coherence analysis
- AI-powered text analysis and suggestions via a Python backend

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

The frontend connects to a Python Flask backend (default: `http://127.0.0.1:5000`). Configure via:
- Environment variable: `NEXT_PUBLIC_VISAR_API_URL`
- For the original VISAR backend, see `VISAR-main/gpt-writing-backend/`

## Architecture

### State Management
- **WritingContext** (`src/context/WritingContext.tsx`): Global auth, draft, and session state via React Context
- **Zustand stores** (`src/lib/vis-store.ts`): Visualization state including feedback, essay sentences, revision history, and UI config (cluster/color/numerical dimensions)

### Core Data Types (`src/lib/types.ts`)
- `Draft`: Session data with content, segments, dependency graph, and plan state
- `Segment`: Text span with classification label and offset positions
- `DependencyGraph` / `DependencyNode`: Hierarchical argument structure
- `PlanState` / `PlanEntity` / `PlanRelationship`: Backend planning entities

### Argument Classification System (`src/lib/argumentTypes.ts`)
Seven categories based on Toulmin's argument model:
1. `main_argument` (Purple) - Core thesis
2. `key_point` (Blue) - Supporting statements
3. `supporting_evidence` (Green) - Facts, data, research
4. `discussion` (Yellow) - Exploration, connections
5. `counter_argument` (Orange) - Opposing viewpoints
6. `counter_evidence` (Red) - Opposing facts
7. `draft` (Gray) - Incomplete content

### Key Components
- **WorkspacePage** (`src/components/WorkspacePage.tsx`): Main workspace orchestrating editor, mind map, and feedback visualization
- **MindMapGraph** (`src/components/MindMapGraph.tsx`): ReactFlow-based argument visualization with custom `ArgumentNode`
- **FeedbackVis** (`src/components/FeedbackVis/FeedbackVis.tsx`): D3.js circle-pack visualization with clustering by type/provider and coherence coloring
- **DraftEditor**: Tiptap-based rich text editor with segment highlighting

### API Integration (`src/lib/api.ts`)
All backend communication flows through typed API functions:
- `analyzeSegments()`: Parse text into classified segments
- `syncPlanFromText()` / `syncPlanFromGraph()`: Bidirectional sync between text and mind map
- `generateFromDepGraph()`: Generate draft text from argument structure
- AI assistance: `fetchTopicSentence()`, `fetchSupportingArgument()`, `fetchCounterArgument()`, `fetchWeaknesses()`, `rewriteSentence()`

### Analysis Pipeline (`src/lib/argumentAnalyzer.ts`)
Chain-of-thought AI classification:
1. Parse text into sentences/paragraphs
2. Batch classify with GPT-4o-mini
3. Build hierarchical MindMapNode structure
4. Calculate coherence scores between connected nodes

## Database

SQLite via Prisma (`prisma/schema.prisma`):
- `Student`: User profiles and scores
- `Submission`: Task submissions
- `ActivityEvent`: Activity tracking

## Key Patterns

### Segment-Node Mapping
Text segments map bidirectionally to mind map nodes:
- `segmentNodeMap`: Record<segmentId, nodeId>
- `nodeToSegments`: Record<nodeId, segmentId[]>

### Lazy/Lock Update Modes
- **Lazy update**: Auto-rebuild draft when plan changes
- **Lock mapping**: Preserve existing segment-node relationships on re-analysis

### Coherence Visualization
Edge colors in mind map indicate argument coherence strength:
- Green (0.7-1.0): Strong coherence
- Yellow (0.4-0.7): Moderate coherence
- Red (0-0.4): Weak coherence
