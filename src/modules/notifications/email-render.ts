import type { FrozenPayload, NotificationItemPayload } from "@/modules/notifications/model";

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface RenderNotificationPaths {
  confirmPath?: string;
  unsubscribePath?: string;
  radarPath?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const TRACK_LABEL: Record<string, string> = {
  career: "Career",
  client: "Client Acquisition",
  project: "Project",
};

function authenticatedRadarLink(
  origin: string,
  opportunityId?: string,
  radarPath = "/workspace/radar",
): string {
  const url = new URL(radarPath, origin);
  if (opportunityId) url.searchParams.set("opportunity", opportunityId);
  return url.toString();
}

function renderItem(
  item: NotificationItemPayload,
  origin: string,
  textLines: string[],
  htmlLines: string[],
  radarPath: string,
): void {
  const typeLabels = item.trackTypes.map((type) => TRACK_LABEL[type] ?? type).join(", ") || "Opportunity";
  textLines.push(`Opportunity: ${item.title}`);
  textLines.push(`Type: ${typeLabels}`);
  textLines.push(`Match reasons: ${item.matchReasons.join(" ")}`);
  textLines.push(`Source: ${item.source.provider} (${item.source.availability})`);
  textLines.push(`Uncertainty: ${item.source.uncertainty}`);
  textLines.push(`View in Radar: ${authenticatedRadarLink(origin, item.opportunityId, radarPath)}`);
  if (safeExternalUrl(item.source.url)) textLines.push(`Source link: ${item.source.url}`);

  htmlLines.push(`<h2>${escapeHtml(item.title)}</h2>`);
  htmlLines.push(`<p><strong>Type:</strong> ${escapeHtml(typeLabels)}</p>`);
  htmlLines.push(
    `<p><strong>Match reasons:</strong></p><ul>${item.matchReasons
      .map((reason) => `<li>${escapeHtml(reason)}</li>`)
      .join("")}</ul>`,
  );
  htmlLines.push(
    `<p><strong>Source:</strong> ${escapeHtml(item.source.provider)} (${escapeHtml(item.source.availability)})</p>`,
  );
  htmlLines.push(`<p><strong>Uncertainty:</strong> ${escapeHtml(item.source.uncertainty)}</p>`);
  htmlLines.push(
    `<p><a href="${escapeHtml(authenticatedRadarLink(origin, item.opportunityId, radarPath))}">View this opportunity in Radar</a></p>`,
  );
  const source = safeExternalUrl(item.source.url);
  if (source) htmlLines.push(`<p><a href="${escapeHtml(source)}">Open the source page</a></p>`);
}

export function renderNotificationEmail(
  payload: FrozenPayload,
  origin: string,
  paths: RenderNotificationPaths = {},
): RenderedEmail {
  const textLines: string[] = [];
  const htmlLines: string[] = [];
  if (payload.kind === "verification") {
    const link = new URL(paths.confirmPath ?? "/confirm-email", origin);
    link.searchParams.set("token", payload.token);
    textLines.push("Confirm this owner email address for Prospect Radar:");
    textLines.push(link.toString());
    textLines.push("This link expires in one hour and can be used once.");
    htmlLines.push("<h1>Confirm your Prospect Radar email address</h1>");
    htmlLines.push(`<p><a href="${escapeHtml(link.toString())}">Verify this address</a></p>`);
    htmlLines.push("<p>This link expires in one hour and can be used once.</p>");
    return {
      subject: "Verify your Prospect Radar email address",
      text: textLines.join("\n\n"),
      html: htmlLines.join(""),
    };
  }
  if (payload.kind === "test") {
    const text = "This is a test message for your verified Prospect Radar owner address.";
    return {
      subject: "Prospect Radar test email",
      text,
      html: `<p>${escapeHtml(text)}</p><p>Your alert preferences and delivery settings are ready for a controlled check.</p>`,
    };
  }
  if (payload.kind === "alert") {
    textLines.push("A qualified opportunity matches your saved alert preferences.");
    htmlLines.push("<h1>A qualified opportunity matches your saved alert preferences.</h1>");
    renderItem(payload.item, origin, textLines, htmlLines, paths.radarPath ?? "/workspace/radar");
  } else {
    textLines.push("Your opportunity digest contains newly qualified matches.");
    htmlLines.push("<h1>Your opportunity digest</h1>");
    for (const item of payload.items) {
      renderItem(item, origin, textLines, htmlLines, paths.radarPath ?? "/workspace/radar");
    }
  }
  const unsubscribe = new URL(paths.unsubscribePath ?? "/unsubscribe", origin);
  unsubscribe.searchParams.set("token", payload.unsubscribeToken);
  textLines.push(`Turn off opportunity emails: ${unsubscribe.toString()}`);
  htmlLines.push(`<p><a href="${escapeHtml(unsubscribe.toString())}">Turn off opportunity emails</a></p>`);
  htmlLines.push("<p>Your in-app Radar remains available when email alerts are off.</p>");
  const subject =
    payload.kind === "alert"
      ? `New opportunity: ${payload.item.title}`.slice(0, 180)
      : `Prospect Radar digest: ${payload.items.length} match${payload.items.length === 1 ? "" : "es"}`;
  return { subject, text: textLines.join("\n\n"), html: htmlLines.join("") };
}
