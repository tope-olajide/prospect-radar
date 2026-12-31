# Hack-mas 2026 submission — Box partner category

## Submission text

**Prospect Radar** is a personal opportunity agent that runs on one Fly Sprite. It uses Tavily to find live opportunities, keeps a receipt from provider result to reviewed draft, and saves approved drafts into Box through Fly connectors—without ever putting provider credentials in the agent.

## Links

- **Code:** <https://github.com/tope-olajide/prospect-radar>
- **Live application:** <https://prospect-radar-bkwpp.sprites.app>
- **Demo video:** <https://github.com/tope-olajide/prospect-radar/releases/tag/hackmas-2026>
- **Submission video / social post:** _to be added by the entrant after posting_

The app keeps its own sign-in. Demo credentials belong in the Hack-mas submission entry, not in this public repository.

## Why this is a Box submission

- Box is the real output destination, not a decorative integration.
- Box read, folder creation, approved upload, retrieval, and reconciliation were exercised against the live connector.
- The app requires an explicit workspace folder allowlist and a separate human approval for the exact draft revision before writing to Box.
- The run receipt keeps the generated draft, approval, and Box file/version trace together.
- Fly connector credentials never cross into the Sprite, browser, source, or model context.

The live proof used a dedicated demo account and a Box folder containing only demo output. A first upload returned an uncertain outcome; the reconciliation path found the existing file and completed without creating a duplicate.

## Why this is a Sprite submission

- One Sprite runs the app, one embedded worker, and one HTTP service. The current PostgreSQL/Neon build (verified 2026-12-31) keeps data in Neon PostgreSQL through the Fly Neon connector and uses real Sprites connectors for Box, Resend, Tavily and Gemini; the SQLite/automation demo described below is the earlier verified baseline preserved in the demo video.
- The current Sprite live checks cover public signup and password recovery (Resend connector), Box connector upload/import into workspace evidence, Tavily connector manual and weekly scheduled discovery with usage caps, Gemini consent/budget gates (live calls still disabled pending approval), platform admin MFA, and isolated workspaces.
- The scheduler is a real Sprite automation at weekday 06:00 `Africa/Lagos`, with a bounded 20-minute run.
- Two triggers on the same local day created three jobs total, one per active track, and did not duplicate them.
- The automation woke a stopped Sprite and exited 0.
- After a restart and a sleep/wake cycle, the app returned with identical durable counts.

## Demo outline

1. Sign in to the live Sprite-hosted app.
2. See live readiness for the Sprite runtime, durable storage, embedded worker, Box, and Tavily.
3. Open the receipt for the live Tavily scan: five public results, one saved contribution, a manual cover-letter draft, approval, and a reconciled Box upload.
4. See the latest scheduled discovery and the weekday automation proof in the readiness card.
5. Open real persisted opportunities in Radar.

The cover letter used in the receipt is explicitly labelled as a manual draft. The three initial demo opportunities are clearly labelled sample records; the live scan and Box upload are separate real records.

## Suggested social post

> I built Prospect Radar for #Hackmas2026: a personal opportunity agent on a Fly Sprite. It discovers live work with Tavily, keeps a receipt for every result, and only saves human-approved drafts to Box through Fly connectors. @flydotio

## Final entrant checklist

- [ ] Submit the code link, live link, demo video, and the two-sentence description in the Hack-mas form.
- [ ] Put the demo sign-in in the form's judge-access field; do not commit it.
- [x] Upload the demo video and link it above.
- [ ] Post the social copy tagging `@flydotio` and include the demo link.
- [ ] Keep the old Fly Machine stopped until submission is safely recorded.
