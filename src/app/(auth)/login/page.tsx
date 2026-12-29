"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    let csrfToken = "";
    try {
      const csrfRes = await fetch("/api/auth/csrf");
      if (csrfRes.ok) {
        const data = await csrfRes.json();
        csrfToken = data.csrfToken;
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
      router.push("/workspace");
      router.refresh();
    } else if (res.status === 429) {
      setError("Too many attempts");
    } else {
      setError("Invalid credentials");
    }
  }

  return (
    <main>
      <h1>Login</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit">Sign in</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}
