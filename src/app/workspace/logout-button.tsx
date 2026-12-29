"use client";

import { useState } from "react";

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
        const csrfRes = await fetch("/api/auth/csrf");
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
    <div>
      <button type="button" onClick={handleLogout} disabled={pending}>
        Log out
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
