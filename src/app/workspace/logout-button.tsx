"use client";

import { useState } from "react";

export default function LogoutButton() {
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    if (pending) return;
    setPending(true);
    try {
      let csrfToken = "";
      try {
        const csrfRes = await fetch("/api/auth/csrf");
        if (csrfRes.ok) csrfToken = (await csrfRes.json()).csrfToken;
      } catch {}
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ csrfToken }),
      });
    } finally {
      window.location.assign("/login");
    }
  }

  return (
    <button type="button" onClick={handleLogout} disabled={pending}>
      Log out
    </button>
  );
}
