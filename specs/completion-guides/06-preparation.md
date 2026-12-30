# Slice 6 — Evidence-backed Preparation Studio

**Goal** — An owner selects a qualified opportunity, reviews a distinct evidence packet, edits grounded material, approves a revision and saves it to the authorized Box workspace. A draft or upload never counts as a submission.

**Dependencies** — Slices 1–4 provide confirmed facts, Box versions and qualified opportunities. Use the authorized gateway and durable worker. The model is optional and requires processing consent.

<a id="task-6-1"></a>

### 6.1 Select relevant opportunity packets

**Edit** — `src/modules/preparation`, `src/modules/evidence/lineage`, `src/db`. Rank confirmed claims and Box versions against requirements. Persist editable selections and gaps, reevaluate reuse and preserve originals.  
**Requirements** — REQ-18, REQ-43, REQ-44.  
**Run** — `npm test -- tests/integration/packets.test.ts`. The test file is a target path and may need to be created.

1. Implement packet creation under POST /api/opportunities/:id/prepare. Check opportunity ownership and validate requested document types and selected evidence IDs.
2. Match each requirement against confirmed facts and active Box evidence. Store fact ID, file ID, version and location for every selected claim.
3. Store unsupported requirements as gaps. Never include rejected, removed or unconfirmed claims as evidence.
4. Persist a packet version and the reason each item was selected. Allow the owner to change selections. Regenerate only on request.
5. When reusing a packet for another opportunity, evaluate relevance again and create a new packet without modifying the original.
6. Test two opportunities with different requirements, a missing claim and an inaccessible evidence ID.

**Pass** — The packet explains why each item supports this opportunity and shows gaps without invented claims.

<a id="task-6-2"></a>

### 6.2 Generate grounded Career materials

**Edit** — `src/modules/preparation/career`, `src/integrations/gemini`. Generate a tailored resume, cover letter and referenced answers from confirmed evidence. Validate output and request missing facts.  
**Requirements** — REQ-19.  
**Run** — `npm test -- tests/integration/career-preparation.test.ts`. The test file is a target path and may need to be created.

1. Add typed generation requests for resume, cover letter and application answers. Select only confirmed packet facts.
2. Send minimal redacted facts to the consented model adapter. Require structured output containing claim references. Validate references against the packet.
3. Reject unsupported claims and show missing information. If the model is unavailable, retain the packet and allow manual editing.
4. Save each document with type, prompt version, evidence references and a draft revision. Render warnings beside unsupported sections.
5. Test a supported role, a fabricated achievement in model output, denied consent and model failure.

**Pass** — The tailored resume and cover letter cite the actual confirmed facts used.

<a id="task-6-3"></a>

### 6.3 Generate sourced Client materials

**Edit** — `src/modules/preparation/client`. Produce a sourced company brief, one-to-one outreach, discovery questions and follow-up drafts using confirmed service terms.  
**Requirements** — REQ-20.  
**Run** — `npm test -- tests/integration/client-preparation.test.ts`. The test file is a target path and may need to be created.

1. Build a brief from stored company observations. Label an inferred need as a hypothesis.
2. Draft a personalized introduction using a relevant confirmed service and case study. Include source references for company claims.
3. Generate discovery questions and a follow-up from the recorded interaction. Use confirmed service terms and rates for proposals.
4. Keep every draft editable. Never send outreach automatically.
5. Test a direct request, an inferred signal, missing contact information and a follow-up without an interaction.

**Pass** — A client draft cites the observed signal and does not claim the business has requested work when it has not.

<a id="task-6-4"></a>

### 6.4 Generate reviewed Project proposals

**Edit** — `src/modules/preparation/project`. Draft approach, milestones, questions and estimates with explicit assumptions. Leave unknown pricing blank and require review of commitments.  
**Requirements** — REQ-21.  
**Run** — `npm test -- tests/integration/project-preparation.test.ts`. The test file is a target path and may need to be created.

1. Read published deliverables, deadlines and submission rules from the opportunity. Create scope, milestones, clarification questions and supporting evidence.
2. Calculate an estimate only from user-provided rates and explicit effort assumptions. Label currency, units and assumptions.
3. If rate or budget is unknown, leave pricing for the owner. Do not invent a rate.
4. Flag proposed commitments and legal terms for review. Keep them unapproved until the owner decides.
5. Test a known hourly rate, unknown rate, expired deadline and missing scope.

**Pass** — The proposal separates published requirements, proposed work and estimated pricing.

