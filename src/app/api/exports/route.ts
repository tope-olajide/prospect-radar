import { GET as exportHistory } from "@/app/api/export/route";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return exportHistory(request);
}
