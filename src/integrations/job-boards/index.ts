export interface JobBoardResult {
  id: string;
  title: string;
  url: string;
  source: string;
}

export function normalizeJobBoardItem(item: any, source: string): JobBoardResult {
  return {
    id: String(item.id ?? item.url),
    title: item.title ?? "",
    url: item.url ?? item.href ?? "",
    source: item.source ?? source,
  };
}

export function parseJobsPage(text: string, source: string): JobBoardResult[] {
  const results: JobBoardResult[] = [];
  try {
    const data = typeof text === "string" ? JSON.parse(text) : text;
    if (Array.isArray(data)) {
      for (const item of data) {
        results.push(normalizeJobBoardItem(item, source));
      }
    }
  } catch {}
  return results;
}
