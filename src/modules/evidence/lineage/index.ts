export interface LineageLink {
  claim: string;
  evidenceItemId: string;
  boxVersion: string;
}

export function traceClaims(links: LineageLink[]): { complete: boolean; missing: string[] } {
  const missing = links.filter((l) => !l.evidenceItemId || !l.boxVersion).map((l) => l.claim);
  return { complete: missing.length === 0, missing };
}

export function flagChangedFiles(changed: string[], affectedDrafts: string[]): string[] {
  return affectedDrafts.filter((d) => changed.some((c) => d.includes(c)));
}
