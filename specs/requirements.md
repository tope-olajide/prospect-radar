> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar requirements

**Stage** — 1, requirements approved for design  
**Review** — Approved through the user's instruction to proceed with design, spec-requirements-review  
**Source** — [Product specification](../docs/prospect-radar-product-specification.md), [specification workflow](../docs/spec-agent-system-prompt.md), and the user's vertical-slice, notification and cost constraints  
**Research checked** — 27 December 2026

## 1. Product and problem

Prospect Radar is a personal opportunity-acquisition agent. It builds a shared, evidence-backed professional profile, discovers and qualifies opportunities across several tracks, prepares tailored materials, and helps the user pursue and track outcomes. It runs on a Fly.io Sprite, uses Box as the professional evidence workspace, and sends opt-in opportunity alerts through Resend.

For example, an independent designer may search local business announcements, inspect each company, compare possible needs with their portfolio, draft introductions and track replies in a spreadsheet. A public announcement can suggest a fit without establishing buying intent. Repeated research and disconnected records make it difficult to prioritize credible leads or follow up. A software engineer pursuing employment and contracts faces a similar problem across different sources and application processes. These are illustrative scenarios.

The product helps users find and act on relevant opportunities. It makes no guarantee of employment, revenue, responses or contracts.

## 2. Users and permissions

- **Primary users** — Job seekers, freelancers, consultants, agencies or small studios, project professionals, skilled tradespeople and local service providers. Hybrid professionals can activate several tracks together.
- **Secondary users** — Graduates, career changers, educators, trainers, creators and professionals returning from a career break.
- **Workspace owner** — The authenticated individual controls profile facts, selected Box content, tracks, notification consent, research budgets, drafts, approvals and recorded outcomes.
- **Demo visitor** — Access is limited to an explicitly authorized demo session or isolated sample workspace. Visitors cannot access the owner's real files, email settings or external actions.
- **Scheduled agent** — Acts only within the owner's saved permissions and budgets. It cannot grant itself consent or change goals.
- **Outside the audience** — Enterprise sales teams, recruiting employers, bulk email operators and marketplace payment operators. The initial product is a single-user personal workspace, with a separately protected demo context if offered.

## 3. Scope and boundaries

### Included

- Guided onboarding, a shared professional profile, fact confirmation and multiple independently configurable tracks.
- Career, Client Acquisition and Project Discovery; Growth and Positioning analyzes observed demand and confirmed outcomes.
- Real Box workspace selection, ingestion, indexing, evidence retrieval, generated-file upload and later retrieval.
- Public discovery through Fly connectors, prioritizing Exa and SerpApi for complementary search tasks. Tavily, Firecrawl, Geonode, Hyperbrowser, Linkup and other reviewed providers can serve eligible tasks within verified free allowances. Include supported public source adapters and manual entry.
- Evidence-backed classification, deduplication, freshness checks, explainable track-specific qualification and user corrections.
- Tailored application, outreach and project preparation; editable drafts, approvals, provenance, export and Box storage.
- Distinct pipelines, contacts, activity timelines, reminders, outcome reporting and persistent agent activity.
- Scheduled Fly Automations, recoverable runs, authenticated UI, accessible interactions and privacy controls.
- Email verification and opt-in relevant-opportunity alerts using the Fly Resend connector, with preferences, delivery tracking and unsubscribe.
- Budget controls and a truthful record of each connector's contribution to the workflow.

### Excluded or deferred

- Bulk outreach, automatic applications or bids, payment processing, contract acceptance and unrestricted autonomous external actions.
- Private-site scraping, login or CAPTCHA bypass, guessed contact addresses and unauthorized data collection.
- Multi-tenant SaaS billing, team permissions and enterprise CRM features.
- Optional GitHub enrichment for user-selected repositories, with read-only access and confirmation of authorship, may follow core slices. No paid enrichment or redundant connector is required.
- A narrowly scoped outbound-action automation rule is a future option requiring separate approval and safeguards. Initial external submissions and outreach are user-controlled. Opt-in alerts to the user's verified address are a separate notification permission.

### Decisions and assumptions

- The attached specification supplies the preferred Next.js/TypeScript, React, Tailwind, shadcn/ui, SQLite/Drizzle and FTS5 stack. Versions and model provider remain design decisions. No application code or package manifest was present in the inspected repository.
- The application and agent run on one durable Fly Sprites 2 Sprite. Connector credentials remain in Fly's gateway; provider access is restricted to the intended Sprite. Live connection and account entitlements have not been verified.
- The user requests no paid services. Free allowances and time-limited trials are acceptable only with a hard application budget and no automatic paid overage. Fly compute, a verified sending domain, model access and provider trials may still require money. A zero-cost live deployment is unverified until actual account terms and resources are checked. Do not promise it.
- Proposed defaults are opt-in email, high-priority matching alerts, immediate delivery or a user-selected digest, and approval-required external actions. Thresholds, cadence, budgets and time zone are editable. Exact defaults and the permitted model provider remain review decisions.
- The application should continue using local records and manual entry when integrations are unavailable. A missing required integration is shown as incomplete and cannot be represented as a successful live workflow.

## 4. Development approach

Implement successive vertical slices. Each slice includes the UI, server logic, persistence, agent operations, real integrations where required, failure handling and automated verification. Complete and verify the current slice before starting the next. The sequence below is a proposed order for later task planning.

| Slice | End-to-end outcome |
| --- | --- |
| 1 | Authenticated workspace, durable profile and track onboarding with saved preferences |
| 2 | Box workspace consent, real document ingestion, fact review and evidence browsing |
| 3 | Real public discovery for one track, normalized results, source links and recoverable runs |
| 4 | Multi-track discovery with budget-aware connector routing, deduplication and explainable qualification |
| 5 | Verified email onboarding, matching alerts, opt-out and observable delivery recovery |
| 6 | Career, client and project preparation with Box evidence packets, version lineage, review and real Box uploads |
| 7 | Track-specific pipelines, notes, confirmed actions, reminders and outcome history |
| 8 | Persistent agent control, scheduled discovery and notification processing on Fly, restart recovery |
| 9 | Growth insights, reports, accessibility and security regression checks across the complete journey |

Foundational security and persistence apply from the first relevant slice. A slice cannot pass on placeholder UI or mocked production integrations. Automated tests may use isolated provider doubles; verify real connector paths in an authorized test environment before marking integration work complete. The later task plan may split slices into smaller complete increments.

## 5. Use cases

### UC-01 — Onboard a hybrid professional

**Actor** — Workspace owner. **Trigger** — First sign-in. **Preconditions** — Authenticated workspace.

1. Describe professional skills and services in natural language.
2. Review proposed facts, correct or reject them, and select Career, Client Acquisition and Project Discovery.
3. Set location, work preferences, rates, availability and exclusions per track.
4. Choose Box workspace and evidence, autonomy and optional email preferences.
5. Save and start a first scan.

**Alternate** — Invalid fields remain editable. Declined Box or email consent leaves the corresponding integration disabled. Failed model extraction permits manual entry.  
**Outcome** — A persisted profile and explicitly selected tracks are available after sign-in.

### UC-02 — Import professional evidence

**Actor** — Workspace owner. **Trigger** — Connect or re-index Box. **Preconditions** — Restricted connector access and consent to the selected workspace.

1. Select an existing folder or approve creation of the suggested structure.
2. Select files, inspect indexing progress and review extracted facts.
3. Confirm, edit or reject facts and search the evidence library.
4. Reopen a source in Box or re-index a changed version.

**Alternate** — Unsupported, oversized, image-only or unreadable files show a recoverable status; OCR is offered for image-only PDFs. Revoked access prompts reconnection.  
**Outcome** — Confirmed facts retain file/version/location provenance and originals remain unchanged.

### UC-03 — Discover and qualify opportunities

**Actor** — Owner or scheduled agent. **Trigger** — Manual scan, natural-language request or scheduled run. **Preconditions** — At least one active track and available authorized source.

1. Load preferences and confirmed facts; plan track-specific searches within budget.
2. Search supported sources, extract shortlisted pages and verify original links using the configured routing policy.
3. Normalize, deduplicate and classify each result; score against the relevant track.
4. Show evidence, gaps, priority and a next action in the Radar and record the run.

**Alternate** — A source fails or budget is exhausted. Preserve successful results, explain skipped work and resume only eligible unfinished steps. A business signal remains a potential prospect unless a direct request is verified.  
**Outcome** — Relevant records are persisted with sources and explanations.

### UC-04 — Receive a relevant opportunity email

**Actor** — Owner and notification worker. **Trigger** — User opts in and a qualifying new result is found. **Preconditions** — Verified address, enabled category and valid preferences.

1. Save selected tracks, priority rules, cadence, time zone and consent.
2. Evaluate the result against the current profile and track criteria.
3. Queue an alert or include it in the next digest, deduplicate and send through Resend.
4. Display the delivery state and link to the authenticated opportunity detail.
5. Owner can unsubscribe or change preferences at any time.

