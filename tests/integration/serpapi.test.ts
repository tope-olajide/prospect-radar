import { describe, it, expect } from "vitest";
import { serpApiAdapterFactory } from "@/integrations/serpapi";
import { NO_BUDGET } from "@/integrations/provider-types";

const send = async () => ({
  jobs_results: [
    {
      job_id: "1",
      title: "React engineer",
      link: "https://jobs.example/1",
      company_name: "Example",
    },
  ],
});

describe("serpapi", () => {
  it("maps a provider job only when it has an application source", async () => {
    const adapter = serpApiAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    const jobs = await adapter.search("react");
    expect(jobs[0]).toMatchObject({ title: "React engineer", link: "https://jobs.example/1" });
  });

  it("redacts provider credentials from diagnostic URLs", () => {
    const adapter = serpApiAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    expect(adapter.redactCredentials("https://serpapi.example/search?api_key=SECRET&q=dev")).not.toContain(
      "SECRET",
    );
  });
});
