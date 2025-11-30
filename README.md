## EAP Live Monitor

Real-time classroom dashboard for English for Academic Purposes (EAP) teachers and learners. Built with Next.js 14, it streams student progress, surfaces AI-generated formative feedback, and differentiates teacher vs student experiences.

### Key Features
- Live dashboard for teachers with participation, assessment, and AI feedback widgets per student.
- Student portal showing personal metrics, submission history, and on-demand AI coaching.
- Server-Sent Events (SSE) channel pushing instant updates to browsers without reloads.
- Simple session handling that separates teacher and student permissions.
- AI analysis endpoint wired for OpenAI GPT models with graceful fallback when no API key.
- Prisma schema offered for production-ready persistence (SQLite locally / swap for Postgres in prod).

### Tech Stack
- **Frontend**: Next.js 14 App Router, React 18, Tailwind CSS, Headless UI.
- **Realtime**: Node-based route handler emitting Server-Sent Events.
- **Backend**: Next.js Route Handlers, in-memory data store (replaceable with Prisma ORM).
- **AI**: OpenAI API (chat completions) via `/api/analyze`.

### Getting Started
```bash
npm install
npm run dev
```
The app runs on `http://localhost:3000`.

### Environment Variables
Copy `.env.example` to `.env.local` and update:
- `OPENAI_API_KEY` – optional; enables AI feedback.
- `DATABASE_URL` – Prisma datasource (default SQLite file).
- `SENDGRID_API_KEY` – optional; required to actually deliver verification emails.
- `SENDGRID_FROM_EMAIL` – verified sender address within SendGrid.

### Database (optional)
Prisma schema lives in `prisma/schema.prisma`.
```bash
npx prisma migrate dev --name init
```
During the MVP phase the in-memory store (see `src/lib/data-store.ts`) keeps runtime state. Swap in Prisma by replacing the store implementation.

### Realtime Workflow
1. Client opens `/api/events` SSE stream.
2. When teachers submit updates (`PATCH /api/students/:id/progress`) or AI feedback lands, the data store emits events.
3. SSE broadcasts updates to all connected dashboards instantly.

### API Highlights
- `POST /api/auth/register` – request a 6-digit email verification code (SendGrid).
- `POST /api/auth/register/verify` – confirm the code and establish a session.
- `POST /api/auth/session` – authenticate (bypassing code) when a session cookie already exists.
- `GET /api/students` – teacher: whole cohort; student: personal record; public: basic roster names (for login dropdown).
- `PATCH /api/students/:id/progress` – teacher-only metric updates (emits realtime events).
- `POST /api/analyze` – AI analysis (OpenAI GPT-4o mini by default).

### Registration & Email Verification
1. Users visit `/register`, choose their role, and submit name + academic email (students additionally select their profile).
2. The server issues a 6-digit code, stores it for 10 minutes, and attempts delivery via SendGrid. In development without SendGrid configured, the code is returned in the JSON payload for manual testing.
3. Users enter the code to confirm their identity; on success a signed session cookie is set and they are redirected to their dashboard.
4. Codes are single-use, limited to five attempts, and automatically purged after verification or expiry.

### Deployment
1. Push to GitHub.
2. Import in Vercel, set environment variables, enable Edge Runtime/WebSocket support (SSE-friendly).
3. Add a managed database (Supabase, PlanetScale, Vercel Postgres) and point `DATABASE_URL`.

### Next Steps
1. Replace session cookie with SSO or NextAuth integrated with campus identity.
2. Hook Prisma models into the API routes for persistence and historical analytics.
3. Expand AI prompts (speaking analytics, rubric-based scoring).
4. Add classroom timeline view with aggregated statistics per cohort.