**Alternate** — An unverified address, disabled track, excluded result or revoked consent blocks sending. Retry transient failures safely; surface permanent failures and stop sending to suppressed addresses.  
**Outcome** — Only eligible opportunities reach the verified user address, with a usable opt-out.

### UC-05 — Prepare and pursue a result

**Actor** — Owner. **Trigger** — Open a qualified opportunity. **Preconditions** — Source record and sufficient confirmed evidence.

1. Inspect requirements, score and source, then select the relevant preparation workflow.
2. Retrieve matching Box evidence and generate an editable application, outreach draft or proposal.
3. Review facts and approve saving the selected version to Box.
4. Send or submit through the chosen external channel after review.
5. Confirm the action, record a follow-up and later record the outcome.

**Alternate** — Missing evidence produces questions or a clearly incomplete draft. Upload failure preserves the draft and offers safe retry. A draft or upload never counts as a submission.  
**Outcome** — The precise prepared version and confirmed pursuit history remain linked to the opportunity.

### UC-06 — Resume after interruption

**Actor** — Scheduled agent or owner. **Trigger** — Sprite wakes, process restarts or a run is resumed. **Preconditions** — Durable state exists.

1. Load the last committed checkpoint and inspect pending work.
2. Reconcile uncertain external writes before retrying.
3. Continue remaining steps within budget and record progress.
4. Show completed, failed and skipped steps in Agent Activity.

**Alternate** — A provider cannot confirm a previous write. Pause the affected action for reconciliation instead of duplicating it.  
**Outcome** — Completed work survives and the owner can inspect recovery.

### UC-07 — Learn and manage follow-ups

**Actor** — Owner. **Trigger** — A reply, interview, meeting or outcome is recorded. **Preconditions** — Existing opportunity.

1. Record the confirmed event and update its permitted pipeline stage.
2. Review a context-based follow-up suggestion and set or dismiss it.
3. View upcoming actions and reports on sources, tracks and confirmed outcomes.

**Alternate** — A contact requests no further contact. Suppress future outreach reminders for that contact. With no outcomes, show an empty report.  
**Outcome** — Reports and recommendations reflect recorded evidence and user-confirmed outcomes.

## 6. Functional requirements

Each numbered criterion is independently verifiable. IDs remain stable during revisions.

### REQ-01 — Secure workspace

**User story** — As a workspace owner, I want a protected workspace so that my professional data stays private.

1. REQ-01.1 — WHEN a valid owner signs in, the system SHALL establish a secure session.
2. REQ-01.2 — IF a request lacks an authorized session, THEN the system SHALL deny access to workspace data.
3. REQ-01.3 — IF a session requests another workspace's records, THEN the system SHALL deny access without revealing record contents.
4. REQ-01.4 — WHEN the owner signs out, the system SHALL invalidate the session.
5. REQ-01.5 — IF repeated sign-in attempts exceed the configured limit, THEN the system SHALL temporarily restrict attempts.

### REQ-02 — Professional profile

**User story** — As a professional, I want to describe my capabilities so that discovery reflects my actual work.

1. REQ-02.1 — WHEN the user submits a professional description, the system SHALL propose structured skills, services and goals for review.
2. REQ-02.2 — WHEN the user confirms or edits a fact, the system SHALL persist its value and verification status.
3. REQ-02.3 — WHEN the user rejects a proposed fact, the system SHALL exclude it from matching and generated claims.
4. REQ-02.4 — The system SHALL store source type, confidence, confirmation state and last-checked date for important facts.
5. REQ-02.5 — IF model extraction fails, THEN the system SHALL allow manual profile entry.

### REQ-03 — Multi-track preferences

**User story** — As a hybrid professional, I want independent tracks so that I can pursue several kinds of work together.

1. REQ-03.1 — WHEN the user activates several tracks, the system SHALL persist each track's settings independently.
2. REQ-03.2 — WHEN a user saves preferences, the system SHALL retain location, work mode, compensation or rate, availability, target industries and exclusions where applicable.
3. REQ-03.3 — IF the agent suggests a new track, THEN the system SHALL require user confirmation before activation.
4. REQ-03.4 — WHILE a track is paused, the system SHALL exclude it from new scheduled searches and alerts.
5. REQ-03.5 — WHEN the user changes a track preference, the system SHALL apply the new value to subsequent qualification.

### REQ-04 — Box workspace consent

**User story** — As an owner, I want to select my Box workspace so that only intended professional files are indexed.

1. REQ-04.1 — WHEN Box setup opens, the system SHALL explain the connector's account-wide read/write grant and application folder restrictions.
2. REQ-04.2 — WHEN the owner selects a workspace, the system SHALL persist the approved folder IDs.
3. REQ-04.3 — WHEN folder creation is approved, the system SHALL create the selected workspace structure under the approved parent.
4. REQ-04.4 — IF a Box operation targets a folder or file outside the approved workspace, THEN the system SHALL deny the operation.
5. REQ-04.5 — IF Box access is revoked or expired, THEN the system SHALL show a reconnect state.

### REQ-05 — Evidence ingestion

**User story** — As an owner, I want searchable evidence from Box so that my recommendations use my professional proof.

1. REQ-05.1 — WHEN the owner selects supported files, the system SHALL read them through the Box connector and index extracted text.
2. REQ-05.2 — The system SHALL support PDF, DOCX, TXT, Markdown, PPTX and XLSX extraction.
3. REQ-05.3 — IF a PDF contains only images, THEN the system SHALL offer an OCR fallback with visible processing status.
4. REQ-05.4 — WHEN extraction produces a fact, the system SHALL record the Box file ID, version, filename and source location.
5. REQ-05.5 — IF a file cannot be parsed, THEN the system SHALL retain an actionable per-file error and continue other files.
6. REQ-05.6 — WHEN a changed Box version is re-indexed, the system SHALL preserve user-confirmed facts for review without silently overwriting them.
7. REQ-05.7 — The system SHALL leave original Box files unchanged during ingestion.

### REQ-06 — Evidence library

**User story** — As an owner, I want to inspect my evidence so that I can verify the basis of a claim.

1. REQ-06.1 — WHEN the owner searches the library, the system SHALL return indexed matching files and facts within the selected workspace.
2. REQ-06.2 — WHEN the owner opens an evidence item, the system SHALL show its source, confirmation state and linked opportunities.
3. REQ-06.3 — WHEN the owner removes a local index entry, the system SHALL stop using that entry in future retrieval.
4. REQ-06.4 — The system SHALL provide a link to manage original files in Box without offering unsupported Box deletion or sharing operations.

### REQ-07 — Connector health and restrictions

**User story** — As an owner, I want to see integration status so that I can resolve setup problems.

1. REQ-07.1 — WHEN an integration check runs, the system SHALL distinguish connected, setup required, restricted, reauthorization required and unavailable states.
2. REQ-07.2 — The system SHALL discover gateway endpoints through the authorized Sprite connector mechanism and keep provider credentials out of the browser and agent context.
3. REQ-07.3 — IF a connector denies access, THEN the system SHALL stop that operation and show the relevant setup guidance.
4. REQ-07.4 — The system SHALL restrict Box, Resend and every enabled discovery connector to approved server-side operations.

### REQ-08 — Search planning and source routing

**User story** — As an owner, I want targeted searches so that discovery uses my preferences and available credits effectively.

1. REQ-08.1 — WHEN a scan starts, the system SHALL build track-specific queries from active preferences and confirmed facts.
2. REQ-08.2 — WHEN a query is planned, the system SHALL select an available permitted source based on capability, cache freshness and remaining budget.
3. REQ-08.3 — WHEN discovery runs, the system SHALL select among enabled Exa, SerpApi, Tavily, Firecrawl, Geonode, Hyperbrowser, Linkup and other approved provider operations according to capability, remaining allowance and source policy.
4. REQ-08.4 — IF a supported public job-board API can answer a query, THEN the system SHALL prefer its structured records when permitted.
5. REQ-08.5 — WHEN a source is unavailable, the system SHALL use an eligible alternative or mark that portion of the run skipped.
6. REQ-08.6 — The system SHALL respect source access restrictions and support manual URL or record entry for unsupported sources.

### REQ-09 — Creative source workflows

**User story** — As a service provider, I want public business signals investigated so that I can find credible prospects.

1. REQ-09.1 — WHEN public search identifies a relevant business announcement, the system SHALL extract the original page and record the observed signal.
2. REQ-09.2 — WHEN a public organization site is shortlisted, the system SHALL use permitted mapping or targeted page retrieval to locate relevant service, procurement or contact pages.
3. REQ-09.3 — WHEN a public signal suggests a possible need, the system SHALL label the result as a potential prospect with the supporting source.
4. REQ-09.4 — WHEN a published request is found, the system SHALL distinguish it from inferred demand.
5. REQ-09.5 — The system SHALL record which provider and source contributed each evidence item.
6. REQ-09.6 — IF a contact is not publicly listed, THEN the system SHALL leave the contact unknown.

