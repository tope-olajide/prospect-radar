export interface SearchPlan {
  trackType: string;
  queries: string[];
  sources: string[];
}

export function buildSearchPlan(tracks: Array<{ type: string; preferencesJson?: string }>): SearchPlan[] {
  const plans: SearchPlan[] = [];
  for (const track of tracks) {
    let prefs: Record<string, unknown> = {};
    if (track.preferencesJson) {
      try { prefs = JSON.parse(track.preferencesJson); } catch {}
    }
    const queries: string[] = [];
    if (Array.isArray(prefs.keywords) && prefs.keywords.length > 0) {
      queries.push(...(prefs.keywords as string[]));
    } else if (typeof prefs.query === "string") {
      queries.push(prefs.query);
    } else {
      queries.push("software engineer");
    }
    plans.push({
      trackType: track.type,
      queries,
      sources: Array.isArray(prefs.sources) ? (prefs.sources as string[]) : ["job-boards"],
    });
  }
  return plans;
}
