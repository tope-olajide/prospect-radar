# Integration ownership and customer authorization

Prospect Radar is a multi-user SaaS. The core product works immediately after signup without asking a customer for vendor accounts or API keys. The operator funds and manages the shared platform services; customers authorize a personal account only when they want Prospect Radar to read their own resources.

## Ownership matrix

| Integration | Ownership | Customer setup | Operator configuration | Isolation and controls |
|---|---|---|---|---|
| Tavily | App-managed | None | Deployment secret or Sprite connector | Consent-gated discovery, workspace tracks, per-workspace daily/monthly request caps and usage ledger |
| Gemini | App-managed | Consent and usage budget where live extraction is enabled | Deployment secret or Sprite connector | Workspace consent, concurrency limits, budget checks and usage records |
| Resend | App-managed | None | Deployment secret or Sprite connector, sender domain and public app URL | Account verification and password-recovery email only; one platform sender identity |
| Neon | App-managed | None | PostgreSQL connection URLs and least-privilege runtime roles | Workspace row ownership, PostgreSQL RLS and runtime-role grants |
| Fly.io | App-managed | None | Sprites deployment and service configuration | One shared application runtime; workspace isolation is enforced in the app and database |
| Box | Customer-managed, with one operator exception | Optional OAuth consent to the customer's own Box account | Per-customer OAuth app configuration; shared connector allowlist for trusted workspaces only | Workspace-scoped encrypted tokens, explicitly approved folders, read-only scopes, tenant-scoped reads |

Customers do not need to create Tavily, Gemini, Resend, Neon or Fly.io accounts. Their Field Desk settings page explains which services are included and only presents Box as an optional external connection.

## Shared connectors and customer OAuth coexist

`PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED=true` describes whether the Sprite connector gateway is available for app-managed services. It must not force every workspace onto the operator's shared Box account.

Box provider selection is per workspace:

1. If the shared Box connector is enabled and the workspace is in `BOX_SHARED_CONNECTOR_WORKSPACE_IDS`, the workspace uses the operator's shared connector.
2. Otherwise, if per-customer Box OAuth is fully configured, the workspace uses its own Box OAuth authorization.
3. Otherwise, personal Box is unavailable and manual profile and evidence entry remain available.

The allowlist fails closed when it is missing, empty or contains no valid workspace IDs. The shared connector is never a fallback for a non-allowlisted customer workspace. A workspace in the allowlist always uses the trusted shared connector, even when personal OAuth is configured.

## Enabling per-customer Box OAuth

A Box OAuth application and server-side secrets are required before a customer can connect a personal Box account.

### 1. Create and configure the Box OAuth app

In the Box developer console, create an OAuth 2.0 app for the Prospect Radar deployment. Configure the exact production callback URL:

```text
https://prospect-radar-bkwpp.sprites.app/api/box/callback
```

The app must allow customer accounts to consent. Use read-only scopes only. Prospect Radar's supported scopes are:

- `root_readonly` — browse the user's Box tree and read approved folder metadata.
- `item_download` — download files from an approved folder for import.

If only metadata browsing is needed, `root_readonly` alone can be configured. Do not add write, delete, upload or sharing scopes.

### 2. Generate the token encryption keyring

Box tokens are stored encrypted per workspace. Create at least one 32-byte encryption key, base64-encoded, and keep the keyring only in deployment secrets:

```text
BOX_TOKEN_ENCRYPTION_KEYS={"2026-01":"<base64-encoded 32-byte key>"}
BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID=2026-01
```

Keep old keys in the map until all tokens encrypted with them have been rotated or disconnected. Never commit the keyring or paste it into logs, tickets or chat.

### 3. Configure deployment secrets

Set these names in the production secret store, then rebuild or restart the service so the running code receives them:

```text
BOX_STAGING_ENABLED=true
BOX_CLIENT_ID=<Box OAuth client ID>
BOX_CLIENT_SECRET=<Box OAuth client secret>
BOX_OAUTH_REDIRECT_URI=https://prospect-radar-bkwpp.sprites.app/api/box/callback
BOX_OAUTH_SCOPES=root_readonly,item_download
BOX_TOKEN_ENCRYPTION_KEYS=<keyring JSON>
BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID=<active key ID>
```

The redirect URI must exactly match the callback registered with Box and must be HTTPS outside local loopback development. The code rejects unsupported or non-read-only scopes. For production governance, `PRODUCTION_LIVE_PROVIDERS_APPROVED=true` is required before the production readiness check treats live providers as approved.

The Sprite connector switch can remain enabled for app-managed services:

```text
PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED=true
```

Existing trusted-workspace Box behavior does not change: set `BOX_SHARED_CONNECTOR_WORKSPACE_IDS` to the trusted workspace IDs. Customer workspaces outside that allowlist will now resolve to their own OAuth provider instead of being blocked.

### 4. Verify

1. Open `/workspace/settings` as a non-trusted customer and confirm Box shows as available for personal OAuth rather than "not available yet".
2. Open `/workspace/box`, connect a test Box account, choose one approved folder, and confirm only that folder and its descendants can be browsed and imported.
3. Confirm the connection is scoped to that workspace and is not visible in another workspace.
4. Disconnect and confirm previously imported evidence remains while future access is revoked.
5. Check the production readiness output for missing or unsafe provider configuration.

Provider selection is covered by:

```bash
npx vitest run tests/unit/box-provider-ownership.test.ts
```

## Customer-facing behavior

The Field Desk Settings page shows two distinct groups:

- **Automatically available** — Tavily, Gemini, Resend, Neon and Fly.io, with no customer key setup. Status is reported from deployment configuration, not inferred from a customer login.
- **Connect your own account** — Box only. It states whether personal OAuth is available, already connected, restricted or unavailable, and links to `/workspace/box`.

The Box page never displays provider tokens. Disconnecting revokes future access while keeping evidence already imported into the workspace. The operator's shared connector is labelled as restricted to trusted workspaces; it is not presented as a personal customer connection.

## Production status

The live status of each service is shown on `/workspace/settings`. Infrastructure checks are exposed by `/api/health`, which verifies the application, database, worker and queue. Configuration alone is not proof that a provider made a live call; when a provider requires explicit consent or is feature-flagged off, the Field Desk reports its real availability rather than claiming it is active.

Verified on the deployed Sprite:

| Service | Production state | Evidence |
|---|---|---|
| Fly.io | Functional | Production Sprite is serving the app; health `app` check is `ok`. |
| Neon | Functional | Health `database` and `queue` checks are `ok`; worker is `ok`. |
| Tavily | Enabled for app-managed discovery | Field Desk reports Enabled; discovery flags were enabled in the prior production verification. No new live Tavily call was made for this ownership audit. |
| Resend | Enabled for account email | Field Desk reports Enabled; it is the deployed auth email adapter. No new live email was sent for this ownership audit. |
| Gemini | Not functional for live extraction | Field Desk reports live processing unavailable because `GEMINI_STAGING_LIVE_ENABLED` is not enabled for an approved usable model. Manual profile entry remains available. |
| Box | Shared path active for the trusted owner workspace; personal OAuth not enabled yet | Field Desk reports the owner as a Trusted workspace. Non-trusted customers remain in the restricted state until the Box OAuth app and token keyring are configured. |

The current trusted workspace may use only the shared operator connector. This is not a customer Box authorization. The production path remains safe for public signup because no customer workspace can fall back to that connector.