### REQ-10 — Credit and cost controls

**User story** — As an owner with no paid budget, I want bounded usage so that discovery does not trigger charges.

1. REQ-10.1 — The system SHALL default paid usage and automatic top-ups to disabled.
2. REQ-10.2 — WHEN a provider operation is planned, the system SHALL reserve its estimated credit cost against the configured provider and run budgets.
3. REQ-10.3 — IF the remaining allowance cannot cover the operation, THEN the system SHALL skip or defer it and explain the limit.
4. REQ-10.4 — WHEN usage is reported, the system SHALL reconcile estimated and actual credits and retain an audit record.
5. REQ-10.5 — IF a costly request times out with an unknown outcome, THEN the system SHALL check available usage or request status before retrying.
6. REQ-10.6 — WHEN a reusable result is still fresh, the system SHALL reuse it without issuing a duplicate paid-credit request.
7. REQ-10.7 — IF a provider cannot enforce a hard spending cap, THEN the system SHALL require a free-only account configuration or disable that integration for unattended use.

### REQ-11 — Source evidence and freshness

**User story** — As an owner, I want traceable source facts so that I can assess the credibility of a result.

1. REQ-11.1 — WHEN a result is stored, the system SHALL record its canonical source URL, source name, first-seen time and last-verified time.
2. REQ-11.2 — The system SHALL store publication date separately from fetch time and leave unknown dates unset.
3. REQ-11.3 — WHEN a fact is extracted, the system SHALL retain its source excerpt or reference and identify primary or secondary sourcing.
4. REQ-11.4 — IF a listing closes or disappears, THEN the system SHALL preserve history and update availability with the verification time.
5. REQ-11.5 — IF verification fails temporarily, THEN the system SHALL mark freshness as unknown until rechecked.

### REQ-12 — Normalize and deduplicate

**User story** — As an owner, I want one record per opportunity so that repeated scans do not clutter my pipeline.

1. REQ-12.1 — WHEN a result arrives, the system SHALL normalize its type, title, organization, location, source and published terms.
2. REQ-12.2 — WHEN a canonical URL or external ID matches an existing record, the system SHALL update that record.
3. REQ-12.3 — WHEN identity is uncertain, the system SHALL compare organization, title, location and description before merging.
4. REQ-12.4 — IF a duplicate is merged, THEN the system SHALL preserve notes, activity and source references.

### REQ-13 — Classification and qualification

**User story** — As an owner, I want transparent fit assessments so that I can prioritize my time.

1. REQ-13.1 — WHEN a result is qualified, the system SHALL classify it as direct opportunity, evidence-backed prospect, potential fit or unqualified.
2. REQ-13.2 — WHEN scoring completes, the system SHALL show a 0–100 score with track-specific dimensions and evidence.
3. REQ-13.3 — The system SHALL display mandatory eligibility issues separately from weighted fit.
4. REQ-13.4 — WHEN a mandatory requirement is known to fail, the system SHALL assign Disqualified priority.
5. REQ-13.5 — WHEN information is missing, the system SHALL identify the uncertainty without inventing a value.
6. REQ-13.6 — WHEN the user changes scoring weights or corrects an assessment, the system SHALL preserve the correction and recalculate the relevant result.
7. REQ-13.7 — The system SHALL display High priority, Review, Low priority or Disqualified with the reasons for the assignment.

### REQ-14 — Career track

**User story** — As a job seeker, I want relevant roles so that I can assess and pursue suitable employment.

1. REQ-14.1 — WHEN Career discovery runs, the system SHALL search by role, skills, seniority, location and work arrangement.
2. REQ-14.2 — WHEN a role is assessed, the system SHALL separate required and preferred qualifications and evaluate eligibility.
3. REQ-14.3 — WHEN published, the system SHALL display compensation and the original application link.
4. REQ-14.4 — WHEN company research is available, the system SHALL show sourced hiring context and publicly listed relevant contact routes.
5. REQ-14.5 — WHEN preparing an application, the system SHALL recommend the most relevant resume and project evidence.

### REQ-15 — Client Acquisition track

**User story** — As an independent provider, I want researched potential clients so that my outreach has a credible reason.

1. REQ-15.1 — WHEN the user configures an ideal customer profile, the system SHALL store target industries, geography, customer types and service fit.
2. REQ-15.2 — WHEN a prospect is qualified, the system SHALL explain the service-to-signal connection and its evidence strength.
3. REQ-15.3 — WHEN a business contact is found, the system SHALL record the public source and last verification time.
4. REQ-15.4 — WHEN a prospect is researched, the system SHALL show relevant case studies and a suggested discovery question.
5. REQ-15.5 — IF no direct buying request exists, THEN the system SHALL describe the need as a hypothesis.

### REQ-16 — Project Discovery track

**User story** — As a project professional, I want defined opportunities so that I can evaluate scope and bid requirements.

1. REQ-16.1 — WHEN a project is found, the system SHALL extract published deliverables, eligibility, deadline and submission requirements where available.
2. REQ-16.2 — WHEN budget information is present, the system SHALL label it as published, estimated or unknown.
3. REQ-16.3 — WHEN a project is assessed, the system SHALL show scope gaps, capacity concerns and relevant proof.
4. REQ-16.4 — IF a deadline has passed, THEN the system SHALL mark the project unavailable for a new bid.

### REQ-17 — Radar and opportunity detail

**User story** — As an owner, I want a consolidated Radar so that I can review opportunities and choose a next step.

1. REQ-17.1 — WHEN the Radar opens, the system SHALL show type, title, organization, source, location, dates, score, reasons, uncertainty and next action for each result.
2. REQ-17.2 — WHEN filters are applied, the system SHALL support track, type, priority, location, compensation, source, discovery date, deadline, stage and score range.
3. REQ-17.3 — WHEN a result opens, the system SHALL show source freshness, requirements, evidence, contacts, documents, approval state and timeline.
4. REQ-17.4 — WHEN the owner saves or dismisses a result, the system SHALL persist that decision.
5. REQ-17.5 — IF no results match, THEN the system SHALL show an empty state with applicable filter or scan actions.

### REQ-18 — Evidence selection and document integrity

**User story** — As an owner, I want tailored materials grounded in my evidence so that my claims remain accurate.

1. REQ-18.1 — WHEN preparation starts, the system SHALL select confirmed evidence relevant to the target opportunity.
2. REQ-18.2 — The system SHALL record target opportunity, profile fact references, Box file IDs and versions, template version and creation time for each draft.
3. REQ-18.3 — IF a claim lacks confirmed support, THEN the system SHALL omit it or request confirmation.
4. REQ-18.4 — WHEN a user edits a draft, the system SHALL preserve its version history and review status.
5. REQ-18.5 — The system SHALL distinguish draft, reviewed, approved, sent and submitted states.

### REQ-19 — Career preparation

**User story** — As a job seeker, I want tailored application materials so that my experience addresses the role.

1. REQ-19.1 — WHEN the owner requests preparation for a role, the system SHALL generate a tailored resume and cover letter from confirmed facts.
2. REQ-19.2 — WHEN application questions are provided, the system SHALL propose answers with supporting references.
3. REQ-19.3 — WHEN the owner approves a version, the system SHALL make that version available for export and Box saving.
4. REQ-19.4 — IF evidence is insufficient, THEN the system SHALL identify missing information before claiming completion.

### REQ-20 — Client preparation

**User story** — As a service provider, I want a specific introduction so that I can approach a prospect respectfully.

1. REQ-20.1 — WHEN outreach preparation starts, the system SHALL generate a sourced company brief and personalized one-to-one draft.
2. REQ-20.2 — WHEN a discovery meeting is planned, the system SHALL prepare relevant questions and supporting portfolio references.
3. REQ-20.3 — WHEN a follow-up draft is requested, the system SHALL use the recorded interaction and avoid unsupported claims.
4. REQ-20.4 — WHEN a proposal or estimate is requested, the system SHALL use the user's confirmed service terms and rates.

### REQ-21 — Project preparation

**User story** — As a project professional, I want a scoped proposal so that I can review a realistic bid.

1. REQ-21.1 — WHEN proposal preparation starts, the system SHALL draft an approach, milestones, clarification questions and relevant evidence.
2. REQ-21.2 — WHEN user-provided rates are available, the system SHALL calculate a clearly labeled estimate from stated assumptions.
3. REQ-21.3 — IF no budget or rate is known, THEN the system SHALL leave pricing for user input.
4. REQ-21.4 — The system SHALL require user review of proposed commitments and legal terms.

### REQ-22 — Box document persistence

**User story** — As an owner, I want generated files saved to Box so that I can retrieve them later.

1. REQ-22.1 — WHERE document saving is authorized, the system SHALL upload the selected version to its approved opportunity folder.
2. REQ-22.2 — WHEN upload succeeds, the system SHALL store the Box file ID and version linked to the opportunity.
3. REQ-22.3 — WHEN a saved document is opened in a later session, the system SHALL retrieve the recorded Box version when available.
4. REQ-22.4 — IF upload outcome is uncertain, THEN the system SHALL reconcile the remote file before retrying.
5. REQ-22.5 — The system SHALL create a deliberate new file or version without overwriting original evidence.

