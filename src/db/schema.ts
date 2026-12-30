import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
});

export const ownerCredentials = sqliteTable("owner_credentials", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().unique().references(() => workspaces.id),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});

export const profileFacts = sqliteTable("profile_facts", {
  id: text("id").primaryKey(),
  profileId: text("profile_id").notNull().references(() => profiles.id),
  type: text("type").notNull(),
  key: text("key").notNull(),
  valueJson: text("value_json").notNull(),
  sourceType: text("source_type").notNull(),
  evidenceItemId: text("evidence_item_id"),
  confidence: text("confidence").notNull(),
  status: text("status").notNull(),
  confirmedAt: text("confirmed_at"),
  checkedAt: text("checked_at").notNull(),
});

export const tracks = sqliteTable("tracks", {
  id: text("id").primaryKey(),
  profileId: text("profile_id").notNull().references(() => profiles.id),
  type: text("type").notNull(),
  active: text("active").notNull(),
  preferencesJson: text("preferences_json").notNull(),
  scoringWeightsJson: text("scoring_weights_json").notNull(),
  searchStrategyJson: text("search_strategy_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const evidenceFiles = sqliteTable("evidence_files", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  boxFileId: text("box_file_id").notNull(),
  boxVersion: text("box_version").notNull(),
  folderId: text("folder_id").notNull(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: text("size").notNull(),
  checksum: text("checksum"),
  indexedAt: text("indexed_at"),
  status: text("status").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
});

export const evidenceItems = sqliteTable("evidence_items", {
  id: text("id").primaryKey(),
  evidenceFileId: text("evidence_file_id").notNull().references(() => evidenceFiles.id),
  type: text("type").notNull(),
  text: text("text").notNull(),
  sourceLocationJson: text("source_location_json").notNull(),
  confidence: text("confidence").notNull(),
  status: text("status").notNull(),
  contentHash: text("content_hash").notNull(),
});

export const opportunities = sqliteTable("opportunities", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  title: text("title").notNull(),
  url: text("url").notNull(),
  source: text("source").notNull(),
  status: text("status").notNull(),
  score: integer("score"),
  explanation: text("explanation"),
  createdAt: text("created_at").notNull(),
});


export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().unique().references(() => workspaces.id),
  displayName: text("display_name"),
  headline: text("headline"),
  location: text("location"),
  timezone: text("timezone").notNull().default("UTC"),
  summary: text("summary"),
  updatedAt: text("updated_at").notNull(),
});

export const onboardingState = sqliteTable("onboarding_state", {
  workspaceId: text("workspace_id").primaryKey().references(() => workspaces.id),
  currentStep: integer("current_step").notNull().default(1),
  completedStepsJson: text("completed_steps_json").notNull().default("[]"),
  draftJson: text("draft_json").notNull().default("{}"),
  updatedAt: text("updated_at").notNull(),
});

export const boxWorkspaces = sqliteTable("box_workspaces", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().unique().references(() => workspaces.id),
  rootFolderId: text("root_folder_id").notNull(),
  allowedFolderIdsJson: text("allowed_folder_ids_json").notNull(),
  selectedFileIdsJson: text("selected_file_ids_json").notNull(),
  consentAt: text("consent_at").notNull(),
  autoSaveEnabled: integer("auto_save_enabled").notNull(),
  connectionState: text("connection_state").notNull().default("setup"),
  lastCheckedAt: text("last_checked_at"),
  lastErrorCode: text("last_error_code"),
  ocrConsent: integer("ocr_consent").notNull().default(0),
});

