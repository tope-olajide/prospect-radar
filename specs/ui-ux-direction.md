# Prospect Radar UI and motion direction

**Status** — Proposed visual direction for the completion slices. The current repository has no implemented visual system. Values below are design choices to validate in the browser.

## Experience

Create a refined, dark workspace with an unmistakable radar identity. The first screen should communicate a clear next action, the state of discovery and the evidence behind each result. Use vivid color in small areas to guide attention. Let typography, spacing and content carry the hierarchy.

### Color tokens

| Role | Proposed value | Use |
| --- | --- | --- |
| Canvas | `#0B1020` | App background |
| Surface | `#131C30` | Sidebar and panels |
| Elevated surface | `#1C2942` | Menus, selected rows and dialogs |
| Border | `#31405C` | Separators and boundaries |
| Text | `#F1F5FF` | Titles and primary labels |
| Muted text | `#B4C2DA` | Supporting information |
| Violet | `#A78BFA` | Primary actions and focus accents |
| Cyan | `#5EEAD4` | Verified evidence and active discovery |
| Amber | `#FBBF24` | Review and uncertain signals |
| Rose | `#FB7185` | Errors and disqualification |

Use a restrained violet-to-cyan gradient in the overview header and radar visualization. Pair every status color with a label or icon. Verify WCAG AA contrast for actual foreground and background combinations, including text on gradient buttons.

Give Career a violet accent, Client Acquisition a cyan accent and Projects an amber accent. Use tinted badges and thin accents on cards so the track remains recognizable without relying on color alone. On Overview, place the radar visualization beside a concise summary and the primary scan action. Use a subtle radial grid inside the visualization and keep decorative elements outside the reading order.

### Typography and layout

- Use a locally available system sans stack with clear numerals. Set the main title near 32 px, section headings near 20 px and body text at 15–16 px. Use tabular numerals for scores, dates and counts.
- Use an 8 px spacing scale, 12–16 px panel corners and subtle one-pixel borders. Keep line lengths comfortable. Use generous spacing around primary actions.
- On desktop, use a 240 px navigation rail, a flexible content column and a contextual detail panel when space permits. Keep the current location and workspace context visible.
- At tablet widths collapse the rail to labelled icons or a drawer. At narrow widths use a top bar, accessible navigation drawer and a full-width detail route. Avoid horizontal scrolling for ordinary content.
- Put Overview, Radar, Career, Client Acquisition, Projects, Pipeline, Evidence Library, Preparation Studio, Agent Activity and Settings in the navigation. Use real route state and active indicators.

## Screen composition

| Screen | Primary composition |
| --- | --- |
| Sign-in and onboarding | Branded sign-in panel, step progress, editable fact review, independent track cards, optional Box and email setup. Preserve progress and show field errors inline. |
| Overview | Greeting and scan action, compact real metrics, a radar visualization with source status, prioritized opportunities and upcoming actions. Show onboarding prompts and zero counts when empty. |
| Radar | Search and filter controls, readable opportunity cards or rows, type badges, score with uncertainty, source and next action. Opening a result reveals requirements, evidence, freshness, contacts and timeline. |
| Career, Client Acquisition, Projects | Shared list and detail patterns with track-specific filters and terminology. Label a hypothesized client need as potential fit. Show project deadlines and budget provenance. |
| Evidence Library | Folder consent summary, file list and version badges, searchable facts, source links and confirmation controls. Show indexing progress and recoverable errors. |
| Preparation Studio | Opportunity selector, evidence packet alongside the editor, version history and explicit review and Box save actions. Surface unsupported claims and exact approval payloads. |
| Pipeline | Track-specific stages, accessible list alternative to the board, activity timeline and follow-up controls. Require confirmation for contact or submission. |
| Agent Activity | Run timeline, tool steps, provider choices, allowance and checkpoint status. Provide working pause and resume actions. |
| Settings and notifications | Connector status and budgets, schedule settings, independently selected alert tracks, verification, consent and unsubscribe state. |
| Growth | Evidence-linked skill trends and source/outcome comparisons. Label insufficient data and use confirmed events for metrics. |

## Motion

The signature visualization uses concentric rings and source or opportunity markers. Animate a short sweep only when a real scan advances. Markers appear when persisted results arrive. Provide a text equivalent and never imply activity when no run is active.

| Interaction | Proposed behavior |
| --- | --- |
| Navigation | 150–200 ms opacity transition on the changed content. Keep focus and scroll behavior predictable. |
| Buttons and cards | 120–180 ms border or background change, with at most 2 px lift on pointer hover. Provide an equally visible focus state. |
| Detail panel and drawer | 180–240 ms slide and fade. Trap focus in modal dialogs and restore it on close. |
| Scan progress | Animate the progress indicator only from actual job state. Use a short sweep on step completion and show a textual status. |
| Result arrival | 180 ms fade and up to 8 px translation. Limit stagger to the first few items and avoid replaying on every refresh. |
| Score and charts | Animate from the previous value to the persisted value over 250–350 ms. Expose the numeric value immediately to assistive technology. |
| Loading and errors | Use stable skeleton dimensions for genuine loading. Stop animations on completion and show an actionable error state. |

Honor `prefers-reduced-motion` across CSS and JavaScript. Disable sweeps, movement and stagger in that mode. Avoid flashing, perpetual decorative motion and animated layout properties. Prefer transform and opacity. Keep interactions usable without animation.

## Acceptance checks

- Capture deterministic authenticated screenshots at 1440×900, 768×1024 and 390×844 for the main screens, plus loading, empty, error and populated states. Use clearly labelled test fixtures only in isolated tests.
- Verify keyboard traversal, visible focus, accessible names, dialog focus restoration, status announcements and reduced-motion behavior with Playwright and axe.
- Assert that scan indicators follow persisted job events and that empty workspaces never show invented results or metrics.
- Check layout overflow, readable text contrast, touch targets and responsive navigation. Review visual snapshots alongside functional tests before accepting each slice.
- Measure interaction and rendering performance in automated browser tests. Investigate layout shifts and long tasks introduced by motion. Keep motion code small and load heavier charts only where needed.
- Use a cumulative layout shift target of at most 0.1 in the controlled visual test. Record the browser and fixture conditions with results. Check keyboard interactions with animation enabled and with reduced motion.
