# Slice 2 — Box evidence and searchable proof

**Goal** — An owner authorizes a Box folder, selects files, indexes their contents and confirms facts with source versions. Original files and sharing permissions remain unchanged.

**Dependencies** — Slice 1 passes. Use the server gateway from 1.3 and the workspace guard from 1.5. Verify actual Box operations before enabling the integration.

<a id="task-2-1"></a>

### 2.1 Connect authorized Box operations

**Edit** — `src/integrations/gateway`, `src/integrations/box`, `src/modules/box`. Resolve approved Fly routes server-side, validate responses and enforce verified folder ancestry and explicit file selection. Record actual connection states.  
**Requirements** — REQ-04, REQ-07.  
**Run** — `npm test -- tests/integration/box-policy.test.ts`. The test file is a target path and may need to be created.

1. Replace the local-only helpers in src/integrations/box and src/modules/box with a server adapter for supported folder listing, metadata, creation, download and version operations.
2. Resolve a file's current parent and walk verified ancestry to the approved root. Detect cycles and limit traversal. Check explicit file selection before downloading.
3. Derive workspace consent from the session. Reject a file in another folder even if the Box account can access it. Recheck ancestry after a file moves.
4. Map expired access to reconnect, denied operations to restricted and transient failures to retryable errors. Never expose a signed download URL.
5. Exercise the adapter with HTTP doubles for success, moved files, forbidden ancestors and invalid metadata.

**Pass** — A request outside the approved folder cannot reach a download or write operation. The UI receives a safe status and request reference.

<a id="task-2-2"></a>

### 2.2 Build Box setup in the workspace

**Edit** — `src/app/workspace/evidence`, `src/components/box`, `src/app/api/box`. Show grant scope, browse permitted folders, save consent and create approved folders through the connector. Offer reconnect on expiry.  
**Requirements** — REQ-04, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/box-setup.spec.ts`. The test file is a target path and may need to be created.

1. Add POST /api/box/workspace with selectedFolderId, consent and createStructure. Require an owner session and CSRF. Verify the selected parent through Box.
2. Explain the connector's broader account grant and the app's folder restrictions before requesting consent.
3. Render a folder browser with breadcrumbs, loading, empty and reconnect states. Create the approved folder structure through Box only after confirmation.
4. Store rootFolderId, allowedFolderIds, selectedFileIds, consentAt and autoSaveEnabled. Reconcile a timed-out folder creation before repeating it.
5. Test selection, cancellation, denied access and a creation failure in the browser and service tests.

**Pass** — Reload shows the same approved folder. Declining consent performs no Box writes.

<a id="task-2-3"></a>

### 2.3 Index selected files durably

**Edit** — `src/modules/evidence`, `src/jobs`, `src/integrations/box`, `src/db`. Download selected versions, queue bounded extraction and store file/version/location provenance. Keep originals unchanged and continue after per-file errors.  
**Requirements** — REQ-05, REQ-43.  
**Run** — `npm test -- tests/integration/evidence-index.test.ts`. The test file is a target path and may need to be created.

1. Add POST /api/box/index with fileIds and optional expectedVersions. Reject IDs not selected for this workspace.
2. Create a persisted run and one deduplicated job per file version. Return 202 with runId. Use the durable job primitives developed in slice 3 if not already present, implementing the minimum needed here first.
3. Worker checks consent and current metadata, downloads the selected version with byte and time limits, then invokes the parser. Store evidence_files and evidence_items with Box ID, version, filename and precise page, slide, sheet or text location.
4. Commit each file result independently. Store actionable per-file failures and continue other jobs. Generate proposed facts only from extracted content and require owner confirmation.
5. On reindex, preserve confirmed facts and old versions. Flag changed or conflicting evidence for review. Do not silently rewrite user decisions.

**Pass** — Index two files with one failure. The successful file remains searchable after restart and the original Box files are untouched.

<a id="task-2-4"></a>

### 2.4 Implement bounded format parsing and OCR

**Edit** — `src/modules/evidence/parsers`, `src/modules/evidence/ocr.ts`. Verify the installed PDF parser API, support all six formats with resource limits. Run bounded OCR for image-only PDFs and clean temporary files.  
**Requirements** — REQ-05, REQ-34.  
**Run** — `npm test -- tests/integration/ocr.test.ts`. The test file is a target path and may need to be created.

1. Inspect src/modules/evidence/parsers. Replace the v1-style PDF function call with the installed pdf-parse v2 PDFParse API. Release parser resources after use.
2. Use mammoth for DOCX, ExcelJS for XLSX, bounded ZIP/XML parsing for PPTX and UTF-8 decoding for TXT/Markdown. Preserve location metadata for each extracted segment.
3. Bound input size, decompressed size, page or slide count, execution time and extracted text. Reject unsupported or malformed files with a per-file error.
4. Detect an image-only PDF from missing text. Offer OCR with explicit consent. Run pdftoppm and Tesseract using argument arrays, a per-job temporary directory and a timeout.
5. Remove temporary files on success, failure and cancellation. If executables are unavailable, show an actionable setup state.
6. Test real small fixtures for all six formats, a corrupt PDF, a compressed archive exceeding limits and an image-only PDF.

**Pass** — Real fixture text is extracted with location data. OCR never reports success when the executable fails.

<a id="task-2-5"></a>

### 2.5 Connect evidence review and search

**Edit** — `src/modules/evidence`, `src/app/api/evidence`, `src/components/evidence`. Scope search and removal to the owner. Connect fact confirmation, rejection, source links, indexing progress and recoverable errors.  
**Requirements** — REQ-02, REQ-06, REQ-35.  
**Run** — `npm run test:e2e -- tests/e2e/evidence.spec.ts`. The test file is a target path and may need to be created.

1. Implement GET /api/evidence with query, type and cursor. Use stable pagination and workspace-scoped joins. Escape search syntax or compile a safe FTS5 query.
2. Implement DELETE /api/evidence/:id/local as a confirmed local-only removal. Verify ownership through evidence_files. Remove searchable content and flag dependent drafts.
3. Render file cards with name, version, indexing state, source link and facts. Provide confirm, edit and reject actions through the profile fact endpoint.
4. Show linked opportunities where present. Link to Box for original management without exposing delete or sharing actions.
5. Test a search with matching and removed items, an inaccessible ID and an empty query.

**Pass** — An item removed from the local index no longer appears in search or future matching. Box originals remain intact.

<a id="task-2-6"></a>

### 2.6 Preserve evidence lineage

**Edit** — `src/modules/evidence/lineage`, `src/db`. Link facts to immutable file versions and record conflicts and deselections. Mark affected matches and drafts for review when present.  
**Requirements** — REQ-43, REQ-45.  
**Run** — `npm test -- tests/integration/lineage.test.ts`. The test file is a target path and may need to be created.

1. Add fact_evidence relations with supports or conflicts. Store immutable file-version references and source locations.
2. Compare a newly indexed version against confirmed claims. Create a review flag for conflicts and keep prior confirmations unchanged.
3. Query linked drafts and assessments by IDs when a fact is rejected or a file changes. Mark affected records for review without substring matching.
4. Show claim, source location, file version and supported requirement in evidence details.
5. Test version 1 followed by version 2, a conflicting claim, a rejected fact and a draft referencing the old version.

**Pass** — The old draft displays the exact historical version and the owner sees what needs review.

### Slice gate

Run storage, Box policy, parser, OCR, evidence-index and lineage tests. Run Box setup and evidence browser tests. Record whether a permitted real Box check was possible. A test double alone cannot establish live readiness.