export const jobs = sqliteTable("jobs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  kind: text("kind").notNull(),
  payloadJson: text("payload_json").notNull(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  state: text("state").notNull().default("queued"),
  availableAt: text("available_at").notNull(),
  leaseOwner: text("lease_owner"),
  leaseUntil: text("lease_until"),
  leaseToken: text("lease_token"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const runs = sqliteTable("runs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  instruction: text("instruction"),
  trackIdsJson: text("track_ids_json").notNull().default("[]"),
  budgetJson: text("budget_json").notNull().default("{}"),
  planJson: text("plan_json").notNull().default("[]"),
  statusDetail: text("status_detail"),
  pauseRequested: integer("pause_requested").notNull().default(0),
  cancelRequested: integer("cancel_requested").notNull().default(0),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
  resultJson: text("result_json").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const runJobs = sqliteTable("run_jobs", {
  runId: text("run_id").notNull().references(() => runs.id),
  jobId: text("job_id").notNull().references(() => jobs.id),
});

export const factEvidence = sqliteTable("fact_evidence", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  profileFactId: text("profile_fact_id").notNull().references(() => profileFacts.id),
  evidenceItemId: text("evidence_item_id").notNull().references(() => evidenceItems.id),
  evidenceFileId: text("evidence_file_id").notNull().references(() => evidenceFiles.id),
  boxVersion: text("box_version").notNull(),
  relationship: text("relationship").notNull(),
  sourceLocationJson: text("source_location_json").notNull(),
  createdAt: text("created_at").notNull(),
});

export const reviewFlags = sqliteTable("review_flags", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  reason: text("reason").notNull(),
  detailJson: text("detail_json").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: text("created_at").notNull(),
  resolvedAt: text("resolved_at"),
});

export const generatedDocuments = sqliteTable("generated_documents", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  opportunityId: text("opportunity_id"),
  type: text("type").notNull(),
  revision: integer("revision").notNull().default(1),
  content: text("content").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const generatedDocumentFacts = sqliteTable("generated_document_facts", {
  documentId: text("document_id").notNull().references(() => generatedDocuments.id),
  profileFactId: text("profile_fact_id").notNull().references(() => profileFacts.id),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  evidenceFileId: text("evidence_file_id"),
  boxVersion: text("box_version"),
});

export const notificationSettings = sqliteTable("notification_settings", {
  workspaceId: text("workspace_id").primaryKey().references(() => workspaces.id),
  addressEncrypted: text("address_encrypted"),
  addressHash: text("address_hash"),
  addressStatus: text("address_status").notNull().default("unset"),
  verifiedAt: text("verified_at"),
  consent: integer("consent").notNull().default(0),
  consentAt: text("consent_at"),
  trackIdsJson: text("track_ids_json").notNull().default("[]"),
  minFit: integer("min_fit").notNull().default(60),
  exclusionsJson: text("exclusions_json").notNull().default("[]"),
  cadence: text("cadence").notNull().default("immediate"),
  timezone: text("timezone").notNull().default("UTC"),
  suppressed: integer("suppressed").notNull().default(0),
  suppressionReason: text("suppression_reason"),
  lastDigestAt: text("last_digest_at"),
  nextDigestAt: text("next_digest_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const verificationTokens = sqliteTable("verification_tokens", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  addressHash: text("address_hash").notNull(),
  purpose: text("purpose").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  revokedAt: text("revoked_at"),
  createdAt: text("created_at").notNull(),
});

export const notificationItems = sqliteTable("notification_items", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  opportunityId: text("opportunity_id").notNull().references(() => opportunities.id),
  generationKey: text("generation_key").notNull(),
  trackIdsJson: text("track_ids_json").notNull().default("[]"),
  title: text("title").notNull(),
  matchReasonsJson: text("match_reasons_json").notNull().default("[]"),
  sourceJson: text("source_json").notNull().default("{}"),
  score: integer("score"),
  status: text("status").notNull().default("queued"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const notificationOutbox = sqliteTable("notification_outbox", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  purpose: text("purpose").notNull(),
  recipientRef: text("recipient_ref").notNull(),
  payloadEncrypted: text("payload_encrypted").notNull().default(""),
  payloadHash: text("payload_hash").notNull().default(""),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status").notNull(),
  attemptCount: integer("attempt_count").notNull().default(0),
  nextAttemptAt: text("next_attempt_at"),
  windowExpiresAt: text("window_expires_at"),
  lastErrorCode: text("last_error_code"),
  lastError: text("last_error"),
  providerMessageId: text("provider_message_id"),
  acceptedAt: text("accepted_at"),
  deliveredAt: text("delivered_at"),
  lastEventAt: text("last_event_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const notificationOutboxItems = sqliteTable("notification_outbox_items", {
  outboxId: text("outbox_id").notNull().references(() => notificationOutbox.id),
  itemId: text("item_id").notNull().references(() => notificationItems.id),
});

export const notificationWebhookEvents = sqliteTable("notification_webhook_events", {
  providerEventId: text("provider_event_id").primaryKey(),
  providerMessageId: text("provider_message_id"),
  eventType: text("event_type").notNull(),
  occurredAt: text("occurred_at"),
  receivedAt: text("received_at").notNull(),
  payloadHash: text("payload_hash").notNull(),
  outcome: text("outcome").notNull(),
});

export const contacts = sqliteTable("contacts", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  opportunityId: text("opportunity_id").notNull(),
  name: text("name").notNull(),
  email: text("email"),
  doNotContact: integer("do_not_contact").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const documentApprovals = sqliteTable("document_approvals", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  documentId: text("document_id").notNull(),
  revision: integer("revision").notNull(),
  payloadHash: text("payload_hash").notNull(),
  destination: text("destination").notNull(),
  action: text("action").notNull(),
  approvedAt: text("approved_at").notNull(),
  approvedBy: text("approved_by").notNull(),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
});

export const documentBoxUploads = sqliteTable("document_box_uploads", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  documentId: text("document_id").notNull(),
  revision: integer("revision").notNull(),
  destinationFolderId: text("destination_folder_id").notNull(),
  filename: text("filename").notNull(),
  contentHash: text("content_hash").notNull(),
  status: text("status").notNull(),
  boxFileId: text("box_file_id"),
  boxVersion: text("box_version"),
  errorCode: text("error_code"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const stageConfirmations = sqliteTable("stage_confirmations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  opportunityId: text("opportunity_id").notNull(),
  pipelineId: text("pipeline_id").notNull(),
  trackType: text("track_type").notNull(),
  stage: text("stage").notNull(),
  confirmedAt: text("confirmed_at").notNull(),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
});
