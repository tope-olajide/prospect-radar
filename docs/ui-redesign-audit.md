> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar UI redesign audit

Audit date: 2026-12-31

Source brief: `C:\Users\Temitope\Downloads\prospect-radar-ui-ux-redesign-brief.md`

This audit was completed before changing the UI. It records the application as found and separates the two workspace implementations in the repository.

## 1. Stack and runtime

- Next.js 16.5.3 App Router, React 19.3.1, TypeScript 5.9.3.
- Tailwind CSS 4.3.5 is installed, but the existing UI is authored in one global stylesheet with custom class names. No shadcn/ui component library is installed.
- SQLite + Drizzle for the feature-complete `/workspace/*` application.
- PostgreSQL + RLS for the `/stage/*` production cutover application.
- No Lucide package was installed; navigation icons were hand-written inline SVG.
- Existing icons were inconsistent and included a decorative sparkle in the Ask control.
- Existing theme used purple/cyan gradients, glows, and rounded floating cards.

## 2. Existing authenticated routes

### 2.1 Feature-complete local workspace (`/workspace/*`)

| Route | Purpose | Implementation | Data source / actions |
|---|---|---|---|
| `/workspace/overview` | Dashboard | Server page, `OverviewScanButton` | SQLite counts, opportunities, scan runs, due follow-ups, readiness, schedule; career scan via `/api/scans` |
| `/workspace/radar` | Career opportunity inbox | `RadarClient` | `GET /api/opportunities`, `/api/opportunities/[id]`, `/api/signals`, `/api/scans`; stage changes via `PATCH /api/opportunities/[id]` |
| `/workspace/career` | Career page | Static `SetupPageHeading` placeholder | No data connection |
| `/workspace/client` | Client acquisition | Reuses `RadarClient` with `trackType="client"` | Same opportunity and signal APIs, filtered to client |
| `/workspace/projects` | Projects | Reuses `RadarClient` with `trackType="project"` | Same opportunity APIs, filtered to project |
| `/workspace/pipeline` | Pursuit pipeline | `PipelineWorkspace` | `/api/pipelines`, `/api/opportunities/[id]/pipeline`, `/api/activities`, `/api/followups`, `/api/contacts` |
| `/workspace/evidence` | Box evidence workspace | `EvidenceWorkspace` | `/api/box/*`, `/api/evidence/*`, `/api/profile/facts/*` |
| `/workspace/preparation` | Draft preparation | `PreparationStudio` | `/api/opportunities/[id]/prepare`, `/api/documents/*` |
| `/workspace/agent` | Agent activity | `AgentWorkspace`, `ActivityClient` | Runs, receipts, activities, agent control APIs |
| `/workspace/growth` | Insights / positioning | `GrowthClient` | Reports and outcomes APIs |
| `/workspace/onboarding` | Profile and tracks wizard | `OnboardingWizard` | `/api/onboarding`, `/api/profile/*`, `/api/tracks/*`, evidence and consent routes |
| `/workspace/settings` | Discovery settings | `SettingsClient`, `ScheduleClient` | `/api/integrations/*`, `/api/schedules`, notification settings |
| `/workspace/runs/[id]` | Run receipt | Server page | Run data and persisted steps |
| `/workspace` | Workspace landing | Server page | Redirect/overview entry |

### 2.2 Postgres cutover workspace (`/stage/*`)

The currently deployed PostgreSQL application uses `/stage/*` routes and a separate data layer:

- Authentication: `/stage/login`, `/stage/signup`, `/stage/forgot-password`, `/stage/reset-password`, `/stage/verify-email`, `/stage/resend-verification`.
- Authenticated: `/stage/workspace`, `/stage/profile`, `/stage/box`, `/stage/jobs`, `/stage/records`, `/stage/notifications`.
- Verification/notification utility routes: `/stage/verify-notification`, `/stage/unsubscribe`.
- Admin: `/admin/login`, `/admin`.
- Health: `/api/health`.