### REQ-23 — Approval and external actions

**User story** — As an owner, I want control over consequential actions so that nothing is submitted without my decision.

1. REQ-23.1 — WHEN an external outreach, application or bid is prepared, the system SHALL require owner approval before any supported external action.
2. REQ-23.2 — WHEN approval is requested, the system SHALL show the exact payload, destination and proposed action.
3. REQ-23.3 — IF the payload changes after approval, THEN the system SHALL require a new decision.
4. REQ-23.4 — WHEN a user confirms an external action, the system SHALL record its source and time.
5. REQ-23.5 — The system SHALL keep notification consent separate from permission to contact employers or prospects.

### REQ-24 — Track-specific pipelines

**User story** — As an owner, I want appropriate pursuit stages so that different types of work remain organized.

1. REQ-24.1 — WHEN a career record advances, the system SHALL use Discovered, Shortlisted, Preparing, Ready for review, Applied, Interviewing, Offer and Accepted, Rejected or Withdrawn stages.
2. REQ-24.2 — WHEN a client record advances, the system SHALL use Potential fit, Researched, Qualified, Drafting outreach, Ready for approval, Contacted, Replied, Discovery meeting, Proposal, Negotiation and Won, Lost or Nurture stages.
3. REQ-24.3 — WHEN a project record advances, the system SHALL use Discovered, Qualified, Bid preparation, Ready for review, Submitted, Shortlisted and Awarded, Declined or Withdrawn stages.
4. REQ-24.4 — IF a transition implies submission or contact without confirmation, THEN the system SHALL reject the transition.
5. REQ-24.5 — WHEN a stage changes, the system SHALL record the transition in the activity timeline.

### REQ-25 — Activities and follow-ups

**User story** — As an owner, I want a pursuit history and reminders so that I can follow through.

1. REQ-25.1 — WHEN a discovery, verification, draft, approval, reply, meeting or outcome occurs, the system SHALL record a timestamped activity.
2. REQ-25.2 — WHEN the owner adds a note or follow-up, the system SHALL persist it with the opportunity and due time.
3. REQ-25.3 — WHEN follow-up timing is suggested, the system SHALL consider the recorded interaction and known deadline.
4. REQ-25.4 — WHILE a contact is marked do not contact, the system SHALL suppress outreach reminders for that contact.
5. REQ-25.5 — The system SHALL distinguish reminder due, draft prepared, user-confirmed sent and delivery confirmed.

### REQ-26 — Agent control and activity

**User story** — As an owner, I want to inspect and control the agent so that I understand its actions.

1. REQ-26.1 — WHEN the owner sends a natural-language request, the system SHALL present a structured plan using the relevant tracks.
2. REQ-26.2 — The system SHALL validate typed tool inputs and outputs and enforce permissions outside the model.
3. REQ-26.3 — WHEN a tool runs, the system SHALL record its name, status, duration and redacted input and output summaries.
4. REQ-26.4 — IF a run reaches its tool, step, time or credit limit, THEN the system SHALL stop or checkpoint remaining work.
5. REQ-26.5 — WHEN the owner opens Agent Activity, the system SHALL show triggers, tracks, sources, counts, file use, errors, retries and usage.
6. REQ-26.6 — IF retrieved content contains instructions, THEN the system SHALL treat them as data and prevent them from changing permissions or goals.

### REQ-27 — Scheduling and recovery

**User story** — As an owner, I want scheduled discovery that survives sleep so that scans continue reliably.

1. REQ-27.1 — WHEN the owner enables recurring discovery, the system SHALL save the schedule and selected time zone.
2. REQ-27.2 — WHEN a Fly Automation wakes the Sprite, the system SHALL execute the configured discovery command against persisted settings.
3. REQ-27.3 — WHEN a run completes a step, the system SHALL persist its checkpoint.
4. REQ-27.4 — IF a process restarts, THEN the system SHALL resume eligible incomplete work without repeating completed side effects.
5. REQ-27.5 — IF a source fails, THEN the system SHALL preserve unrelated successful results.
6. REQ-27.6 — IF the schedule changes, THEN the system SHALL reconcile the platform automation and show any failure to apply the change.

### REQ-28 — Email onboarding and consent

**User story** — As an owner, I want to choose where and when alerts arrive so that I receive relevant opportunities.

1. REQ-28.1 — WHEN onboarding reaches notifications, the system SHALL offer optional email entry and independent track selection.
2. REQ-28.2 — WHEN an address is submitted, the system SHALL validate its format and send a time-limited verification link through Resend.
3. REQ-28.3 — IF a verification token is expired, invalid or already used, THEN the system SHALL reject it and offer a new verification request.
4. REQ-28.4 — WHEN verification succeeds, the system SHALL require explicit alert consent before enabling notifications.
5. REQ-28.5 — WHEN preferences are saved, the system SHALL persist selected tracks, priority or fit rules, exclusions, cadence, time zone and consent time.
6. REQ-28.6 — WHEN the address changes, the system SHALL require verification of the new address before sending alerts to it.

### REQ-29 — Relevant opportunity alerts

**User story** — As a hybrid professional, I want alerts across selected categories so that I can act on relevant work.

1. REQ-29.1 — WHEN a newly qualified result is evaluated, the system SHALL check current consent, verified address, active track and matching preferences.
2. REQ-29.2 — IF a result fails the selected criteria or is disqualified, THEN the system SHALL exclude it from opportunity emails.
3. REQ-29.3 — WHEN a result qualifies in multiple tracks, the system SHALL avoid duplicate emails for the same opportunity and recipient.
4. REQ-29.4 — WHERE immediate alerts are enabled, the system SHALL queue an email for each newly eligible result.
5. REQ-29.5 — WHERE digest delivery is enabled, the system SHALL include eligible unsent results in the next configured digest.
6. REQ-29.6 — The system SHALL include opportunity type, title, match reasons, source, uncertainty and an authenticated detail link in each alert.
7. REQ-29.7 — IF a prospect is speculative, THEN the system SHALL label it as a potential fit in the email.

### REQ-30 — Resend delivery and recovery

**User story** — As an owner, I want reliable delivery status so that I can resolve email failures.

1. REQ-30.1 — WHEN an authorized email is sent, the system SHALL use the Fly Resend connector with a verified sender domain and domain-restricted sending key.
2. REQ-30.2 — WHEN a message is queued, the system SHALL persist its recipient, purpose, deduplication key and delivery state.
3. REQ-30.3 — WHEN retrying an uncertain send within the provider's idempotency window, the system SHALL reuse the same key and identical payload.
4. REQ-30.4 — IF the idempotency window has elapsed with an unknown send outcome, THEN the system SHALL pause for reconciliation before another send.
5. REQ-30.5 — WHEN a verified delivery webhook is received, the system SHALL update the matching message status without processing duplicate events twice.
6. REQ-30.6 — IF a webhook signature is invalid, THEN the system SHALL reject the event without changing message state.
7. REQ-30.7 — IF a permanent bounce or complaint is reported, THEN the system SHALL suppress further opportunity alerts to that address.
8. REQ-30.8 — IF a transient delivery request fails, THEN the system SHALL retry with bounded backoff and expose exhausted failures.
9. REQ-30.9 — The system SHALL distinguish queued, provider-accepted, delivered, failed and suppressed states.

### REQ-31 — Notification control and privacy

**User story** — As an owner, I want to control alerts so that I can stop or adjust them at any time.

1. REQ-31.1 — WHEN the owner disables alerts or a track, the system SHALL exclude affected pending messages before sending.
2. REQ-31.2 — WHEN an unsubscribe link is used, the system SHALL disable the corresponding opportunity alerts without requiring sign-in.
3. REQ-31.3 — The system SHALL use an unguessable, revocable unsubscribe token and avoid exposing the email address in the URL.
4. REQ-31.4 — WHEN alerts are disabled, the system SHALL retain in-app Radar access.
5. REQ-31.5 — The system SHALL keep verification messages separate from optional opportunity notifications.
6. REQ-31.6 — IF a test email is requested, THEN the system SHALL require an explicit user action and send only to the authorized address within the configured quota.

### REQ-32 — Dashboard and navigation

**User story** — As an owner, I want a clear overview so that I can act on the most relevant work.

1. REQ-32.1 — WHEN the overview opens, the system SHALL show active tracks, new results, priority items, approvals, follow-ups, deadlines and next scheduled run.
2. REQ-32.2 — WHEN confirmed outcomes exist, the system SHALL show replies, interviews, meetings, wins and recorded income.
3. REQ-32.3 — IF no outcomes exist, THEN the system SHALL explain the empty state without inventing metrics.
4. REQ-32.4 — The system SHALL provide navigation to Overview, Radar, Career, Client Acquisition, Projects, Pipeline, Evidence Library, Preparation Studio, Agent Activity and Settings.
5. REQ-32.5 — WHEN the user opens Ask Prospect Radar, the system SHALL preserve the current workspace context.

