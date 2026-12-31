"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function AdminLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const csrfResponse = await fetch("/api/admin/auth/csrf", { cache: "no-store" });
      if (!csrfResponse.ok) {
        setError("Administration is unavailable.");
        return;
      }
      const csrfData = (await csrfResponse.json()) as { csrfToken?: unknown };
      const csrfToken = typeof csrfData.csrfToken === "string" ? csrfData.csrfToken : null;
      if (!csrfToken) {
        setError("Unable to start admin sign-in. Reload and try again.");
        return;
      }
      const response = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ email, password, mfaCode, csrfToken }),
      });
      if (response.ok) {
        router.replace("/admin");
        router.refresh();
        return;
      }
      if (response.status === 429) {
        setError("Too many attempts. Wait before trying again.");
      } else if (response.status === 403) {
        setError("The sign-in form expired. Reload and try again.");
      } else {
        setError("The platform admin credentials were not recognised.");
      }
    } catch {
      setError("Unable to sign in. Please try again.");
    } finally {
      setPending(false);
      setPassword("");
      setMfaCode("");
    }
  }

  return (
    <main className="auth-page fd-admin-auth">
      <section className="auth-card" aria-labelledby="admin-login-heading">
        <div className="auth-brand">
          <a className="fd-auth-logo pg-admin-login-logo" href="/">
            <span className="fd-brand-mark" aria-hidden="true">PR</span>
            <span><strong>Prospect Radar</strong><span>Platform administration</span></span>
          </a>
          <p className="eyebrow">Separate admin boundary</p>
          <h1 id="admin-login-heading">Admin sign-in</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            This boundary is separate from customer accounts. Admin sessions cannot be
            used to open customer profiles or evidence.
          </p>
        </div>
        <form className="auth-form" method="post" onSubmit={handleSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="admin-email">Admin email</label>
            <input
              id="admin-email"
              className="field-input"
              name="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              className="field-input"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="admin-mfa-code">
              Authenticator or recovery code
            </label>
            <input
              id="admin-mfa-code"
              className="field-input"
              name="mfaCode"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              placeholder="123456 or XXXXX-XXXXX"
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value)}
              required
            />
          </div>
          {error ? (
            <p className="alert alert-error" role="alert">{error}</p>
          ) : null}
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Signing in." : "Sign in"}
          </Button>
        </form>
      </section>
    </main>
  );
}
