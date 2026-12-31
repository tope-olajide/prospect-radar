import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isConnectorBoxProvider } from "@/integrations/box/connector-provider";
import {
  boxStagingConfigured,
  boxStagingRestrictedForWorkspace,
  boxWorkspaceAccessMode,
  getStagingBoxProvider,
} from "@/modules/box/postgres";

const OWNER_WORKSPACE = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_WORKSPACE = "22222222-2222-4222-8222-222222222222";

const KEYS = [
  "BOX_STAGING_ENABLED",
  "PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED",
  "BOX_SHARED_CONNECTOR_WORKSPACE_IDS",
  "BOX_CLIENT_ID",
  "BOX_CLIENT_SECRET",
  "BOX_OAUTH_REDIRECT_URI",
  "BOX_OAUTH_SCOPES",
  "BOX_TOKEN_ENCRYPTION_KEYS",
  "BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID",
  "BOX_STAGING_TEST_DOUBLE",
] as const;

describe("Box provider ownership", () => {
  let saved: Partial<Record<(typeof KEYS)[number], string>>;

  beforeEach(() => {
    saved = {};
    for (const key of KEYS) saved[key] = process.env[key];
    process.env.BOX_STAGING_ENABLED = "true";
    process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED = "true";
    process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS = OWNER_WORKSPACE;
    delete process.env.BOX_STAGING_TEST_DOUBLE;
    process.env.BOX_CLIENT_ID = "synthetic-box-client";
    process.env.BOX_CLIENT_SECRET = "synthetic-box-secret";
    process.env.BOX_OAUTH_REDIRECT_URI = "https://radar.example.test/api/box/callback";
    process.env.BOX_OAUTH_SCOPES = "root_readonly,item_download";
    process.env.BOX_TOKEN_ENCRYPTION_KEYS = JSON.stringify({
      "1": Buffer.alloc(32, 7).toString("base64"),
    });
    process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID = "1";
  });

  afterEach(() => {
    for (const key of KEYS) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("keeps the shared connector on trusted workspaces while customers use personal OAuth", () => {
    const ownerProvider = getStagingBoxProvider(OWNER_WORKSPACE);
    const customerProvider = getStagingBoxProvider(CUSTOMER_WORKSPACE);

    expect(ownerProvider).not.toBeNull();
    expect(isConnectorBoxProvider(ownerProvider!)).toBe(true);
    expect(boxWorkspaceAccessMode(OWNER_WORKSPACE)).toBe("trusted_connector");

    expect(customerProvider).not.toBeNull();
    expect(isConnectorBoxProvider(customerProvider!)).toBe(false);
    expect(customerProvider!.redirectUri).toBe(
      "https://radar.example.test/api/box/callback",
    );
    expect(customerProvider!.scopes).toEqual(["root_readonly", "item_download"]);
    expect(boxWorkspaceAccessMode(CUSTOMER_WORKSPACE)).toBe("personal_oauth");
    expect(boxStagingRestrictedForWorkspace(CUSTOMER_WORKSPACE)).toBe(false);
    expect(boxStagingConfigured(CUSTOMER_WORKSPACE)).toBe(true);
  });

  it("fails closed for customers when personal OAuth is not configured", () => {
    delete process.env.BOX_CLIENT_ID;
    delete process.env.BOX_CLIENT_SECRET;
    delete process.env.BOX_OAUTH_REDIRECT_URI;

    expect(boxWorkspaceAccessMode(CUSTOMER_WORKSPACE)).toBe("restricted");
    expect(boxStagingRestrictedForWorkspace(CUSTOMER_WORKSPACE)).toBe(true);
    expect(boxStagingConfigured(CUSTOMER_WORKSPACE)).toBe(false);
    expect(boxWorkspaceAccessMode(OWNER_WORKSPACE)).toBe("trusted_connector");
  });
});
