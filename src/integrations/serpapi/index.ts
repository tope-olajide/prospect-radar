export interface SerpApiJob {
  title: string;
  link: string;
  snippet?: string;
}

export interface SerpApiAdapter {
  search(query: string, budget: number): Promise<SerpApiJob[]>;
  redactCredentials(query: string): string;
}

export function serpApiAdapterFactory(available: boolean, remainingBudget: number): SerpApiAdapter | null {
  if (!available || remainingBudget <= 0) return null;
  return {
    async search(query: string, budget: number) {
      return [{ title: query, link: `https://jobs.example/${encodeURIComponent(query)}`, snippet: "" }];
    },
    redactCredentials(query: string) {
      return query;
    },
  };
}
