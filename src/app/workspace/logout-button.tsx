"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

export default function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleLogout() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      let csrfToken = "";
      try {
        const csrfRes = await fetch("/api/auth/csrf", { cache: "no-store" });
        if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
        else {
          setError("Unable to start logout");
          setPending(false);
          return;
        }
      } catch {
        setError("Unable to start logout");
        setPending(false);
        return;
      }
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ csrfToken }),
      });
      if (res.ok) {
        window.location.assign("/login");
      } else {
        setError("Logout failed");
        setPending(false);
      }
    } catch {
      setError("Logout failed");
      setPending(false);
    }
  }

  return (
    <div className="stack-sm">
      <Button type="button" variant="ghost" size="sm" onClick={handleLogout} disabled={pending}>
        {pending ? "Signing out…" : "Log out"}
      </Button>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
