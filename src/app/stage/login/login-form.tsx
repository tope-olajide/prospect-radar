"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/stage/auth/csrf", { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { csrfToken?: unknown };
    return typeof data.csrfToken === "string" ? data.csrfToken : null;
  } catch {
    return null;
  }
}

export function StageLoginForm({ signupEnabled = false }: { signupEnabled?: boolean }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const csrfToken = await fetchCsrfToken();
      if (!csrfToken) {
        setError("Unable to start sign-in. Please reload and try again.");
        return;
      }
      const response = await fetch("/api/stage/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ identifier, password, csrfToken }),
      });
      if (response.ok) {
        router.replace("/stage/workspace");
        router.refresh();
        return;
      }
      if (response.status === 429) {
        setError("Too many attempts. Wait a moment before trying again.");
      } else if (response.status === 403) {
        setError("The sign-in form expired. Please reload and try again.");
      } else {
        setError("The email or username and password were not recognised.");
      }
    } catch {
      setError("Unable to sign in. Please try again.");
    } finally {
      setPending(false);
      setPassword("");
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="stage-login-heading">
        <div className="auth-brand">
          <p className="eyebrow">Prospect Radar · Staging</p>
          <h1 id="stage-login-heading">Sign in to the staging workspace</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            This private staging journey keeps identity and workspace settings in PostgreSQL.
            {signupEnabled
              ? " Public registration is enabled for this staging environment."
              : " Public registration is disabled."}
          </p>
        </div>

        <form className="auth-form" method="post" onSubmit={handleSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="stage-identifier">
              Email or username
            </label>
            <input
              id="stage-identifier"
              className="field-input"
              name="identifier"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="stage-password">
              Password
            </label>
            <input
              id="stage-password"
              className="field-input"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          {error ? (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          ) : null}

          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <p className="auth-footnote">
          {signupEnabled ? (
            <>
              <a href="/stage/signup">Create an account</a> ·{" "}
            </>
          ) : (
            "Registration is disabled in this environment. "
          )}
          <a href="/stage/forgot-password">Forgot password?</a> ·{" "}
          <a href="/stage/resend-verification">Resend verification</a>
        </p>
      </section>
    </main>
  );
}