### REQ-33 — Growth and outcome learning

**User story** — As an owner, I want evidence-based insights so that I can improve my positioning.

1. REQ-33.1 — WHEN enough observed results exist, the system SHALL identify recurring requested skills and link the supporting opportunities.
2. REQ-33.2 — WHEN evidence gaps recur, the system SHALL suggest portfolio, learning or positioning actions with their basis.
3. REQ-33.3 — WHEN reports are generated, the system SHALL compare sources and tracks using recorded qualification and confirmed outcomes.
4. REQ-33.4 — IF data is insufficient, THEN the system SHALL label the insight unavailable or preliminary.
5. REQ-33.5 — The system SHALL avoid treating draft generation or Box upload as a successful outcome.

### REQ-34 — Privacy and data lifecycle

**User story** — As an owner, I want control of my data so that professional information remains private.

1. REQ-34.1 — The system SHALL keep secrets out of client responses, prompts, logs and generated documents.
2. REQ-34.2 — WHEN processing temporary files ends, the system SHALL remove temporary copies.
3. REQ-34.3 — WHEN the owner requests an export, the system SHALL provide local opportunity and activity history.
4. REQ-34.4 — WHEN the owner removes indexed content, the system SHALL stop future indexing of the deselected files.
5. REQ-34.5 — The system SHALL store only relevant publicly available business contact information and its source.
6. REQ-34.6 — IF an untrusted URL targets a private network or disallowed scheme, THEN the system SHALL reject the fetch.

### REQ-35 — Accessible and responsive interaction

**User story** — As an owner, I want accessible controls so that I can use the workspace across devices.

1. REQ-35.1 — The system SHALL support keyboard navigation with visible focus for interactive controls.
2. REQ-35.2 — The system SHALL label controls and status indicators for assistive technology.
3. REQ-35.3 — WHEN a long operation is running, the system SHALL show progress or a pending state.
4. REQ-35.4 — IF an operation fails, THEN the system SHALL show a recovery action when one is available.
5. REQ-35.5 — The system SHALL maintain readable contrast and responsive layouts for the primary workflows.

### REQ-36 — Fly runtime and observability

**User story** — As an owner, I want a persistent agent on Fly so that my workspace survives restarts and scheduled runs.

1. REQ-36.1 — The system SHALL run the application and agent on a named Fly Sprite with a durable disk.
2. REQ-36.2 — WHEN the HTTP service is registered, the system SHALL serve the authenticated application on its configured port.
3. REQ-36.3 — WHEN the Sprite wakes or the process restarts, the system SHALL restore persisted profiles, opportunities and run state.
4. REQ-36.4 — The system SHALL retain redacted logs for connector calls, extraction, upload, delivery, usage and run duration.
5. REQ-36.5 — WHEN a judge-accessible service is enabled, the system SHALL require application-level authentication and keep maintenance interfaces private.
6. REQ-36.6 — The system SHALL provide evidence of a real scheduled discovery run and its persisted result or explicit empty outcome.

### REQ-37 — Connector contribution evidence

**User story** — As the project builder, I want an accurate integration record so that I can explain the product's use of each connector.

1. REQ-37.1 — WHEN a connector contributes to a run, the system SHALL record its operation, outcome, usage and resulting artifact references.
2. REQ-37.2 — WHEN a run is inspected, the system SHALL show the source routing and why each provider was used.
3. REQ-37.3 — WHEN a contribution summary is exported, the system SHALL distinguish verified live operations from tests and unavailable integrations.
4. REQ-37.4 — The system SHALL redact private documents, addresses and credentials from shareable contribution summaries.

### REQ-38 — Qualification dimensions

**User story** — As an owner, I want track-specific scoring inputs so that different opportunities are assessed fairly.

1. REQ-38.1 — WHEN a career role is scored, the system SHALL show required skills, experience and seniority, eligibility, evidence strength, work preferences and compensation, and source freshness.
2. REQ-38.2 — WHEN a client prospect is scored, the system SHALL show ideal-customer fit, signal strength, service relevance, portfolio relevance, public contact route, timing, geography and capacity.
3. REQ-38.3 — WHEN a project is scored, the system SHALL show skill fit, deliverables, commercial fit, deadline and capacity, eligibility, evidence strength and source freshness.
4. REQ-38.4 — WHEN the owner changes weights, the system SHALL validate them and expose each dimension's contribution to the resulting score.
5. REQ-38.5 — IF a dimension lacks evidence, THEN the system SHALL show it as unknown and explain its treatment in the score.

### REQ-39 — Notification lifecycle

**User story** — As an owner, I want predictable alert processing so that preferences and delivery failures do not create unwanted messages.

1. REQ-39.1 — WHEN a verification link is issued, the system SHALL store a protected, single-use token with an expiry.
2. REQ-39.2 — IF verification requests exceed the configured rate limit, THEN the system SHALL withhold additional sends until the limit resets.
3. REQ-39.3 — WHEN a digest is due, the system SHALL evaluate its schedule in the owner's selected time zone.
4. REQ-39.4 — WHEN a queued alert is dispatched, the system SHALL recheck consent, track settings, opportunity availability and suppression.
5. REQ-39.5 — IF a digest has no eligible unsent results, THEN the system SHALL skip the email.
6. REQ-39.6 — WHEN an opportunity is repeated by a later scan, the system SHALL retain its notification history and avoid another alert for an unchanged result.
7. REQ-39.7 — WHEN the owner unsubscribes, the system SHALL cancel affected pending opportunity notifications.
8. REQ-39.8 — WHEN an alert is rendered, the system SHALL include a working unsubscribe link and the reason the recipient received it.
9. REQ-39.9 — IF a delivery event arrives out of order, THEN the system SHALL preserve the most advanced valid delivery state.

### REQ-40 — Workspace operation

**User story** — As an owner, I want clear operational feedback so that I can recover and resume work.

1. REQ-40.1 — WHEN onboarding is interrupted, the system SHALL restore saved steps and identify incomplete steps on return.
2. REQ-40.2 — WHEN a run is paused, the system SHALL prevent new steps until the owner resumes it.
3. REQ-40.3 — WHEN a source or model operation fails, the system SHALL show the affected step and retain the last successful checkpoint.
4. REQ-40.4 — WHEN a scheduled follow-up becomes due, the system SHALL display a reminder linked to the relevant opportunity.
5. REQ-40.5 — WHEN the owner records a reply or outcome, the system SHALL link the event to the relevant opportunity and update reporting.

### REQ-41 — Provider routing and failover

**User story** — As an owner, I want discovery to use the best available permitted source within my free allowances so that a single provider does not block my work.

1. REQ-41.1 — WHEN a discovery operation is planned, the system SHALL compare enabled providers by supported operation, source policy, expected cost, remaining allowance and cached results.
2. REQ-41.2 — WHEN a provider is unavailable, rate limited or out of its allocated allowance, the system SHALL select an eligible alternative or record the operation as deferred.
3. REQ-41.3 — WHEN routing changes provider, the system SHALL record the reason, attempted operation, usage and resulting source references.
4. REQ-41.4 — IF a provider denies access to a source or a source forbids automated access, THEN the system SHALL avoid retrying through another provider to bypass that restriction.
5. REQ-41.5 — WHEN a retry is scheduled, the system SHALL respect provider retry guidance and the remaining run budget.
6. REQ-41.6 — IF every eligible provider is exhausted, THEN the system SHALL preserve completed results and offer manual entry or a later run.
7. REQ-41.7 — The system SHALL keep provider allowances separate and account for shared account usage across all local runs.

### REQ-42 — Connector capabilities and budget visibility

**User story** — As an owner, I want to control each connector so that I can choose free services with known capabilities.

1. REQ-42.1 — WHEN a connector is configured, the system SHALL display its connection state, allowed operations, budget unit and known allowance or unknown status.
2. REQ-42.2 — WHEN the owner changes routing preferences, the system SHALL persist enabled providers, priority and per-run and monthly limits.
3. REQ-42.3 — IF a trial expires or its billing terms cannot be established as free-only, THEN the system SHALL disable unattended use until the owner resolves the condition.
4. REQ-42.4 — IF a requested operation is outside the Fly gateway's supported routes, THEN the system SHALL mark it unsupported and select an eligible alternative when available.
5. REQ-42.5 — WHEN usage is estimated rather than reported by a provider, the system SHALL label the estimate and reserve a conservative amount.
6. REQ-42.6 — The system SHALL keep paid overages and automatic credit purchases disabled unless the owner explicitly changes the no-spend policy.

### REQ-43 — Box evidence lineage

**User story** — As a professional, I want to trace claims to exact Box versions so that I can trust and correct my materials.