The production README explicitly records that legacy `/workspace/*` routes are not the production workspace. The two UIs currently have different shells, tokens, data access, and capability coverage.

### 2.3 API surface discovered

The application exposes real, persisted APIs for:

- Authentication, CSRF, sessions, onboarding, profile facts, tracks and preferences.
- Opportunities, opportunity assessments, signals, scans, runs, run controls and receipts.
- Box status, folders, workspace connection, evidence import, search, local indexing and profile fact decisions.
- Integrations, provider policy and health checks.
- Preparation: prepare an opportunity, read/review/approve/export documents, save copies to Box.
- Pipeline records and stage changes, activities, follow-ups, contacts and outcomes.
- Reports, exports, schedules and notifications.
- Separate stage and admin API groups.

## 3. Existing shell and shared components

- `WorkspaceShell` is a client component used by `/workspace/*`.
- Navigation: Discover, Tracks, Evidence, Workspace groups; hand-written SVG icons; static yellow “Setup” badges.
- Top bar: workspace name/page title and an Ask button with a sparkle.
- Sidebar: workspace card and logout only; no profile menu, notifications, global search, collapse behavior, or agent status.
- UI primitives: `Button`, `Field`, `Panel`, `StatusBadge`, `EmptyState`, `Dialog`.
- Feature components: agent workspace, ask panel, evidence workspace, onboarding wizard/fact review/track cards, pipeline workspace, preparation studio, runtime readiness card and run receipts.
- Global CSS contains all visual styling, including many one-off/violet gradient values.

## 4. Data and business behavior that must be preserved

- Confirmed vs proposed profile facts and provenance.
- Box allowlist and “remove local index, not delete from Box” semantics.
- Real discovery runs and source observations; no fabricated scan progress.
- Opportunity stage semantics (`new`, `saved`, `dismissed`) and assessment dimensions.
- Document lifecycle separation: prepared, reviewed, approved, exported and saved to Box are distinct.
- Confirmed pipeline transitions and CSRF-protected mutations.
- Follow-up/reminder state distinct from sent/contacted.
- Agent run receipts and real activity events.
- Provider readiness/budget reporting and explicit unavailability.
- Run controls only while a run is actually active and permitted by backend.

## 5. Placeholder, static or misleading UI found

- `/workspace/career` is only a setup heading. It has no real career view even though the navigation advertises it.
- The navigation marks Career, Client Acquisition, Projects, Preparation Studio and Settings with static “Setup” badges; these do not reflect backend status.
- The opportunity detail is an inline panel within Radar, not a deep record page or accessible right drawer.
- Overview includes a large decorative radar visual and oversized readiness card rather than a task-oriented command center.
- Metric cards in the overview are not always actionable or displayed as a coherent row.
- Radar exposes all advanced filters in a wrapping form, not the brief’s compact toolbar.
- Radar does not expose classification, priority, saved, or high-priority tabs and has no bulk/saved-view controls.
- The UI shows scores and “evidence coverage”; in the seeded screenshot coverage rendered as `7500%`, which is a formatting bug.
- Ask Radar is a small generic panel; there is no global command palette or notification center.
- No dedicated approvals, follow-ups, notification center, or opportunity detail routes exist in `/workspace/*`.
- The Postgres `/stage/*` pages do not use a shared workspace shell.

## 6. Baseline usability findings

- Purple/blue gradients and glow effects conflict with the brief’s warm graphite/evergreen identity.
- Very wide overview cards and nested panels make the page tall and difficult to scan.
- Mobile overview stacks huge readiness and metric cards, pushing actions far down the page; the top bar is truncated and lacks global controls.
- Desktop Radar has eleven filter inputs wrapping into several rows, with every opportunity rendered as a large card. Evidence, score and dates are buried in dense metadata lines.
- Source, published date, first seen date and verification date are not presented as a consistent evidence structure.
- The sidebar cannot collapse at 1024–1279px; there is no responsive icon rail.
- Navigation labels wrap awkwardly and static badges distract.
- No keyboard shortcut or global search; notification and approval concepts are absent.
- Existing tests cover shell navigation, ask focus behavior and mobile drawer, but not the redesign’s new surfaces.