<a id="task-6-5"></a>

### 6.5 Persist revisions and approvals

**Edit** — `src/modules/documents`, `src/modules/approvals`, `src/db`. Version content with fact references and template version. Persist exact payload and destination approval, invalidate changed payloads and separate review from submission.  
**Requirements** — REQ-18, REQ-23.  
**Run** — `npm test -- tests/integration/approvals.test.ts`. The test file is a target path and may need to be created.

1. Implement PATCH /api/documents/:id with content and expectedRevision. Check ownership through the document's opportunity.
2. Save edits as a new immutable revision. Return 409 on a stale revision and preserve the user's unsaved text.
3. Bind approval to the exact revision, payload hash, destination and action. Invalidate approval when any of these change.
4. Record user-confirmed external actions separately with time and source. Do not treat approval, export or Box upload as submission.
5. Implement authorized DOCX or text export from the chosen revision. Test stale edits, changed destinations and cross-workspace document access.

**Pass** — An edited revision cannot inherit approval from an earlier version.

<a id="task-6-6"></a>

### 6.6 Save and recover Box deliverables

**Edit** — `src/modules/documents/box`, `src/integrations/box`. Upload approved opportunity-specific documents and explicitly authorized automatic drafts to permitted folders. Reconcile uncertain writes, record Box IDs and versions and retrieve saved versions without changing originals or sharing permissions.  
**Requirements** — REQ-22, REQ-45.  
**Run** — `npm test -- tests/integration/box-upload.test.ts`. The test file is a target path and may need to be created.

1. Implement POST /api/documents/:id/save-box with revision and destinationFolderId. Verify the folder and explicit save consent.
2. Persist an upload intent with stable filename, content hash, target folder and revision before calling the gateway. Do not overwrite source evidence.
3. Upload the selected bytes through the supported Box route. Store returned file ID and version only after validating the response.
4. On timeout, inspect the approved folder and reconcile against the intended content. Pause if identity is uncertain. Do not blindly repeat an upload.
5. Support explicitly authorized automatic draft saving and separate opportunity-specific packet documents. Preserve Box sharing permissions.
6. Retrieve the recorded version on reopen. Flag inaccessible files while retaining local audit history. Test timeout, duplicate, revoked access and readback.

**Pass** — Reopening shows the same saved revision and Box version. An uncertain upload cannot silently create duplicates.

<a id="task-6-7"></a>

### 6.7 Connect the Studio editor

**Edit** — `src/app/workspace/preparation`, `src/components/preparation`, `src/app/api/documents`. Wire opportunity selection, evidence panel, editable revisions, review, export and Box save. Redact private packet exports by default.  
**Requirements** — REQ-18, REQ-22, REQ-23, REQ-44, REQ-45, REQ-46, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/preparation.spec.ts`. The test file is a target path and may need to be created.

1. Create the guarded /workspace/preparation route. Load the selected opportunity, packet, document and revision from the server.
2. Place the evidence panel beside the editor on desktop and in a labelled tab or drawer on mobile. Show source versions and gaps.
3. Connect Save revision, Review, Approve, Export and Save to Box to their real endpoints. Disable actions while pending and show actionable errors.
4. Show the exact payload and destination before approval. Use focus-managed dialogs and brief opacity transitions with reduced-motion support.
5. Test editing, conflict recovery, reapproval, Box save and reopen. Test keyboard operation and a failed upload.

**Pass** — The owner completes the review flow without any unconnected button or unsupported success message.

### Slice gate

Run packet, preparation, revision, approval and Box upload tests plus Studio browser tests. Verify real Box access only with authorization and record its status separately.

### Verification record — 2026-12-30

- `npm run typecheck` passed.
- `npm test` passed: 73 files and 354 tests.
- `npm run build` passed.
- `npm run test:e2e` passed: 41 tests, including preparation editing, revision approval, export, reopen, keyboard operation, confirmed pipeline moves, failure handling, follow-ups and suppression.
- Focused packet, career, client, project, revision, approval and Box orchestration suites passed. Career tests cover denied consent, unsupported citations, model failure and manual fallback. Client tests cover stored inferred signals and source citations. Project tests cover supplied rates, expired deadlines, missing scope and missing submission rules.
- Box upload and timeout reconciliation were exercised with an isolated fake client. No live Box upload, Box readback or changed sharing permission was performed; those require an authorized connected workspace and remain unverified live.
- Model generation was exercised with a fake grounded connector. No live model call was performed; model unavailability leaves the packet intact and manual editing available.
