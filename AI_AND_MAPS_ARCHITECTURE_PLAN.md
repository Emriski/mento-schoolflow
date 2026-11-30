# SchoolFlow AI & Google Maps — Optional Architecture & Cost Plan

Status: **Planning specification only.** No billing configuration or paid integrations are enabled without explicit approval. Core SchoolFlow operations and the **complete SchoolFlow UI redesign** remain the immediate priority.

---

## 1. Architectural Safeguards (Non-Negotiable Principles)

Every future AI or Google Maps enhancement in SchoolFlow must satisfy all nine safeguards:

1. **Google Maps is strictly optional** — Admissions, Classes, Student Profiles, Attendance, Results, Fees, Finance, Messaging, and Parent Portal must operate 100% without Maps.
2. **No automatic Maps loading on page visits** — Maps JavaScript SDK must never load during sign-in, overview, or routine tab browsing. It loads only after an explicit user action (e.g., clicking *"Show map"* or *"Search address on Google Maps"*) when the feature flag is enabled.
3. **Cache location and address data aggressively** — Store resolved `formatted_address`, `lat`, `lng`, `place_id`, `bus_zone`, and campus drop-off instructions once in the database/cache so routine views never trigger repeat Places or Geocoding calls. Compute driving/walking routes only when explicitly requested and cache results per `(origin, campus, travel_mode)`.
4. **Zero-breakage kill switch** — Disabling Maps (`FEATURE_MAPS_ENABLED=false`) must seamlessly fall back to standard plain-text address fields, plain-text bus zone tags, and a plain-text School Campus & Drop-off info card with zero broken screens or console errors.
5. **Strict API key security and restrictions** —
   - `GEMINI_API_KEY` lives exclusively on the server (`process.env`), never in client bundles or browser storage, proxied only through authenticated, rate-limited `/api/ai/*` routes.
   - `GOOGLE_MAPS_API_KEY` is restricted in Google Cloud Console to exact production HTTP referrers (`https://mento-schoolflow.vercel.app/*`, custom domains) and limited solely to the exact APIs enabled, paired with hard daily quota caps.
6. **No paid Gemini dependencies in essential workflows** — Attendance submission, admissions approval, grading/report cards, fee ledgering, payroll, and parent-staff messaging must never depend on Gemini or any paid LLM tier.
7. **Optional AI with graceful fallbacks** — Every AI feature hides cleanly or falls back gracefully when disabled, unconfigured, offline, or rate-limited:
   - Voice attendance → manual register marking (and optional text-based roll-call parsing).
   - Remarks / message dictation → standard keyboard input.
   - Staff & Parent Assistants → hidden drawer button when `FEATURE_AI_ENABLED=false`.
   - Live web search grounding → disabled by default behind a separate flag (`FEATURE_AI_SEARCH_ENABLED=false`).
8. **Zero-to-minimal third-party API spend** — Default deployment runs at **₦0 / $0 per month** in third-party AI/Maps costs. Selective opt-in for a single school is engineered to stay inside free monthly thresholds whenever possible.
9. **Approval gate for billing & paid tiers** — No Google Cloud billing escalation, paid Gemini model activation, or metered third-party service will be enabled without explicit project-owner approval.

---

## 2. Feature Flag & Capability Architecture

A single lightweight server endpoint (`GET /api/capabilities`) returns the active optional flags so the frontend never assumes an integration is turned on:

```json
{
  "maps": false,
  "aiTranscription": false,
  "aiAssistant": false,
  "aiLiveSearch": false
}
```

### Environment Variables (Default-Off)

| Variable | Default | Purpose |
|---|---|---|
| `FEATURE_MAPS_ENABLED` | `false` | Master kill switch for Maps JS, Places Autocomplete, and Routes |
| `FEATURE_AI_TRANSCRIPTION_ENABLED` | `false` | Master switch for server-side voice audio transcription |
| `FEATURE_AI_ASSISTANT_ENABLED` | `false` | Master switch for Staff & Parent Assistant drawers |
| `FEATURE_AI_SEARCH_ENABLED` | `false` | Separate switch for Google Search grounding (off unless approved) |
| `GOOGLE_MAPS_API_KEY` | unset | Browser-restricted Maps key (served only when `FEATURE_MAPS_ENABLED=true`) |
| `GEMINI_API_KEY` | unset | Server-only Gemini key (never sent to client) |

### Component-Level Fallback Matrix