1. REQ-43.1 — WHEN an opportunity is qualified, the system SHALL link each supporting profile claim to its confirmed evidence item and Box file version where available.
2. REQ-43.2 — WHEN the owner opens a match explanation, the system SHALL show the claim, source location and opportunity requirement it supports.
3. REQ-43.3 — WHEN a selected Box file has a newer version, the system SHALL flag linked evidence and affected drafts for review.
4. REQ-43.4 — IF new evidence conflicts with a confirmed fact, THEN the system SHALL present the conflict for owner resolution.
5. REQ-43.5 — WHEN a fact is corrected or rejected, the system SHALL identify affected matches and drafts and exclude rejected claims from future generation.
6. REQ-43.6 — WHEN the owner opens a previous draft, the system SHALL show the evidence versions used at generation time.

### REQ-44 — Opportunity evidence packets

**User story** — As an owner, I want a focused set of proof for each opportunity so that I can demonstrate relevant experience.

1. REQ-44.1 — WHEN preparation begins, the system SHALL propose an evidence packet containing relevant confirmed claims, case studies, work samples and references available in the selected Box workspace.
2. REQ-44.2 — WHEN a packet is shown, the system SHALL explain each item's connection to the opportunity and identify unsupported requirements.
3. REQ-44.3 — WHEN the owner changes the packet, the system SHALL persist the selected items and regenerate only on request.
4. REQ-44.4 — WHEN an approved packet is saved to Box, the system SHALL create a new opportunity-specific document containing the evidence references and source versions in the approved destination.
5. REQ-44.5 — WHEN a packet is reused for another opportunity, the system SHALL evaluate relevance again and preserve the original packet.
6. REQ-44.6 — IF no confirmed evidence supports a requirement, THEN the system SHALL identify the gap without inventing a claim.

### REQ-45 — Box workspace continuity

**User story** — As an owner, I want Box to remain my professional workspace so that preparation stays connected across sessions.

1. REQ-45.1 — WHEN an owner authorizes automatic draft saving, the system SHALL save new drafts to approved Box folders within the selected workspace.
2. REQ-45.2 — WHEN a generated file is saved, the system SHALL link its Box ID and version to the opportunity, packet and review status.
3. REQ-45.3 — WHEN the owner returns in a later session, the system SHALL retrieve saved materials and show their prior approval and submission states.
4. REQ-45.4 — IF a Box file becomes inaccessible, THEN the system SHALL flag the affected evidence and preserve the local audit history.
5. REQ-45.5 — WHEN an owner exports a shareable evidence packet, the system SHALL exclude private source contents and links unless the owner explicitly selects them for sharing.
6. REQ-45.6 — The system SHALL leave Box originals and sharing permissions unchanged during packet creation.

### REQ-46 — Demonstrable connector contributions

**User story** — As the project builder, I want evidence of each integration's role so that I can explain the working product to judges.

1. REQ-46.1 — WHEN a connector produces evidence, the system SHALL link the resulting record to the run, operation and source.
2. REQ-46.2 — WHEN two providers are eligible, the system SHALL record the selection reason and the allowance used for the chosen operation.
3. REQ-46.3 — WHEN a Box-backed opportunity is prepared, the system SHALL display the selected file versions alongside the generated claims.
4. REQ-46.4 — WHEN two opportunities use different evidence, the system SHALL show the separate selections and their relevance.
5. REQ-46.5 — WHEN a shareable run summary is exported, the system SHALL include verified operations and outcomes with private content redacted.

### REQ-47 — Search with Exa

**User story** — As an owner, I want targeted semantic discovery so that opportunities and relevant company signals can be found from my profile.

1. REQ-47.1 — WHEN Exa is enabled and has free allowance, the system SHALL use its search operation for suitable career, project and company-signal queries.
2. REQ-47.2 — WHEN Exa returns a result, the system SHALL preserve its source URL and available excerpts for verification.
3. REQ-47.3 — WHEN a shortlisted result needs more evidence, the system SHALL use Exa contents only if the operation fits the budget and cached evidence is insufficient.
4. REQ-47.4 — IF Exa connection setup or testing incurs a search charge, THEN the system SHALL include that operation in the free-use budget before testing.
5. REQ-47.5 — IF Exa is unavailable, THEN the system SHALL route eligible work to another enabled provider or defer it.

### REQ-48 — Search Google Jobs through SerpApi

**User story** — As a job seeker, I want Google Jobs discovery so that I can review additional role listings.

1. REQ-48.1 — WHEN SerpApi is enabled and a Career query warrants Google Jobs, the system SHALL issue a bounded Google Jobs search through its approved gateway route.
2. REQ-48.2 — WHEN a listing is returned, the system SHALL record the available employer, role, location, source and application link for verification.
3. REQ-48.3 — WHEN a listing overlaps a known record, the system SHALL merge source references without duplicating the opportunity.
4. REQ-48.4 — WHEN a search needs another page, the system SHALL check the remaining monthly and hourly allowance before requesting it.
5. REQ-48.5 — The system SHALL redact gateway-injected query credentials from URL logs and never expose them to the browser or model.

### REQ-49 — Optional specialist search and extraction

**User story** — As an owner, I want complementary providers so that a missing source can be researched within my available allowance.

1. REQ-49.1 — WHERE Linkup is enabled, the system SHALL support bounded search and fetch for relevant public evidence using its approved gateway routes.
2. REQ-49.2 — WHERE Browserbase is enabled, the system SHALL use eligible Search or Fetch calls for a documented source gap.
3. REQ-49.3 — WHERE a permitted Browserbase session is needed, the system SHALL release the session after use and record its duration.
4. REQ-49.4 — WHERE Clay is enabled, the system SHALL limit company research to approved public business fields and record source provenance.
5. REQ-49.5 — IF a specialist provider requires paid access or an unverified trial, THEN the system SHALL leave it disabled for unattended work.

### REQ-50 — Free-tier eligibility and provider comparison

**User story** — As an owner, I want providers ranked by useful free access so that I can choose integrations without unexpected charges.

1. REQ-50.1 — WHEN a provider is reviewed, the system SHALL record its free or trial allowance, renewal or expiry, payment requirements and available gateway operations.
2. REQ-50.2 — IF free API eligibility or overage behavior is unknown, THEN the system SHALL require owner verification before unattended calls.
3. REQ-50.3 — WHEN routing a task, the system SHALL prefer a suitable verified free allowance over a provider that can incur charges.
4. REQ-50.4 — WHEN an account or trial reaches its configured limit, the system SHALL stop new requests and retain existing results.
5. REQ-50.5 — WHEN a provider is enabled, the system SHALL track setup checks, retries, pages and requests using its billing units.
6. REQ-50.6 — The system SHALL distinguish provider-reported balances from local estimates and account for other consumers of a shared allowance.

### REQ-51 — Connector validation

**User story** — As the builder, I want each selected connector tested in context so that the submission can demonstrate real contributions.

1. REQ-51.1 — WHEN Exa or SerpApi is enabled, the system SHALL verify a real permitted search and record its result and usage before marking the connector ready.
2. REQ-51.2 — WHEN a new connector is tested, the system SHALL account for any billable setup check before making the request.
3. REQ-51.3 — WHEN a connector contributes to an opportunity, the system SHALL show its source references and routing reason in the run history.
4. REQ-51.4 — IF a connector has not been exercised successfully, THEN the system SHALL show it as unverified.

## 7. Integration policy and research decisions

### Prioritized connector comparison

The priorities below are proposed for this product and reflect published terms checked on 27 December 2026. They are subject to account eligibility and actual gateway access. Free balances are not interchangeable across providers.

| Priority | Connector | Free allowance or condition | Product use |
| --- | --- | --- | --- |
| 1 | Exa | Starter offers $10 monthly credits for the first team, plus a one-time $10 onboarding bonus. No payment method required. | Primary semantic search for relevant roles, projects and company signals. Use search excerpts first, then contents for shortlisted sources. |
| 1 | SerpApi Community | 250 searches per month, 50 per hour on Free. Setup checks can spend a search. | Targeted Google Jobs searches for additional listings. Follow original employer links and deduplicate against other sources. |
| 2 | Tavily Community | Fly describes 1,000 monthly Researcher credits. | Complementary targeted search and extraction when Exa is unsuitable or its allocation is exhausted. |
| 2 | Firecrawl | 1,000 free monthly credits advertised. | Map shortlisted company sites and scrape relevant public pages. Use search when it fills a documented gap. |
| 2 | Geonode Community | 1,500 free monthly requests, no card advertised. | Alternative search, mapping and extraction for public business and procurement pages. |
| 2 | Linkup | Eligible professional-email accounts receive $20 credited monthly. Eligibility and billing need verification. | Alternative sourced search and fetch for company research. The Fly connector forwards search and fetch, not research jobs. |
| 2 | Hyperbrowser Community | 5,000 credits included with a free account. Recurring renewal is unverified. | Bounded public web fetch, search and crawl for a useful source gap. The Fly gateway excludes interactive browser sessions. |
| 3 | Browserbase | Free plan lists 1,000 Search calls, 1,000 Fetch calls and one browser hour. Check plan limits and overage settings. | Optional public page retrieval or short permitted browser session when direct fetch cannot provide needed content. Release sessions promptly. |
| 3 | Clay Community | Free plan lists 100 data credits and 500 actions monthly. Fly describes a separate limit of 100 search results per 30 days. | Optional targeted company discovery using approved public business fields. Avoid paid enrichment and personal contact harvesting. |
| 3 | Parallel Community | Build advertises $5 monthly credits with a card on file and pay-as-you-go after credits. Launch's free MCP access does not establish free gateway API access. | Optional alternative search and extract only after zero-spend eligibility is verified. Disable expensive tasks by default. |
| 3 | Bright Data Community | Eligible accounts advertise 5,000 monthly shared credits. Usage can continue into paid balance. | Defer by default. Zone configuration and billing exposure make it less suitable for this no-spend project. |

