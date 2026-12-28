export interface BusinessSignal {
  type: "announcement" | "procurement" | "service";
  url: string;
  inferredNeed: boolean;
}

export function classifySignal(url: string, text: string): BusinessSignal {
  const lower = (text + " " + url).toLowerCase();
  if (lower.includes("rfp") || lower.includes("procurement")) return { type: "procurement", url, inferredNeed: false };
  if (lower.includes("announcement") || lower.includes("hiring")) return { type: "announcement", url, inferredNeed: true };
  return { type: "service", url, inferredNeed: false };
}