## 7. Baseline screenshots

Captured with a local workspace labelled **Demo — Sample Data** using a dedicated demo account. These are test fixtures, not production content.

- `screenshots/ui-redesign/before/overview-1440.png`
- `screenshots/ui-redesign/before/overview-390.png`
- `screenshots/ui-redesign/before/radar-1440.png`
- `screenshots/ui-redesign/before/radar-390.png`
- Additional before captures for all current workspace routes are in the same folder.

## 8. Redesign route mapping

The existing `/workspace/*` URLs remain the canonical feature-complete routes. New brief destinations will be added without duplicating existing capabilities:

| Brief destination | Planned route | Existing implementation to reuse |
|---|---|---|
| Overview | `/workspace/overview` | SQLite counts, runs, opportunities, follow-ups |
| Opportunity Radar | `/workspace/radar` | `RadarClient`, opportunity APIs |
| Career | `/workspace/career` | Opportunity APIs filtered to career, career-specific view |
| Client Acquisition | `/workspace/client` | Opportunity and signal APIs |
| Projects | `/workspace/projects` | Opportunity APIs and project detail |
| Pipeline | `/workspace/pipeline` | `PipelineWorkspace`, stage APIs |
| My Profile | `/workspace/profile` (alias of onboarding profile) | Existing profile/facts/track APIs |
| Evidence Library | `/workspace/evidence` | Box and evidence APIs |
| Preparation Studio | `/workspace/preparation` | Existing preparation APIs |
| Approvals | `/workspace/approvals` | Document and approval APIs |
| Agent Activity | `/workspace/agent` | Runs, activities and receipts |
| Insights | `/workspace/insights` (Growth) | Reports and outcomes |
| Settings | `/workspace/settings` | Integrations, schedule and notifications |
| Opportunity detail | `/workspace/opportunities/[id]` | Existing opportunity, assessment, evidence, preparation APIs |
| Notifications | `/workspace/notifications` | Notification APIs |

The Postgres `/stage/*` routes must continue to work; the design tokens and shared shell will be applied there without removing any stage capability.

## 9. Non-goals for the first slice

- No framework migration.
- No schema rewrite.
- No new provider calls.
- No simulated discovery results, agent activity or success states.
- No Box delete capability.
- No reuse of the clearly labelled demo dataset in production routes.

## 10. Implementation order

1. Replace legacy visual tokens with the Field Desk tokens and remove gradient/glow styling.
2. Build the reusable shell and shared primitives.
3. Ship Radar → Opportunity detail end to end.
4. Rework Overview from real counts and activity.
5. Rework Career, Client Acquisition and Projects with track-specific columns and filters.
6. Rework Pipeline with track selector, board/table and persisted stage changes.
7. Rework Profile/Evidence with provenance and honest Box permission states.
8. Rework Preparation/Approvals with editable drafts and explicit confirmation.
9. Rework Agent Activity/Ask Radar with real structured runs.
10. Add Insights, Settings, notifications and onboarding polish.
11. Run responsive, keyboard, reduced-motion and build/test verification.

## 11. Implemented redesign status

The Field Desk direction is now implemented across the feature-complete `/workspace/*` application.

### 11.1 Shared system

- Warm graphite/evergreen surfaces, copper actions, sage evidence accents, Inter text and IBM Plex Mono metadata in `src/app/globals.css`.
- Real shared workspace shell in `src/components/shell/workspace-shell.tsx` with a collapsible desktop rail, mobile navigation drawer, global search, keyboard command palette, Ask Radar, notifications link, account menu and real agent status.
- Shared buttons, cards, panels, badges, dialogs, tables, filter bars, empty/loading/error states and responsive rules.
- Lucide icons replaced hand-written inconsistent icons and decorative sparkles in navigation.