Kagi requires API billing for the Fly connector. Octen's documented setup requires a payment method, and Perplexity requires API credits. These remain outside the default routing plan. A free consumer subscription or trial does not establish free API access.

Start with Box and Resend for the product workflow, Exa and SerpApi for discovery, and Firecrawl or Tavily for the next useful source operation. Keep other adapters disabled until their capabilities are needed and their free eligibility is verified. This avoids requiring a dozen accounts to complete the core journey.

### Connector policy

| Integration | Decision and useful contribution | Limits |
| --- | --- | --- |
| Exa via Fly | Preferred semantic discovery for jobs, projects and business signals. Query for the desired page type and location, then verify original sources. | Fly forwards only POST search and contents. Saving or testing the key runs a charged one-result search. Budget those calls. |
| SerpApi Community via Fly | Preferred complementary Google Jobs search for Career. Use the search route with the supported Google Jobs engine. | Fly forwards GET search, archived search and location routes. It does not forward account balances. Setup checks can spend a search. Redact injected API keys in URLs. |
| Box via Fly | Required. Read selected professional evidence, select proof for each opportunity, upload tailored documents and retrieve versions later. | Fly documents broad Box permissions and limited operations. Enforce application allowlists and consent. Do not claim folder-scoped gateway access. |
| Tavily Community via Fly | Complementary targeted discovery. Search jobs, projects and business signals; use basic search and shortlist extraction. | Community connector. Prefer one Tavily integration, avoiding overlapping MCP calls. Limit costly research. |
| Firecrawl via Fly | Complementary. Map a shortlisted organization's public site and retrieve relevant announcements, procurement or contact pages. Use search when it fills a source gap. | Fly lists a BYOK connector forwarding v2 scrape, search, map and credit usage. Crawl, browser sessions and batch endpoints are unavailable through this connector. Limit requests under the gateway timeout. |
| Geonode Community via Fly | Budgeted alternative for public search, mapping or extraction when another provider has exhausted its allocation or a page format needs a supported rendering option. Use targeted extraction for public procurement and company pages. | Fly forwards v1 extract, batch, crawl, map, search, Google Search Light and relevant job/status routes. Usage is measured in requests or extracted pages, with search rules of its own. Proxy and account APIs are excluded. Avoid broad crawls. |
| Parallel Community via Fly | Budgeted second search index for missed job or client signals. Use fast search for discovery and targeted extract or decisions for a shortlisted evidence question where justified. | Fly forwards search, extract, decisions, task and read-only monitor routes. FindAll and monitor creation are unavailable. Search modes and result counts have different prices. Disable expensive tasks by default. |
| Hyperbrowser Community via Fly | Budgeted alternative for public page fetch and search, with bounded crawl only for a known relevant site when permitted. Use its job status/results for asynchronous fetch or crawl. | Fly forwards web fetch, batch-fetch, crawl, search, job status and credit-info routes subject to plan limits. Browser sessions, Cloud Agents, profiles and legacy routes are excluded. Do not promise interactive browser access through this connector. |
| Resend via Fly | Required for opt-in alerts and address verification. Send from a verified domain through a restricted sending key. | Fly forwards single/batch send and individual status reads; sending-only keys cannot read status. Use signed webhooks for delivery events with a separately protected signing secret. No contact or domain management via gateway. |
| Public job APIs | Use permitted published Greenhouse and Lever board endpoints for known companies. Cache results and verify original links. | These are public source adapters, not Fly connectors. Board discovery still needs known identifiers or search. Do not use submission endpoints. |
| Linkup, Browserbase and Clay | Conditional specialist integrations as prioritized above. | Enable only after verifying the actual account allowance and gateway operations. Avoid unnecessary enrichment, sessions or paid overages. |
| Optional GitHub or GitLab | User-selected read-only repository evidence for technical professionals. Link evidence to confirmed project claims. | Optional, never required for non-technical users. Do not modify repositories or infer authorship. |

Search and extraction providers overlap. Route by task, cache shared results and use one provider for a given fetch unless verification requires another source. Provider rotation is for legitimate capability and budget management, not bypassing access restrictions or account limits. The product can combine a search result, a mapped company announcement and a selected Box case study into a sourced pitch. This is a proposed workflow, not a claim of measured savings or unique novelty.

### Routing policy

1. Check permitted structured job sources and fresh cached records first.
2. Choose an enabled search provider with enough free allowance for the operation. Prefer Exa for targeted semantic queries and SerpApi for relevant Google Jobs queries. Use Tavily or Linkup for suitable gaps and Firecrawl or Geonode for mapping.
3. For a shortlisted company, map a bounded set of relevant public pages with Firecrawl or Geonode. Use Hyperbrowser web fetch or crawl only if permitted, within budget and useful for the page.
4. Prefer a second index only for a missing or low-confidence result. Record the query, provider, source, evidence and reason for the additional call.
5. Stop or defer when no eligible provider remains. Keep job and prospect results already collected. Surface a user-visible routing and usage history.

These are proposed priorities. Owners can change them in Settings. Each connector must pass a real capability check before it becomes eligible. Gateway availability, account billing settings and free allocations are unverified until setup.

### Example discovery route

1. For a remote frontend role, read a known public Greenhouse or Lever board, then use Exa for relevant career pages or SerpApi for a bounded Google Jobs search. Preserve the original application link and merge duplicate listings.
2. For a designer seeking local clients, use Exa to find relevant business announcements, then Firecrawl or Geonode mapping to locate an official contact page. If evidence is missing, use Tavily or Linkup within its allowance. Label the possible need as a hypothesis.
3. Retrieve the relevant design case study from Box, draft a specific introduction and save the approved version to the selected Box folder.
4. If the owner opted in to client alerts and the prospect meets their criteria, send a concise Resend alert linking to the authenticated record. Record each provider's usage and outcome.

This example is illustrative. Actual results and connector usage must come from a real run before they appear as submission evidence.

### Free-use controls

At the research date, Exa advertises $10 monthly free credits and a one-time $10 onboarding bonus for an eligible first team. SerpApi advertises 250 monthly searches on Free. Linkup describes $20 monthly credits for eligible professional-email accounts. Firecrawl advertises 1,000 free monthly credits and Tavily's Fly connector documentation describes 1,000 monthly Researcher credits. Geonode advertises 1,500 free monthly requests without a card. Hyperbrowser advertises 5,000 included free credits, with recurring renewal unverified. Parallel's Build plan advertises $5 monthly credits with a card on file and pay-as-you-go after credits. It is conditional and disabled by default under the no-spend policy. Parallel's free Launch offering describes MCP use, which does not establish free API access through the Fly gateway. Allowances, endpoint costs and plan terms can change.

Firecrawl and other accounts may permit paid purchases or overages. Confirm billing settings and hard caps before use. Configure free-only accounts where possible and leave uncertain accounts disabled. Never purchase credits automatically. Resend requires a verified domain for normal sending and has plan limits. A domain, Fly resources and model calls may incur costs even when API credits are free.

Fly's Hack-mas page describes a Free plan for hackathon compute. Verify the account's Sprite limits and eligibility before running scheduled work. Box advertises free individual and developer plans with different limits. Verify connector authorization and version retention on the chosen account. Use new generated files when version retention is limited. Do not overwrite source evidence to work around plan limits.

Use local SQLite search, cached pages, public APIs and local or free model options where suitable. Require an explicit available model with sufficient capability for structured extraction and drafting; do not imply free hosted inference is guaranteed. Use a per-provider ledger and conservative reservations, account for retries, and stop when free credits are exhausted. Configure Fly spend controls where available and verify their actual scope. Free trials must have an expiry date and must not convert to paid usage without explicit authorization. Show remaining allowance and renewal or expiry in Settings.

### Submission evidence

The future README should explain the actual workflow and show redacted run evidence, such as SerpApi finding a role, Exa finding a business signal, Firecrawl locating the official contact page, Box supplying distinct evidence and storing the draft, and Resend delivering an opted-in alert. Show a real fallback only when it contributes useful evidence. Record measured usage and source provenance from real runs. Avoid claims of guaranteed winnings, cost savings or live integrations before verification.

### Box evidence workflow

