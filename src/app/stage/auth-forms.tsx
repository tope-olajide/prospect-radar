"use client";

import { useState } from "react";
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

async function postStageJson(
  path: string,
  body: Record<string, string>,
): Promise<{ response: Response | null; csrfMissing: boolean }> {
  const csrfToken = await fetchCsrfToken();
  if (!csrfToken) return { response: null, csrfMissing: true };
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ ...body, csrfToken }),
    });
    return { response, csrfMissing: false };
  } catch {
    return { response: null, csrfMissing: false };
  }
}

function statusMessage(response: Response | null): string {
  if (!response) return "Unable to reach the staging service. Please try again.";
  if (response.status === 429) {
    return "Too many attempts. Wait a moment before trying again.";
  }
  if (response.status === 503) {
    return "Email verification is not configured in this staging environment.";
  }
  if (response.status === 403) {
    return "The form expired. Please reload and try again.";
  }
  return "The request could not be completed. Please try again.";
}

function AuthLayout({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="stage-auth-heading">
        <div className="auth-brand">
          <p className="eyebrow">{eyebrow}</p>
          <h1 id="stage-auth-heading">{title}</h1>
        </div>
        {children}
      </section>
    </main>
  );
}

function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <p className="alert alert-error" role="alert">
      {message}
    </p>
  ) : null;
}

function SuccessCard({
  title,
  message,
  links,
}: {
  title: string;
  message: string;
  links: Array<{ href: string; label: string }>;
}) {
  return (
    <AuthLayout eyebrow="Prospect Radar · Staging" title={title}>
      <div className="stack-sm">
        <p className="alert alert-success" role="status">
          {message}
        </p>
        <p className="small">
          {links.map((link, index) => (
            <span key={link.href}>
              {index > 0 ? " · " : null}
              <a href={link.href}>{link.label}</a>
            </span>
          ))}
        </p>
      </div>
    </AuthLayout>
  );
}

export function StageSignupForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    if (password.length < 12) {
      setError("Use at least 12 characters for your password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const { response } = await postStageJson("/api/stage/auth/signup", {
        email,
        password,
      });
      if (response?.ok) {
        setSubmitted(true);
        setPassword("");
        setConfirmPassword("");
        return;
      }
      setError(statusMessage(response));
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return (
      <SuccessCard
        title="Check your inbox to activate your workspace"
        message="If this email can be registered, a verification link is on its way. Open it to activate your private workspace. Staging uses a local test email adapter, not live email delivery."
        links={[
          { href: "/stage/resend-verification", label: "Resend verification" },
          { href: "/stage/login", label: "Back to sign in" },
        ]}
      />
    );
  }

  return (
    <AuthLayout eyebrow="Prospect Radar · Staging" title="Create your private workspace">
      <p className="muted">
        Start with an email and password. You will verify your email before the
        workspace opens.
      </p>
      <form className="auth-form" method="post" onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label" htmlFor="signup-email">
            Email
          </label>
          <input
            id="signup-email"
            className="field-input"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="signup-password">
            Password
          </label>
          <input
            id="signup-password"
            className="field-input"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="signup-confirm-password">
            Confirm password
          </label>
          <input
            id="signup-confirm-password"
            className="field-input"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Use at least 12 characters. Your workspace is private to this account.
        </p>
        <ErrorMessage message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Creating workspace…" : "Create workspace"}
        </Button>
      </form>
      <p className="auth-footnote">
        <a href="/stage/login">Back to sign in</a>
      </p>
    </AuthLayout>
  );
}

