import { afterEach, describe, expect, it } from "vitest";
import {
  isPostgresStagingEnabled,
  isPostgresStagingSignupEnabled,
} from "@/db/postgres/config";

const originalStaging = process.env.POSTGRES_STAGING_ENABLED;
const originalSignup = process.env.POSTGRES_STAGING_SIGNUP_ENABLED;

afterEach(() => {
  if (originalStaging === undefined) delete process.env.POSTGRES_STAGING_ENABLED;
  else process.env.POSTGRES_STAGING_ENABLED = originalStaging;
  if (originalSignup === undefined) delete process.env.POSTGRES_STAGING_SIGNUP_ENABLED;
  else process.env.POSTGRES_STAGING_SIGNUP_ENABLED = originalSignup;
});

describe("PostgreSQL staging switches", () => {
  it("keeps PostgreSQL and signup off by default", () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    delete process.env.POSTGRES_STAGING_SIGNUP_ENABLED;
    expect(isPostgresStagingEnabled()).toBe(false);
    expect(isPostgresStagingSignupEnabled()).toBe(false);
  });

  it("does not open signup from the signup flag alone", () => {
    delete process.env.POSTGRES_STAGING_ENABLED;
    process.env.POSTGRES_STAGING_SIGNUP_ENABLED = "true";
    expect(isPostgresStagingSignupEnabled()).toBe(false);
  });

  it("opens signup only when both explicit staging switches are set", () => {
    process.env.POSTGRES_STAGING_ENABLED = "true";
    process.env.POSTGRES_STAGING_SIGNUP_ENABLED = "true";
    expect(isPostgresStagingEnabled()).toBe(true);
    expect(isPostgresStagingSignupEnabled()).toBe(true);
  });
});
