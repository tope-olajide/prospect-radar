> **Historical record (pre-PostgreSQL cutover).** This document describes the retired SQLite build or its migration planning. SQLite was removed and PostgreSQL is now the only database. Commands, paths and status statements below are kept for audit history and are not current operating instructions. See [README](../README.md) and [docs/sqlite-removal.md](../docs/sqlite-removal.md).

# Prospect Radar submission video

**Status** — Planned script for Fly.io Hack-mas. The application and shots are unbuilt and unverified. Confirm each shot against the working product before recording.

**Length** — 180 seconds. Narration includes time for interactions and pauses.

**Sample story** — Alex Morgan is a fictional independent designer seeking design roles and branding clients. Use synthetic profile facts, sample Box files and public or clearly labeled sample opportunities. Use a dedicated authenticated sample workspace.

## 00:00–00:20 · The problem

**Show** — A title card and a simple view of scattered job bookmarks, company notes and a portfolio folder.  
**Action** — Move through the three items, then bring them together under the product name.  
**On-screen text** — One professional, several kinds of opportunity.

**Narration** — “Alex is a designer looking for a new role and a few branding clients. Jobs, company announcements and portfolio evidence live in different places. Finding a lead is only the beginning. Alex still needs to decide whether it fits and what to do next.”

## 00:20–00:40 · Meet Prospect Radar

**Show** — The authenticated onboarding screen and track settings.  
**Action** — Review a confirmed skill, enable Career and Client Acquisition, and show optional email preferences.  
**On-screen text** — One profile. Independent opportunity tracks.

**Narration** — “Prospect Radar builds a profile around what Alex can do and prove. Each track has its own preferences. Alex can choose which opportunities to search for, and whether to receive alerts by email.”

## 00:40–01:40 · Discover and qualify

**Show** — The Radar, a career result and a potential client result with source links.  
**Action** — Start a scan, open a result, inspect its fit explanation, then open a business signal and its original source. Show progress or an honest empty result if the scan finds nothing.  
**On-screen text** — Source evidence · Fit reasons · Next action

**Narration** — “The agent plans searches from the active tracks and checks available sources against its budget. A role can be compared with Alex’s skills, work preferences and experience. A company announcement can also suggest a branding opportunity. The Radar labels that as a potential fit and links the announcement so Alex can judge the signal. Each result shows the reasons for its score, the evidence behind it and any unknowns. The activity view records which connector contributed to the result.”

## 01:40–02:20 · Box evidence and alerts

**Show** — The evidence library, an opportunity-specific packet, a draft and notification settings.  
**Action** — Open a confirmed Box case study, select it for the packet, inspect the file version and review the draft. Show the alert eligibility explanation or a verified sample alert.  
**On-screen text** — Box evidence lineage · Review before action

**Narration** — “Box gives each claim a source. Alex can select a relevant case study for this opportunity and see the file version used in the draft. The packet changes with the opportunity, and unsupported claims remain gaps for review. Opt-in alerts use the selected tracks and matching rules. Resend delivery status stays visible, and Alex can unsubscribe.”

## 02:20–02:45 · Technical approach

**Show** — A simple architecture diagram showing the Fly Sprite, durable SQLite state, connector gateway, Box and Resend.  
**Action** — Highlight the worker, source routing and persisted checkpoint in sequence.  
**On-screen text** — Fly Sprite · Durable state · Budgeted connectors

**Narration** — “A Fly Sprite hosts the workspace and persistent worker. The worker uses bounded connector operations and saves checkpoints in SQLite. Box holds professional evidence and approved deliverables. Resend handles verified, opted-in notifications. The activity history makes source choices and recovery visible.”

## 02:45–03:00 · Close

**Show** — The opportunity timeline and product title.  
**Action** — Show a user-confirmed outcome, then close on the title card.  
**On-screen text** — Prospect Radar · Find, verify and pursue

**Narration** — “From discovery to a reviewed draft and a recorded outcome, Prospect Radar keeps the work connected. Prospect Radar, a personal opportunity acquisition agent built for Fly.io Hack-mas.”

## Recording checklist

- Verify authentication, selected tracks, Box file versions, connector contribution history and alert consent in the working application.
- Use synthetic documents and contacts. Hide credentials, private addresses and private Box links.
- Prepare a permitted, budgeted scan and a verified alert if available. Use a labeled sample or an explicit empty state if live results are unavailable.
- Verify each shot after implementation. Replace any unverified shot with a truthful title card or architecture diagram.
- Check the final recording against the 180-second timeline and current submission rules.
