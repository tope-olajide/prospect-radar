import { afterEach, describe, expect, it } from "vitest";
import { isPostgresStagingSignupEnabled } from "@/db/postgres/config";

const originalSignup = process.env.POSTGRES_STAGING_SIGNUP_ENABLED;

afterEach(() => {
  if (originalSignup === undefined) delete process.env.POSTGRES_STAGING_SIGNUP_ENABLED;
  else process.env.POSTGRES_STAGING_SIGNUP_ENABLED = originalSignup;
});

describe("PostgreSQL feature switches", () => {
  it("keeps public signup off by default", () => {
    delete process.env.POSTGRES_STAGING_SIGNUP_ENABLED;
    expect(isPostgresStagingSignupEnabled()).toBe(false);
  });

  it("enables signup with its explicit switch only", () => {
    process.env.POSTGRES_STAGING_SIGNUP_ENABLED = "true";
    expect(isPostgresStagingSignupEnabled()).toBe(true);
  });
});
