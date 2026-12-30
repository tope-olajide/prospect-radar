export interface PlanFact {
  type?: string;
  key?: string;
  value?: unknown;
  value_json?: string;
}

export interface BoardPlan {
  board: "greenhouse" | "lever";
  token: string;
}

export interface SearchPlan {
  trackId: string;
  trackType: string;
  queries: string[];
  sources: string[];
  boards: BoardPlan[];
  rationale: string[];
}

function parseValue(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(strings);
  return [];
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim().slice(0, 240)).filter(Boolean))];
}

function factStrings(facts: PlanFact[], keys: string[], types: string[] = []): string[] {
  return facts.flatMap((fact) => {
    const key = String(fact.key ?? "").toLowerCase();
    const type = String(fact.type ?? "").toLowerCase();
    if (keys.includes(key) || types.includes(type)) {
      return strings(parseValue(fact.value ?? fact.value_json));
    }
    return [];
  });
}

export function buildSearchPlan(
  tracks: Array<{
    id?: string;
    type: string;
    preferencesJson?: string;
    preferences?: Record<string, unknown>;
  }>,
  facts: PlanFact[] = [],
): SearchPlan[] {
  const plans: SearchPlan[] = [];
  for (const track of tracks) {
    let preferences = track.preferences ?? {};
    if (!track.preferences && track.preferencesJson) {
      try {
        const parsed = JSON.parse(track.preferencesJson) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          preferences = parsed as Record<string, unknown>;
        }
      } catch {
        preferences = {};
      }
    }
    const rolePreferences = unique([
      ...strings(preferences.roles),
      ...strings(preferences.titles),
      ...strings(preferences.keywords),
    ]);
    const roleFacts = unique(
      factStrings(facts, ["role", "roles", "title", "titles", "headline"], ["role", "title", "headline"]),
    );
    const skills = unique(factStrings(facts, ["skills", "skill", "expertise"], ["skill", "skills"]));
    const locations = unique([
      ...strings(preferences.locations),
      ...strings(preferences.location),
      ...factStrings(facts, ["location", "locations"], ["location"]),
    ]);
    const rationale: string[] = [];
    let roles = rolePreferences;
    if (roles.length > 0) rationale.push("Role terms come from saved track preferences.");
    else if (roleFacts.length > 0) {
      roles = roleFacts;
      rationale.push("Role terms come from confirmed profile facts.");
    } else if (skills.length > 0) {
      roles = [skills.slice(0, 3).join(" ")];
      rationale.push("Skill query comes from confirmed profile facts.");
    }
    if (locations.length > 0) rationale.push("Location terms come from saved preferences or confirmed profile facts.");
    const queries = unique(
      roles.slice(0, 5).flatMap((role) =>
        locations.length > 0
          ? locations.slice(0, 2).map((location) => `${role} ${location}`)
          : [role],
      ),
    ).slice(0, 5);
    if (queries.length === 0) rationale.push("No confirmed role, skill, or title is available to plan a search.");
    const configuredSources = strings(preferences.sources);
    const sources = unique(configuredSources).filter((source) =>
      ["exa", "serpapi", "publicboards", "job-boards"].includes(source),
    );
    const boardInput = Array.isArray(preferences.boards) ? preferences.boards : [];
    const boards = boardInput.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const board = raw as Record<string, unknown>;
      const kind = board.board ?? board.kind ?? board.provider;
      const token = board.token ?? board.id;
      if ((kind === "greenhouse" || kind === "lever") && typeof token === "string") {
        return [{ board: kind, token } as BoardPlan];
      }
      return [];
    });
    plans.push({
      trackId: track.id ?? `${track.type}`,
      trackType: track.type,
      queries,
      sources: sources.length > 0 ? sources : boards.length > 0 ? ["publicboards"] : [],
      boards,
      rationale,
    });
  }
  return plans;
}