### 11.2 Routes completed

| Route | Result |
|---|---|
| `/workspace/overview` | Real counts, run status, schedule, follows-ups, deadlines, preparation/outcome links and pending-approval attention item |
| `/workspace/radar` | API-backed radar with track presets, quick views, search, paging, save/dismiss |
| `/workspace/career`, `/workspace/client`, `/workspace/projects` | Real track-filtered radar views; Career is no longer a setup placeholder |
| `/workspace/opportunities/[id]` | Full evidence-first opportunity detail and real actions |
| `/workspace/pipeline` | Board/list, details panel, track selector, persisted stage transitions |
| `/workspace/evidence` | Real Box consent/listing/indexing, evidence facts and review decisions |
| `/workspace/onboarding` | Full profile/track wizard in the new shell |
| `/workspace/preparation` | Real preparation, revision, approval, export and Box-upload workflow |
| `/workspace/approvals` | New Approval Center over real pending agent plans and document approval records; approve/reject plans with confirmation |
| `/workspace/agent` | Real runs, steps, run controls, receipts and routing history |
| `/workspace/notifications` | New Notification Center derived from live plans, follow-ups, profile facts, failed evidence files, run warnings and high-priority results |
| `/workspace/growth` | Real report filters, metrics, sources, outcomes and insights |
| `/workspace/settings` | Real provider policies in compact disclosures, schedule and alert preferences |
| `/workspace/runs/[id]` | Redesigned run receipt linked from Agent Activity and notifications |

The onboarding and growth capabilities remain at `/workspace/onboarding` and `/workspace/growth`; no duplicate `/profile` or `/insights` pages were added. Their existing URLs are linked from navigation and the command palette. `/workspace/approvals` and `/workspace/notifications` are new first-class routes.

The separate PostgreSQL `/stage/*` application was not redesigned or rewired. Its existing routes and authentication remain in place; it inherits only shared global tokens and nothing in the new workspace shell is required by it.

### 11.3 Verification

- `npm run typecheck` — passed.
- `npm run build` — passed; all 60 static pages generated and the new routes are in the route table.
- `npm test -- --reporter=dot` — 421 tests passed, 122 skipped. One worker-startup integration test timed out under the parallel suite; rerunning `tests/integration/fly-runtime.test.ts` alone passed all 18 tests.
- Browser workflow checks passed:
  - `scripts/check-radar-workflow.mjs`
  - `scripts/check-pipeline-workflow.mjs`
  - `scripts/check-agent-workflow.mjs`
  - `scripts/check-growth-settings-workflow.mjs`
  - `scripts/check-approval-workflow.mjs` — notification link opened the Approval Center and a real plan moved from `pending_review` to `queued`.
  - `scripts/check-shell-workflow.mjs` — command palette returned real results; mobile drawer navigated without overflow.
- `node scripts/check-accessibility.mjs` — no serious or critical WCAG A/AA findings on the eleven primary workspace routes.
- Screenshot set: `screenshots/ui-redesign/step11/` (includes populated Approval Center and Notification Center at 1440 and 390 widths) and `screenshots/ui-redesign/step12/` (final state after workflow checks).

### 11.4 Boundaries and tooling notes

- Box/Tavily and outbound email actions still depend on connected provider credentials; the UI exposes real unavailable states and never reports success without a verified response.
- Approval and notification screens are projections of existing records. There is no new approval, inbox or read-state table, so no mark-as-read state is claimed or persisted.
- The repository's `npm run lint` script uses `next lint`, which this installed Next.js version does not provide, and the repository has no ESLint configuration. TypeScript and production compilation pass.
- The full test run contains environment-gated PostgreSQL/Box tests that are skipped without their service configuration.
- The local demo data is explicitly labelled **Demo — Sample Data**; verification did not introduce sample-only data into production routes.