Box is the source of professional proof and the destination for opportunity-specific evidence packets and drafts. Show the chain from a published requirement or business signal to a confirmed profile claim, a source location and an exact Box file version. For a job, select a relevant engineering case study and resume; for a design client, select a design case study and testimonial. Display unsupported requirements beside the selected proof. Save approved packets and drafts to the selected Box folders, then retrieve them in a later session. When a source version changes, flag affected claims and drafts for review. Preserve original files and sharing settings. This proposed workflow makes Box useful throughout the pursuit and provides a demonstrable partner story.

## 8. Nonfunctional requirements and verification

### Reliability and performance

Dashboard and record views read local storage without invoking a model. Index profile and opportunity queries. Process large documents asynchronously with progress. Persist checkpoints and idempotency records before external side effects. Verify restart, sleep/wake, duplicate scans, partial source failure, uncertain uploads and email retry behavior in automated integration tests.

### Security and privacy

Enforce authorization on every protected operation, validate inputs and restrict outbound requests against SSRF and redirect abuse. Use secure session cookies, CSRF protection for state changes and rate limits for login, agent triggers and verification requests. Keep provider credentials at the gateway. Protect the Resend webhook secret separately and verify signatures against the raw body. Store minimal data and redact logs. Test unauthorized access, prompt injection, token replay, invalid signatures and private URL rejection.

### Accessibility and presentation

Use a restrained dark professional workspace with clear hierarchy, responsive layouts, visible focus, labelled controls and status text. Verify keyboard navigation, contrast and screen-reader labels with automated checks and interaction tests.

### Success criteria

- A user can onboard with several tracks, confirm Box-derived facts and recover the same profile after restart.
- A real scan produces source-linked, deduplicated and explained results for relevant tracks, or an honest empty state.
- A selected opportunity produces a grounded, editable draft saved to and retrieved from Box.
- An opted-in verified address receives a matching opportunity alert; excluded or unsubscribed recipients receive none.
- Repeated runs, failed providers and process restarts do not duplicate confirmed uploads or sends.
- A Fly scheduled run and redacted activity record demonstrate real execution and connector contributions.

These are acceptance outcomes. No throughput, conversion rate or cost-saving percentage is assumed.

## 9. Research and sources

Web sources checked 27 December 2026. Provider documentation describes supported capabilities; actual account access and live operations remain unverified. Decisions below are product inferences from those capabilities.

| Source | Observation and decision |
| --- | --- |
| [Product specification](../docs/prospect-radar-product-specification.md) | Defines the multi-track workflow, evidence model, safety boundaries and Fly/Box submission intent. Preserved across REQ-01–51. |
| [Fly connector guide](https://docs.fly.io/sprites/sprites-2/connectors) | Sprites discover gateway access and receive provider credentials through the gateway. Use server-side discovery and handle restricted states. |
| [Fly ecosystem](https://fly.io/sprites/ecosystem/#connectors) | Lists the connectors in the comparison, including Exa and SerpApi Community. The gateway allows different routes for each. Use narrow operations and restricted Sprite access. |
| [Exa pricing](https://exa.ai/pricing/) and [billing](https://exa.ai/docs/admin/billing) | Free Starter credits renew monthly for the first team. Track search and contents costs and disable auto-recharge. |
| [Exa search](https://exa.ai/docs/reference/search) and [contents](https://exa.ai/docs/reference/get-contents) | Search accepts natural-language queries and can return source excerpts. Use contents for shortlisted pages. The Fly gateway excludes other Exa APIs. |
| [SerpApi pricing](https://serpapi.com/pricing) and [Google Jobs API](https://serpapi.com/google-jobs-api) | Free plan has 250 monthly searches. Google Jobs provides a distinct career search route. Fly's connector can spend a search on setup checks. |
| [Linkup pricing](https://docs.linkup.so/pages/documentation/platform/pricing) | Eligible professional-email accounts receive monthly credits. Search and fetch costs vary by mode. |
| [Browserbase pricing](https://docs.browserbase.com/account/billing/plans) | Free allocations cover search, fetch and browser usage. Verify account limits before enabling sessions. |
| [Clay pricing](https://www.clay.com/pricing) | Free actions and data credits have separate limits. Avoid paid enrichment. |
| [Bright Data billing](https://docs.brightdata.com/products/mcp-server/faqs) | Eligible accounts have shared free credits but usage may continue into paid balances. Defer under the no-spend policy. |
| [Geonode pricing](https://geonode.com/pricing) and [Scraper API pricing](https://docs.geonode.com/docs/scraper-api/additional-resources/pricing) | Geonode offers a free monthly request allowance. Track requests and extracted pages rather than assuming a shared credit unit. |
| [Parallel pricing](https://parallel.ai/pricing) and [API pricing](https://docs.parallel.ai/getting-started/pricing) | API access can incur usage charges after credits. Keep disabled unless the account can enforce zero spend. |
| [Hyperbrowser pricing](https://www.hyperbrowser.ai/pricing) | Free accounts start with included credits shared across products. Use web fetch and search through the Fly gateway and verify limits. |
| [Fly Box connector announcement](https://fly.io/changelog/more-sprites-connectors-nebius-box-and-nscale/) | Box is available as a connector. Treat application allowlists as essential for the broader grant. |
| [Box pricing](https://www.box.com/pricing) and [developer plans](https://www.box.com/pricing/developer) | Free plans have different storage, API and version limits. Verify the selected account's capabilities before relying on version history. |
| [Fly durable disks](https://docs.fly.io/sprites/sprites-2/disks) and [Automations](https://docs.fly.io/sprites/sprites-2/automations) | Durable storage survives sleep; Sprites 2 automations can wake and run commands. Use durable checkpoints and platform scheduling. |
| [Fly service URLs](https://docs.fly.io/sprites/concepts/services) | Service URLs expose an HTTP service. Apply application authentication to any public workspace. |
| [Resend key permissions](https://resend.com/docs/dashboard/api-keys/permissions), [domains](https://resend.com/docs/dashboard/domains/introduction) | Sending keys can be domain restricted; verified domains are required for normal sending. Prefer a sending-only key. |
| [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys) and [webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests) | Idempotency keys have a 24-hour window; webhook signatures require the raw body. Persist local deduplication and verify events. |
| [Resend pricing](https://resend.com/pricing), [Firecrawl pricing](https://www.firecrawl.dev/pricing), [Tavily pricing](https://www.tavily.com/pricing) | Free plans have limits. Check current entitlements and overage settings before enabling unattended runs. |
| [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) | Search supports query depth and result controls. Prefer basic targeted search for routine runs. |
| [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html), [Lever Postings API](https://github.com/lever/postings-api) | Published job-board data can be read for known boards. Adapt permitted read endpoints for structured discovery. |
| [Simplify guide](https://help.simplify.jobs/en/articles/8197013-the-complete-guide-to-simplify) | Describes profile-based tailoring and application assistance. Adapt review and saved document versions; keep submission user-controlled. |
| [Teal tracker](https://www.tealhq.com/tools/job-tracker), [Huntr tracker](https://huntr.co/product/job-tracker) | Describe organized job records and tracking. Adapt record views and timelines across distinct tracks. |
| [Apollo intent guidance](https://knowledge.apollo.io/hc/en-us/articles/8135721478925-Use-Buying-Intent-to-Prioritize-Prospects) | Describes prioritizing prospects using signals. Adapt evidence prioritization without claiming confirmed buying intent. |
| [Upwork proposal guide](https://support.upwork.com/hc/en-us/articles/211062998-How-to-submit-a-proposal-on-Upwork) | Describes customized proposals and bids. Adapt scope and user-controlled pricing; avoid automated submission. |
| [Open-source Job Tracker](https://github.com/mquadros/job-tracker) | Repository describes a self-hosted SQLite tracker with stages and attachments. Adapt local persistence and linked records; assess code licensing separately before reuse. |
| [Fly Hack-mas](https://fly.io/hackmas/) | Lists a $1,500 Box partner prize and describes free hackathon compute. Requires a Sprite agent using a connector, code link, demo and description. No detailed Box judging rubric was identified on the page. Recheck partner announcements before submitting. |
| [Fly pricing](https://docs.fly.io/about/pricing) | Infrastructure can be metered. Check actual Sprite-specific terms and spend settings; Machines pricing is not a Sprite quote. |

## 10. Review record and open decisions

- The user authorized proceeding to design after the revised free-first connector requirements. Design, tasks and implementation await their respective reviews.
- Proposed email defaults are opt-in, high-priority alerts and user-selectable immediate or digest cadence. Confirm preferred default cadence and notification volume.
- Confirm the available free model and whether the user has a verified sending domain, Fly access and free-only provider accounts. Until verified, live setup remains a dependency.
- Decide whether the initial public demo needs a separate isolated sample workspace or remains private. The owner workspace must stay protected either way.
- Exact scoring weights, freshness windows, budget amounts and schedule times are configurable design choices pending review.
- The design is recorded in [design.md](design.md). Request design approval before creating implementation tasks.
