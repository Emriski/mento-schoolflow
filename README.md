# Mento SchoolFlow

Mento SchoolFlow is a full-stack school operations, academic management, and parent engagement platform built with vanilla ES Modules, esbuild, a lightweight Node.js / Vercel API server, Supabase (Auth, PostgreSQL, Row-Level Security, Realtime, RPCs), and the `@google/genai` SDK.

## Portals & Entry Points

- **`/portal.html`** — Staff Portal (Admin, Headteacher, and Teacher workspaces): Dashboard overview, Analytics Centre, daily Attendance register, QR Code Badge Scanner & Printable Class QR Badges, Offline Attendance Queue, Admissions, Classes & Students, Results & Branded Report Cards, Timetable & Homework Board, Fees & Payments, Finance Ledger, Staff Invitations, Parent Account Linking, School Messaging, CSV Exports, Subscription & Billing, and Context-Aware Gemini Assistant.
- **`/parent.html`** — Free Parent / Guardian Portal: Live attendance updates, term results & trend charts, weekly timetable & homework board, school fee balances & transfer proof upload, direct messaging with school staff, network status indicator, and Context-Aware Gemini Family Assistant.
- **`/apply.html`** — Public Online Admissions Portal (`?school=<school_uuid>`): Zero-friction student application form with instant reference code, honeypot spam protection, and Gemini Admissions Guide chatbot.
- **`/index.html`** — Root entry page.

## Key Features Included

- **Attendance & QR Code Badge Scanner** (`src/qr-attendance.js`, `src/portal.js`): Live camera QR scanning (`jsqr`), photo upload fallback, USB/manual badge input, wrong-class protection, audio/visual feedback, printable class QR badge sheets (`qrcode`) via hidden iframe, and automatic offline queueing with background sync.
- **Context-Aware Gemini Support Chatbot & Knowledge Base** (`api/_lib/gemini.js`, `api/_lib/support-knowledge.js`, `api/ai/chat.js`, `src/ai-helpers.js`): Server-side `@google/genai` streaming (`text/event-stream`) grounded in a structured SchoolFlow Support Knowledge Base (covering school setup, teacher invites, sign-in troubleshooting, parent linking, QR badges, offline sync, admissions, report cards, fees, and pricing), with multi-turn `ai.chats` memory and `localStorage` persistence. Add or edit Q&A guides anytime inside `api/_lib/support-knowledge.js`.
- **Global Toast Notifications & Network Status Indicator** (`src/toast.js`, `src/portal.js`, `src/parent.js`): Real-time online/offline/syncing badge with queued attendance count and one-click sync.
- **Finance, Fees, & School Billing** (`api/_lib/billing.js`, `api/_lib/fees-proof.js`, `supabase/migrations/`): Atomic fee records, Paystack card checkout, bank transfer proof review, school subscription billing (free for parents and invited teachers), and finance ledger workflows.
- **PWA Support** (`public/manifest.webmanifest`, `public/sw.js`, `src/pwa-helper.js`): Installable Progressive Web App icons and service worker.

## Prerequisites

- **Node.js** 20+ (with `npm`)
- A **Supabase** project (with migrations from `supabase/migrations/` applied)
- Optional: **Gemini API key** (`GEMINI_API_KEY`) for live chatbot replies, **Paystack secret key** for card billing, and **Google Maps API key** if enabling maps.

## 1. Install Dependencies

```bash
npm install
```

## 2. Configure Environment Variables

Copy `.env.example` to `.env` (or configure the variables in your hosting provider such as Vercel) and fill in your values:

```bash
cp .env.example .env
```

Never commit `.env` or put secret keys (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYSTACK_SECRET_KEY`) in client-side code.

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Supabase project URL and public/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side billing, public admissions, and academics board routes |
| `GEMINI_API_KEY` | Server-side key for `/api/ai/chat` (and optional `/api/ai/transcribe`) |
| `GEMINI_CHAT_MODEL`, `GEMINI_FAST_MODEL` | Default `gemini-4-hydrogen` / `gemini-3.1-flash-lite` |
| `DISABLE_AI_CHAT` | Set `true` to disable the chatbot globally (defaults to `false`) |
| `FEATURE_AI_TRANSCRIBE`, `FEATURE_MAPS` | Optional integrations (disabled by default) |
| `PAYSTACK_SECRET_KEY`, `BILLING_*` | School subscription checkout and bank transfer details |
| `PORT` | Local server port (defaults to `3000`) |

## 3. Apply Supabase Database Migrations

Apply the SQL files in `supabase/migrations/` (in chronological filename order) plus `supabase/role-access.sql` to your Supabase PostgreSQL database using the Supabase CLI or SQL Editor:

```bash
supabase db push
```

## 4. Build the Project

Bundles `src/portal.js`, `src/parent.js`, `src/apply.js`, stylesheets, HTML pages, and `public/` assets into `dist/`:

```bash
npm run build
```

## 5. Run Locally

Build and start the Node.js server (serves static `dist/` assets and all `/api/*` endpoints on port `3000`):

```bash
npm run dev
```

Or to run a pre-built `dist/` directory in production:

```bash
npm start
```

Then open:
- Staff Portal: `http://localhost:3000/portal.html`
- Parent Portal: `http://localhost:3000/parent.html`
- Online Admissions: `http://localhost:3000/apply.html?school=<school_uuid>`

## 6. Deploying to Vercel

`vercel.json` is pre-configured with `buildCommand: "npm run build"`, `outputDirectory: "dist"`, security headers (`Permissions-Policy` allowing `camera=(self)` for QR scanning), and serverless routes under `/api/*`. Set the environment variables from `.env.example` in your Vercel Project Settings and deploy.

## Project Structure

- `portal.html`, `parent.html`, `apply.html`, `index.html` — Portal HTML pages
- `src/` — Frontend JavaScript modules (`portal.js`, `parent.js`, `apply.js`, `ai-helpers.js`, `qr-attendance.js`, `toast.js`, `analytics-*.js`, `dashboard-widgets.js`, `maps-helpers.js`, `pwa-helper.js`, `schoolflow.css`, etc.)
- `api/` — Serverless & Node API routes (`ai/`, `admissions/`, `academics/`, `billing/`, `config/`, `fees/`, and shared server libraries in `api/_lib/`)
- `supabase/` — PostgreSQL migrations (`migrations/`), role access policies (`role-access.sql`), and reconciliation scripts
- `public/` — PWA manifest, service worker, icons, and static assets
- `components/`, `styles.css`, `theme.css` — Shared dashboard component & theme files
- `server.mjs`, `build.mjs`, `vercel.json`, `package.json`, `metadata.json` — Build, server, routing, and project configuration
