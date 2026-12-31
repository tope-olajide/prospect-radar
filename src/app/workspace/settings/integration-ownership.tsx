import { Panel, PanelBody, PanelHeader, StatusBadge } from "@/components/ui";
import type { BoxWorkspaceAccessMode } from "@/modules/box/postgres";

type IntegrationOwnershipProps = {
  discoveryEnabled: boolean;
  geminiEnabled: boolean;
  geminiLiveEnabled: boolean;
  emailConfigured: boolean;
  boxAccessMode: BoxWorkspaceAccessMode;
  boxConnected: boolean;
};

function IncludedService({
  name,
  role,
  status,
  detail,
  tone,
}: {
  name: string;
  role: string;
  status: string;
  detail: string;
  tone: "cyan" | "violet" | "amber" | "neutral";
}) {
  return (
    <li className="fd-integration-item">
      <div>
        <strong>{name}</strong>
        <span className="fd-integration-role">{role}</span>
      </div>
      <div className="fd-integration-copy">
        <StatusBadge tone={tone}>{status}</StatusBadge>
        <p>{detail}</p>
      </div>
    </li>
  );
}

export function IntegrationOwnership({
  discoveryEnabled,
  geminiEnabled,
  geminiLiveEnabled,
  emailConfigured,
  boxAccessMode,
  boxConnected,
}: IntegrationOwnershipProps) {
  const geminiStatus = geminiLiveEnabled
    ? "Live with consent"
    : geminiEnabled
      ? "Live processing unavailable"
      : "Activation pending";

  const boxCopy =
    boxAccessMode === "personal_oauth"
      ? boxConnected
        ? "Connected to your own Box account. Only folders you explicitly approve can be read."
        : "Optional. Connect your own Box account to browse and import files from folders you approve."
      : boxAccessMode === "trusted_connector"
        ? "This workspace uses the operator's trusted shared Box account. It is not a personal Box connection."
        : boxAccessMode === "restricted"
          ? "Personal Box connections are not enabled on this deployment yet. The shared Box workspace is reserved for the operator and cannot be used by this workspace. Manual profile and evidence entry remains available."
          : "Box is not enabled on this deployment. Manual profile and evidence entry remains available.";

  const boxStatus =
    boxAccessMode === "personal_oauth"
      ? boxConnected
        ? "Connected"
        : "Optional"
      : boxAccessMode === "trusted_connector"
        ? "Trusted workspace"
        : boxAccessMode === "restricted"
          ? "Not available yet"
          : "Unavailable";

  const boxTone =
    boxAccessMode === "personal_oauth"
      ? boxConnected
        ? "cyan"
        : "violet"
      : boxAccessMode === "trusted_connector"
        ? "amber"
        : "neutral";

  return (
    <Panel className="fd-integration-panel">
      <PanelHeader
        title="Integrations and accounts"
        description="Prospect Radar provides the core services centrally. You only connect an external account when you want it to access your own resources."
      />
      <PanelBody className="fd-integration-body">
        <section className="fd-integration-group" aria-labelledby="included-integrations">
          <div className="fd-integration-group-heading">
            <div>
              <p className="eyebrow">Included</p>
              <h3 id="included-integrations">Automatically available</h3>
            </div>
            <StatusBadge tone="cyan">No customer keys needed</StatusBadge>
          </div>
          <p className="small muted">
            These services are operated by Prospect Radar. You do not need to create vendor
            accounts or enter API keys. Workspace consent, usage limits and spending controls
            still apply where relevant.
          </p>
          <ul className="fd-integration-list">
            <IncludedService
              name="Tavily"
              role="Opportunity discovery"
              status={discoveryEnabled ? "Enabled" : "Activation pending"}
              tone={discoveryEnabled ? "cyan" : "neutral"}
              detail="Searches public sources for the discovery tracks this workspace chooses to run."
            />
            <IncludedService
              name="Gemini"
              role="Profile extraction"
              status={geminiStatus}
              tone={geminiLiveEnabled ? "cyan" : "amber"}
              detail={
                geminiLiveEnabled
                  ? "Optional extraction from text you submit, subject to workspace consent and a usage budget."
                  : "Live extraction is not enabled on this deployment yet. Manual profile entry remains available."
              }
            />
            <IncludedService
              name="Resend"
              role="Account email"
              status={emailConfigured ? "Enabled" : "Activation pending"}
              tone={emailConfigured ? "cyan" : "neutral"}
              detail="Sends account verification and password-recovery messages for this service."
            />
            <IncludedService
              name="Neon"
              role="Managed PostgreSQL"
              status="Managed"
              tone="cyan"
              detail="Stores your private workspace data in Prospect Radar's PostgreSQL service."
            />
            <IncludedService
              name="Fly.io"
              role="Application hosting"
              status="Managed"
              tone="cyan"
              detail="Runs the application and background worker for Prospect Radar."
            />
          </ul>
        </section>

        <section className="fd-integration-group" aria-labelledby="connected-integrations">
          <div className="fd-integration-group-heading">
            <div>
              <p className="eyebrow">Optional</p>
              <h3 id="connected-integrations">Connect your own account</h3>
            </div>
          </div>
          <p className="small muted">
            You control this connection and can disconnect it at any time. Prospect Radar can
            only read resources you explicitly authorize.
          </p>
          <div className="fd-integration-connection">
            <div className="fd-integration-connection-heading">
              <div>
                <strong>Box</strong>
                <span className="fd-integration-role">Documents and evidence</span>
              </div>
              <StatusBadge tone={boxTone}>{boxStatus}</StatusBadge>
            </div>
            <p className="small muted">{boxCopy}</p>
            <a href="/workspace/box">Open Box connections</a>
          </div>
        </section>
      </PanelBody>
    </Panel>
  );
}
