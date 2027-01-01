"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

export function EvidenceExtractButton({
  fileId,
  fileName,
}: {
  fileId: string;
  fileName: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function suggestFacts() {
    if (pending) return;
    setPending(true);
    setMessage("");
    setError("");
    try {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrfData = (await csrfResponse.json().catch(() => ({}))) as {
        csrfToken?: unknown;
      };
      if (!csrfResponse.ok || typeof csrfData.csrfToken !== "string") {
        setError("Your session form expired. Reload and try again.");
        return;
      }
      const response = await fetch(`/api/evidence/${fileId}/extract`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfData.csrfToken },
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = (await response.json().catch(() => null)) as {
        facts?: unknown[];
        error?: unknown;
      } | null;
      if (!response.ok || !Array.isArray(data?.facts)) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "We could not read this file right now. You can add facts yourself.",
        );
        return;
      }
      setMessage(
        data.facts.length === 0
          ? "No profile facts were suggested. Review the file or add a fact yourself."
          : `${data.facts.length} suggested ${data.facts.length === 1 ? "fact is" : "facts are"} ready for your review.`,
      );
      router.refresh();
    } catch {
      setError("Prospect Radar could not be reached. Nothing was changed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button
        className="btn"
        type="button"
        disabled={pending}
        onClick={() => void suggestFacts()}
        aria-label={`Suggest profile facts from ${fileName} with AI`}
      >
        <Sparkles size={14} aria-hidden="true" />
        {pending ? "Reading file..." : "Suggest facts with AI"}
      </button>
      {message ? <div className="small form-success" role="status">{message}</div> : null}
      {error ? <div className="small form-error" role="alert">{error}</div> : null}
    </div>
  );
}
