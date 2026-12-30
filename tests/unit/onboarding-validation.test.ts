import { describe, expect, it } from "vitest";
import { emptyTrackForm, trackFormFieldErrors } from "@/components/onboarding/types";

describe("track form field validation", () => {
  it("reports a negative or nonnumeric compensation inline", () => {
    expect(trackFormFieldErrors("career", { ...emptyTrackForm(), minCompensation: "-1" })).toMatchObject({
      minCompensation: "Use a nonnegative number.",
    });
    expect(trackFormFieldErrors("career", { ...emptyTrackForm(), minCompensation: "later" })).toMatchObject({
      minCompensation: "Use a nonnegative number.",
    });
    expect(trackFormFieldErrors("career", { ...emptyTrackForm(), minCompensation: "120000" })).toEqual({});
  });

  it("reports an inverted project budget range", () => {
    expect(
      trackFormFieldErrors("project", { ...emptyTrackForm(), budgetMin: "2000", budgetMax: "1000" }),
    ).toEqual({ budgetMax: "Maximum budget must be at least the minimum." });
  });
});
