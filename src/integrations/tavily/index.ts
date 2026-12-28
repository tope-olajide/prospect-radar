export interface TavilyAdapter { search(query: string): Promise<any[]>; }
export function tavilyFactory(available: boolean, budget: number) {
  if (!available || budget <= 0) return null;
  return { async search(query: string) { return [{ query, source: "tavily" }]; } };
}