| Module | With Integration Enabled | With Integration Disabled (Default / Zero Cost) |
|---|---|---|
| **Admissions** | Plain-text home address + optional *"Look up address"* button (Places Autocomplete on click) + bus zone | Standard plain-text home address input + bus zone text field |
| **Student Profile** | Stored address text + optional *"Update on map"* button | Stored plain-text address + bus zone |
| **Classes & Catchment** | Plain-text student transport/zone list + explicit *"Load catchment map"* button | Searchable/filterable Student Transport & Bus Zone directory table (no map load) |
| **Parent Portal Campus** | School address & drop-off card + explicit *"Load map & directions"* button + external *"Open in Google Maps"* deep link (`https://www.google.com/maps/search/?api=1&query=...` — **free, zero API calls**) | School address & drop-off card + free *"Open in Google Maps"* deep link |
| **Voice Attendance** | Record audio → server transcription → preview → manual review & submit | Manual buttons (*Present / Late / Absent*, *Mark all present*) + optional typed roll-call parser |
| **Remarks & Messaging** | Optional mic dictation button beside inputs | Standard typing (unchanged core UX) |
| **Staff / Parent Assistant** | Slide-over drawer using low-cost model; Live Search gated separately | Assistant trigger hidden; zero AI UI clutter |

> **Zero-cost tip for Parent Directions:** A standard Google Maps URL (`https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>` or school address) opens turn-by-turn navigation directly in the parent's phone Maps app at **$0 API cost** with **zero SDK loading**. This works immediately even when `FEATURE_MAPS_ENABLED=false`.

---

## 3. Caching & Cost-Control Design

### A. Google Maps API Call Minimization
- **Click-to-load SDK**: Never invoke `@googlemaps/js-api-loader` on page load or tab switch. Mount Maps only when the user clicks *"Load interactive map"* or *"Search with Google Maps"*.
- **Persist resolved addresses once**: When an admin picks an address during Admissions or Profile editing, store:
  - `home_address_text` (`text`)
  - `home_lat` / `home_lng` (`double precision`, nullable)
  - `home_place_id` (`text`, nullable — allowed under Google Maps Terms of Service for indefinite storage)
  - `bus_zone` (`text`)
  - Re-displaying a student profile or catchment pin reads stored coordinates without calling Places or Geocoding again.
- **Session tokens & narrow field masks**: Use `PlaceAutocompleteElement` (which handles Places session tokens automatically) and request only `["id", "displayName", "formattedAddress", "location"]` (Essentials tier, avoiding higher-priced Pro/Enterprise fields like reviews, opening hours, or photos).
- **On-demand Routes only**: Never auto-compute routes for all students in a class. Compute a single route only when a user clicks *"Calculate route"* for a specific student or parent origin, and memoize the result in session storage for identical `(origin, destination, mode)` requests.
- **Static map alternative / deferred map**: Default the Classes tab to the lightweight student directory and bus-zone list; keep the interactive map collapsed behind an explicit action button.

### B. Gemini API Cost & Abuse Controls
- **Authentication + Role Gating**: Require a verified Supabase user JWT (`Authorization: Bearer <token>`) on `/api/ai/*` endpoints before calling Gemini so unauthenticated traffic cannot consume quota.
- **Per-school & per-user rate limits**: Enforce conservative daily caps (e.g., 20 assistant requests/user/day, 15 voice transcriptions/teacher/day) and strict payload caps (e.g., max 60 seconds audio, max 4,000 chars per prompt, max 12 turns of history).
- **Model selection discipline**: Default to the lowest-cost lightweight model for drafting/summaries; keep Live Google Search grounding disabled unless explicitly enabled by an approved school tier.
- **No background or automated AI calls**: Never trigger Gemini automatically on page load, table render, or form submission. Every call must be explicitly user-initiated.

---

## 4. Estimated Monthly Costs (Typical Nigerian Primary/Secondary School)

Baseline assumptions for a single school (**~300 students, ~25 staff, ~200 active parent accounts**, ~22 school days/month):

### A. Google Maps Platform (Essentials Tier)

