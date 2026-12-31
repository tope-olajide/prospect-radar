"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";

export function LogoutButton() {
  const [pending, setPending] = useState(false);

  async function logout() {
    if (pending) return;
    setPending(true);
    try {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrf = csrfResponse.ok
        ? ((await csrfResponse.json()) as { csrfToken?: unknown }).csrfToken
        : null;
      if (typeof csrf !== "string") {
        window.location.assign("/login");
        return;
      }
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
      });
    } finally {
      window.location.assign("/login");
      window.location.reload();
    }
  }

  return (
    <button
      type="button"
      className="btn btn-ghost"
      onClick={logout}
      disabled={pending}
      aria-label="Sign out"
    >
      <LogOut size={15} aria-hidden="true" />
      <span>{pending ? "Signing out" : "Sign out"}</span>
    </button>
  );
}
