const STAGE_LABELS: Record<string, string> = {
  new: "New",
  review: "In review",
  qualified: "Qualified",
  saved: "Saved",
  prepared: "Prepared",
  applied: "Applied",
  contacted: "Contacted",
  interview: "Interview",
  proposal: "Proposal",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  closed: "Closed",
  archived: "Archived",
  dismissed: "Dismissed",
};

const DOCUMENT_LABELS: Record<string, string> = {
  resume: "CV",
  cv: "CV",
  cover_letter: "Cover letter",
  "cover-letter": "Cover letter",
  proposal: "Proposal",
  portfolio: "Portfolio",
  case_study: "Case study",
  application: "Application",
  email: "Email",
};

export function stageLabel(value: string): string {
  return STAGE_LABELS[value] ?? value.replaceAll("_", " ").replace(/^\w/, (letter) => letter.toUpperCase());
}

export function documentLabel(value: string): string {
  return DOCUMENT_LABELS[value] ?? value.replaceAll("_", " ").replace(/^\w/, (letter) => letter.toUpperCase());
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "No date";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No date";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Unknown time";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date) + " UTC";
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("en-GB").format(value);
}

export function scoreLabel(value: number | null): string {
  if (value === null) return "Unscored";
  const rounded = Math.round(value);
  return rounded >= 95 ? "95+" : String(rounded);
}

export function titleCase(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
