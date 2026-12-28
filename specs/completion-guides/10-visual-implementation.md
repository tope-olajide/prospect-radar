# Visual implementation guide

**Applies to** — Tasks 1.7, 1.10, 1.11, 3.8, 3.9, 4.8, 5.3, 5.6, 6.7, 7.3, 8.5, 9.2, 9.4 and 9.5. Also apply the component rules whenever a later slice adds a screen.

**Source** — [UI direction](../ui-ux-direction.md) and [completion tasks](../completion-tasks.md). These are proposed implementation choices. Adjust only when browser verification exposes a usability problem.

## 1. Build the foundation in task 1.7

1. Import src/app/globals.css from the root layout. Define CSS custom properties for canvas #0B1020, surface #131C30, elevated #1C2942, border #31405C, text #F1F5FF, muted #B4C2DA, violet #A78BFA, cyan #5EEAD4, amber #FBBF24 and rose #FB7185.
2. Set a system sans font stack, 16 px body text, 32 px page titles, 20 px section titles and tabular numerals. Use 8 px spacing increments and 12–16 px panel radii.
3. Create src/components/ui primitives with native semantics. Button accepts variant, disabled and pending. Field connects label, hint and error IDs to its control. StatusBadge accepts a textual status and icon. Panel accepts a heading and content. EmptyState accepts a title, explanation and action. Dialog restores focus on close.
4. Create the authenticated workspace layout in src/app/workspace/layout.tsx. Render a 240 px navigation rail and flexible main region at widths of 1100 px and above. Use a compact rail or drawer from 768–1099 px. Below 768 px use a top bar and modal navigation drawer.
5. Show the active navigation item with aria-current=page. Use descriptive labels for icon buttons. Keep unavailable destinations visibly unavailable until their slice provides a working route.
6. Add a skip link, visible focus rings and a single main landmark. Keep content width fluid with 24 px desktop and 16 px mobile gutters.

**Check** — At 1440×900, 768×1024 and 390×844, there is no horizontal page overflow. A keyboard user can reach every control, close a drawer with Escape and return to its trigger.

## 2. Overview composition in task 3.9

1. Place the page title and short workspace greeting above a hero panel. Put the Scan opportunities action on the left and a decorative radar diagram on the right. At mobile widths stack the action above the diagram.
2. Use a subtle violet-to-cyan gradient, a radial grid and concentric rings. Keep the body text on a solid high-contrast surface. Mark purely decorative SVG content aria-hidden.
3. Place four compact metric panels below the hero for active tracks, new opportunities, priority items and next actions. Hide metrics whose supporting slice is not implemented, or show a setup explanation.
4. Put priority opportunities and upcoming actions below the metrics. Each populated row links to a real opportunity or reminder. Empty sections explain the next available action.
5. Use the same server query and filters as Radar for counts. Never hardcode sample metrics in production.

**Check** — Compare each displayed count to a seeded test database. Clicking a metric opens the matching filtered list. With no data, the hero offers setup or scan and all displayed counts are truthful.

## 3. Radar and detail in tasks 3.8 and 4.8

1. Put search, track and priority filters above the result list. Add remaining filters in a labelled expandable panel. Store filters in the URL so refresh and back navigation preserve them.
2. Each card shows a track badge, title, organization, location, freshness, score, uncertainty and next action. Use violet for Career, cyan for Client Acquisition and amber for Projects. Include text labels with every color.
3. On desktop, selecting a result opens a detail panel beside the list when space permits. At mobile widths navigate to the detail route. Preserve the selected ID and support a direct link.
4. Detail shows source links, requirement evidence, dimension scores, mandatory eligibility, contacts when public, and timeline. Offer Save, Dismiss and Prepare only when the server permits them.
5. A scan begins only after the POST succeeds. Poll its run ID while active. A failed request leaves the prior results visible and shows Retry. Stop polling on completed, partial, failed or cancelled.
6. Animate the radar sweep briefly when a real step completes. Reveal a marker only when a persisted result arrives. Provide a textual status for the same event. Never simulate activity with a perpetual sweep.
7. When no results match, show Clear filters and Scan opportunities. When a connector is unavailable, link to its actual settings state.

