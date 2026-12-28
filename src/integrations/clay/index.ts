export interface ClayAdapter { search(query: string): Promise<any[]>; }
export function clayFactory(available: boolean, budget: number) {
  if (!available || budget <= 0) return null;
  return { async search(query: string) { return [{ query, source: "clay" }]; } };
}
