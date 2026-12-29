"use client";
import { useState } from "react";

export default function AskPage() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  return (
    <main>
      <h1>Ask</h1>
      <p>Ask the radar a question within your workspace context.</p>
      <label>
        Question
        <input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label="Question" />
      </label>
      <button type="button" onClick={() => setAnswer(`Echo: ${question}`)}>Ask</button>
      {answer && <p role="status">{answer}</p>}
    </main>
  );
}
