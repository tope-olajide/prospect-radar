"use client";

import { useState } from "react";
import { Button, StatusBadge } from "@/components/ui";
import type { ProfileFact } from "./types";

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function statusTone(status: ProfileFact["status"]) {
  if (status === "confirmed") return "cyan" as const;
  if (status === "rejected") return "rose" as const;
  return "amber" as const;
}

function statusLabel(status: ProfileFact["status"]) {
  if (status === "confirmed") return "Confirmed";
  if (status === "rejected") return "Rejected — excluded";
  return "Needs review";
}

export function FactReview({
  facts,
  pendingId,
  onDecision,
}: {
  facts: ProfileFact[];
  pendingId: string | null;
  onDecision: (id: string, decision: "confirm" | "edit" | "reject", value?: unknown) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  if (facts.length === 0) {
    return (
      <p className="muted">
        No facts have been proposed yet. Go back to add a description or enter a fact manually.
      </p>
    );
  }

  return (
    <div className="stack" aria-live="polite">
      {facts.map((fact) => {
        const isEditing = editingId === fact.id;
        const isPending = pendingId === fact.id;
        const currentValue = formatValue(fact.value);
        return (
          <article className="fact-card" data-status={fact.status} key={fact.id}>
            <div className="row-between">
              <div className="row">
                <StatusBadge tone="violet">{fact.type}</StatusBadge>
                <strong>{fact.key}</strong>
              </div>
              <StatusBadge tone={statusTone(fact.status)}>{statusLabel(fact.status)}</StatusBadge>
            </div>

            {isEditing ? (
              <div className="stack-sm">
                <label className="field-label" htmlFor={`edit-${fact.id}`}>
                  Edit value for {fact.key}
                </label>
                <input
                  id={`edit-${fact.id}`}
                  className="field-input"
                  value={editValue}
                  onChange={(event) => setEditValue(event.target.value)}
                  autoFocus
                />
                <div className="row">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!editValue.trim() || isPending}
                    onClick={() => {
                      const next = Array.isArray(fact.value)
                        ? editValue
                            .split(",")
                            .map((item) => item.trim())
                            .filter(Boolean)
                        : editValue.trim();
                      onDecision(fact.id, "edit", next);
                      setEditingId(null);
                    }}
                  >
                    Save edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingId(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <p className="fact-value">{currentValue}</p>
            )}

            <div className="row-between">
              <p className="small muted" style={{ margin: 0 }}>
                {Math.round(fact.confidence * 100)}% confidence · {fact.sourceType} · checked{" "}
                {new Date(fact.checkedAt).toLocaleDateString()}
              </p>
              <div className="row">
                {fact.status !== "confirmed" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isPending}
                    onClick={() => onDecision(fact.id, "confirm")}
                  >
                    Confirm
                  </Button>
                ) : null}
                {!isEditing ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      setEditingId(fact.id);
                      setEditValue(currentValue);
                    }}
                  >
                    Edit
                  </Button>
                ) : null}
                {fact.status !== "rejected" ? (
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={isPending}
                    onClick={() => onDecision(fact.id, "reject")}
                  >
                    Reject
                  </Button>
                ) : null}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
