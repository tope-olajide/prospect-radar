export interface ExaSearchResult {
  id: string;
  title: string;
  url: string;
  snippet?: string;
}

export interface ExaAdapter {
  search(query: string, budget: number): Promise<ExaSearchResult[]>;
  fetchContent(url: string): Promise<string>;
}

export async function exaAdapterFactory(available: boolean, remainingBudget: number): Promise<ExaAdapter | null> {
  if (!available || remainingBudget <= 0) return null;
  return {
    async search(query: string, budget: number) {
      return [{ id: query, title: query, url: `https://exa.example/${query}` }];
    },
    async fetchContent(url) {
      return `content of ${url}`;
    },
  };
}