**Check** — Open a result, reload the URL, save it and return to the same filtered list. Test a scan failure, a terminal run and reduced motion.

## 4. Onboarding in tasks 1.10 and 1.11

1. Use a labelled step indicator with completed, current and remaining states. Show profile description, fact review, independent tracks and optional setup in that order.
2. Display facts in editable cards with source and confidence. Confirm, edit and reject call the fact decision endpoint. Keep failed edits in the form.
3. Show three independent track cards. Each card has an explicit toggle and its own preference fields. A checkmark and text identify active state.
4. Animate step entry for 180 ms with opacity and at most 8 px vertical translation. Move focus to the new heading. Do not animate form height.
5. Persist completed steps only after a successful response. On reload, restore the saved step and explain incomplete setup.

**Check** — Use keyboard only to select two tracks, leave and return. Reduced motion shows the same content immediately.

## 5. Evidence and Studio in slices 2 and 6

1. Evidence Library shows the approved Box root, indexing status, search field and a file list. Each row includes filename, version, status and a source link.
2. Show proposed facts with their page, slide or sheet location. Confirm and reject in place. A local removal confirmation explicitly says the Box original remains unchanged.
3. Studio uses an editor column and an evidence panel. On narrow screens use labelled tabs. Show each claim's linked fact and Box version and list unsupported requirements separately.
4. Place Save revision, Review, Approve, Export and Save to Box in a clear action bar. Disable only actions that require a pending operation or unmet prerequisite. Explain disabled actions.
5. Approval opens a focus-managed dialog showing the exact revision and destination. Editing invalidates prior approval. A failed upload preserves the draft and offers reconciliation.

**Check** — Edit a draft, invalidate approval, approve the new revision and reopen the saved Box version. Test conflict and upload failure without losing text.

## 6. Pipeline, agent and settings

1. Pipeline uses track-specific columns on wide screens and a labelled list with stage controls on mobile. A contact or submission transition opens a confirmation dialog. Cancel leaves the record unchanged.
2. Agent Activity shows a chronological run timeline, expandable tool events, provider and usage details, and a pause or resume control. Show actual persisted state and redact private fields.
3. Settings shows connector cards with status, permitted operations, allowance source and next action. Email settings separate verification from consent and show each track independently.
4. Growth charts include a text table and links to supporting opportunities. Show insufficient data when the sample is too small.

**Check** — Verify stage confirmation, pause, unsubscribe and settings errors using isolated browser fixtures. Test all controls with keyboard navigation.

## 7. Motion and performance

| Element | Duration | Behavior |
| --- | --- | --- |
| Buttons and cards | 120–180 ms | Background or border change, at most 2 px hover lift |
| Navigation content | 150–200 ms | Opacity transition without moving focus |
| Dialog and drawer | 180–240 ms | Opacity and small transform, then restore focus on close |
| Result arrival | 180 ms | Fade and up to 8 px translation, stagger only the first few arrivals |
| Score display | 250–350 ms | Animate only a changed value, expose the final numeric value immediately |
| Scan sweep | One short event | Trigger on a persisted step, stop at completion or failure |

Prefer transform and opacity. Do not animate layout dimensions or flash. Under prefers-reduced-motion, remove movement, stagger and sweeps. The status text must remain complete. Avoid replaying entry animations on every poll.

## 8. Visual verification

1. Use isolated deterministic fixtures for empty, populated, loading, error and denied states. Never inject these records into production.
2. Capture screenshots at 1440×900, 768×1024 and 390×844 after animations settle. Review differences before accepting a baseline.
3. Run axe on each primary screen and check keyboard traversal, focus restoration and status announcements.
4. Run reduced-motion tests and confirm no active scan animation after a terminal state. Check contrast for actual foreground and background pairs.
5. Measure cumulative layout shift in a controlled browser run. Target at most 0.1 and record browser and fixture conditions.
6. Verify that every visible action reaches the intended route and that error states preserve user input.

**Completion** — A screen passes only when its data, interactions, responsive layout and motion checks pass together.
