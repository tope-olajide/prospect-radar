"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { safeWorkspacePath } from "@/lib/workspace-path";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => setReady(true), []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      await signIn();
    } catch {
      setError("Unable to sign in");
    } finally {
      setPending(false);
    }
  }

  async function signIn() {
    setError("");
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf", { cache: "no-store" });
      if (csrfRes.ok) {
        const data = (await csrfRes.json()) as { csrfToken?: unknown };
        if (typeof data.csrfToken === "string") csrfToken = data.csrfToken;
        else {
          setError("Unable to start login");
          return;
        }
      } else {
        setError("Unable to start login");
        return;
      }
    } catch {
      setError("Unable to start login");
      return;
    }
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ username, password, csrfToken }),
    });
    if (res.ok) {
      const next = new URLSearchParams(window.location.search).get("next");
      const destination = safeWorkspacePath(next);
      router.replace(destination === "/workspace" ? "/workspace/overview" : destination);
    } else if (res.status === 429) {
      setError("Too many attempts. Wait a moment before trying again.");
    } else {
      setError("The username or password was not recognised.");
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-heading">
        <div className="auth-brand">
          <p className="eyebrow">Prospect Radar</p>
          <h1 id="login-heading">Sign in to your workspace</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            Your profile, tracks and discovery stay scoped to this private workspace.
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              className="field-input"
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="field-input"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error ? (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          ) : null}

          <Button type="submit" variant="primary" disabled={!ready || pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <p className="auth-footnote">
          Credentials are provisioned by the workspace operator. They are never shown to the
          browser by this page.
        </p>
      </section>
    </main>
  );
}