export function StageVerifyEmailForm({ token }: { token: string }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [verified, setVerified] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { response } = await postStageJson(
        "/api/stage/auth/verify-email",
        { token },
      );
      if (response?.ok) {
        setVerified(true);
        return;
      }
      setError(
        response?.status === 400
          ? "This verification link is invalid, expired or already used."
          : statusMessage(response),
      );
    } finally {
      setPending(false);
    }
  }

  if (verified) {
    return (
      <SuccessCard
        title="Email verified"
        message="Your private workspace is active. Sign in to continue to onboarding."
        links={[{ href: "/stage/login", label: "Sign in" }]}
      />
    );
  }

  return (
    <AuthLayout eyebrow="Prospect Radar · Staging" title="Verify your email">
      <p className="muted">
        Confirm that this email belongs to you. The link can be used once.
      </p>
      <form className="auth-form" method="post" onSubmit={handleSubmit}>
        <ErrorMessage message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Verifying…" : "Verify email"}
        </Button>
      </form>
      <p className="auth-footnote">
        <a href="/stage/resend-verification">Need a new verification link?</a>
      </p>
    </AuthLayout>
  );
}

function EmailOnlyForm({
  action,
  title,
  description,
  buttonLabel,
  successTitle,
  successMessage,
}: {
  action: "/api/stage/auth/resend-verification" | "/api/stage/auth/forgot-password";
  title: string;
  description: string;
  buttonLabel: string;
  successTitle: string;
  successMessage: string;
}) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { response } = await postStageJson(action, { email });
      if (response?.ok) {
        setSubmitted(true);
        return;
      }
      setError(statusMessage(response));
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return (
      <SuccessCard
        title={successTitle}
        message={successMessage}
        links={[{ href: "/stage/login", label: "Back to sign in" }]}
      />
    );
  }

  return (
    <AuthLayout eyebrow="Prospect Radar · Staging" title={title}>
      <p className="muted">{description}</p>
      <form className="auth-form" method="post" onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label" htmlFor="auth-email">
            Email
          </label>
          <input
            id="auth-email"
            className="field-input"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>
        <ErrorMessage message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Sending…" : buttonLabel}
        </Button>
      </form>
      <p className="auth-footnote">
        <a href="/stage/login">Back to sign in</a>
      </p>
    </AuthLayout>
  );
}

export function StageResendVerificationForm() {
  return (
    <EmailOnlyForm
      action="/api/stage/auth/resend-verification"
      title="Resend verification"
      description="Enter the address for an unverified account. A new link replaces any earlier verification link."
      buttonLabel="Send a new link"
      successTitle="Check your inbox"
      successMessage="If an unverified account exists for that address, a new verification link is on its way. Older links no longer work."
    />
  );
}

export function StageForgotPasswordForm() {
  return (
    <EmailOnlyForm
      action="/api/stage/auth/forgot-password"
      title="Recover your password"
      description="Enter the verified email attached to your account. We will send a short-lived, single-use reset link."
      buttonLabel="Send reset link"
      successTitle="Check your inbox"
      successMessage="If a verified account exists for that address, a password reset link is on its way. Staging uses a local test email adapter, not live email delivery."
    />
  );
}

export function StageResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    if (password.length < 12) {
      setError("Use at least 12 characters for your password.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const { response } = await postStageJson(
        "/api/stage/auth/reset-password",
        { token, password },
      );
      if (response?.ok) {
        setSubmitted(true);
        setPassword("");
        setConfirmPassword("");
        return;
      }
      setError(
        response?.status === 400
          ? "This reset link is invalid, expired or already used."
          : statusMessage(response),
      );
    } finally {
      setPending(false);
    }
  }

  if (submitted) {
    return (
      <SuccessCard
        title="Password updated"
        message="Your password was changed and all previous sessions were signed out. Sign in with the new password."
        links={[{ href: "/stage/login", label: "Sign in" }]}
      />
    );
  }

  return (
    <AuthLayout eyebrow="Prospect Radar · Staging" title="Choose a new password">
      <form className="auth-form" method="post" onSubmit={handleSubmit}>
        <div className="field">
          <label className="field-label" htmlFor="reset-password">
            New password
          </label>
          <input
            id="reset-password"
            className="field-input"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="reset-confirm-password">
            Confirm new password
          </label>
          <input
            id="reset-confirm-password"
            className="field-input"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Use at least 12 characters.
        </p>
        <ErrorMessage message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Updating…" : "Update password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