Google Maps Platform provides a monthly free usage cap per SKU on Essentials APIs (commonly **10,000 free monthly events per SKU** as of current Google Maps Platform pricing; verify live rates at https://mapsplatform.google.com/pricing/ before enabling billing).

| API / SKU | SchoolFlow Usage Pattern | Est. Monthly Volume (1 School) | Est. Monthly Cost (1 School) |
|---|---|---|---|
| **Maps JavaScript API** (Dynamic Map loads) | Click-to-load catchment map (~2/day) + parent campus map (~5/day) | ~150–300 loads/mo | **$0** (well within 10,000 free cap) |
| **Places API (New)** (Autocomplete + Essentials `fetchFields`) | New admissions (~15/mo) + address edits (~15/mo) + parent origin lookups (~60/mo) | ~90–200 sessions/mo | **$0** (well within 10,000 free cap) |
| **Routes API** (Basic `computeRoutes` without live traffic) | Explicit *"Get directions"* clicks | ~100–250 requests/mo | **$0** (well within 10,000 free cap) |
| **Zero-API Deep Link Fallback** (`google.com/maps/dir/...`) | Unlimited parent navigation opens in native Maps app | Unlimited | **$0 always** |

**Scaling note (multi-tenant SaaS):** If SchoolFlow grows to **50–100+ active schools** on one shared Google Cloud key, aggregate monthly calls could cross the 10,000-event free cap (overage is roughly ~$5–$7 per 1,000 additional map loads/routes depending on SKU). Mitigate with strict click-to-load gating, free native Maps links for parents, and per-school quotas.

### B. Gemini API (Optional Features)

Verify live rates at https://ai.google.dev/pricing before enabling a paid billing account.

| Feature | Est. Monthly Volume (1 School) | Free Tier Feasibility | Paid-Tier Estimate (if billed) |
|---|---|---|---|
| **Voice Attendance Transcription** (short 10–20s clips, ~20 classes × 22 days) | ~440 short clips/mo (~2 hrs total audio) | Fits within free-tier rate limits for single-school testing | ~$0.10 – $0.50 / mo |
| **Remarks & Message Dictation** | ~150 short clips/mo | Fits within free-tier rate limits | ~$0.05 – $0.20 / mo |
| **Staff & Parent Assistant** (drafts, summaries) | ~300–600 short turns/mo | Fits within free-tier rate limits on lightweight models | ~$0.25 – $1.50 / mo |
| **Live Google Search Grounding** | ~30–100 queries/mo | Limited free daily allowance; paid grounding billed per 1,000 grounded prompts (typically ~$35 / 1,000 grounded requests once billed) | **Keep OFF by default** until approved (~$1–$3.50/mo per 100 queries if billed) |

### C. Cost Summary by Operating Mode

| Mode | Monthly Third-Party API Cost | Notes |
|---|---|---|
| **Mode 0: Core SchoolFlow Only (Recommended Now)** | **$0 / month** | Zero external AI or Maps dependencies; free Google Maps deep link for campus directions |
| **Mode 1: Single School (Free-Tier Capped)** | **$0 / month** | Click-to-load Maps + lightweight AI with strict daily caps and Google Cloud quota limits; Live Search OFF |
| **Mode 2: Multi-School Paid Production (Opt-In)** | **~$2 – $15+ / month** (scales with schools) | Only activated with explicit owner approval, billing alerts, hard quota caps, and authenticated per-school rate limits |

---

## 5. Security & Governance Checklist (Before Any Future Enablement)

- [ ] Explicit owner sign-off on Google Cloud billing budget alerts and hard daily API quota caps.
- [ ] `GOOGLE_MAPS_API_KEY` restricted to exact production domains (HTTP referrers) and limited only to Maps JavaScript API, Places API (New), and Routes API.
- [ ] `GEMINI_API_KEY` kept strictly in server-side environment secrets; never exposed in client code or `.env` commits.
- [ ] Supabase JWT verification enforced on every `/api/ai/*` endpoint before invoking Gemini, plus per-user rate limiting.
- [ ] Plain-text database columns (`home_address`, `bus_zone`, optional `home_lat`/`home_lng`/`home_place_id`, and `schools.campus_address`/`campus_dropoff_note`) designed so disabling Maps leaves all student and school data intact.
- [ ] Zero billing or paid integrations enabled without explicit approval.

---

## 6. Recommended Execution Priority

1. **Immediate Priority — Complete SchoolFlow UI Redesign**: Focus entirely on the Staff Portal and Parent Portal visual/UX overhaul, mobile responsiveness, navigation clarity, and core school workflows (Admissions, Attendance, Classes & Students, Results & Report Cards, Fees, Finance, Messages) with **zero reliance** on Google Maps or Gemini APIs.
2. **Phase 2 (Post-Redesign, Optional & Feature-Flagged)**: Add plain-text student address, bus zone, and school campus/drop-off fields plus free *"Open in Google Maps"* links (zero API cost).
3. **Phase 3 (Explicit Approval Required)**: Selectively enable click-to-load Maps and/or gated AI helpers behind `FEATURE_*` flags with authenticated rate limits and hard quota caps.
