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

export const boxWorkspaces = sqliteTable("box_workspaces", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull().unique().references(() => workspaces.id),
  rootFolderId: text("root_folder_id").notNull(),
  allowedFolderIdsJson: text("allowed_folder_ids_json").notNull(),
  selectedFileIdsJson: text("selected_file_ids_json").notNull(),
  consentAt: text("consent_at").notNull(),
  autoSaveEnabled: integer("auto_save_enabled").notNull(),
});
