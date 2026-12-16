# ProcureFlow Intelligence

**Context-Aware Procurement Intelligence for Smarter Decisions**

ProcureFlow Intelligence is an Atlassian Forge application for Jira built for **Atlassian Codegeist 2026**. It provides a structured, end-to-end, human-in-the-loop sourcing workflow—from Sourcing Brief creation and supplier eligibility checks through RFQ generation, quotation analysis, and auditable supplier selection—running natively inside Jira using Atlassian UI Kit and Forge Key-Value Storage (KVS).

- **Current Development Version:** `2.14.0` (verified on Forge `development`)
- **Runtime & Eligibility:** Node.js `24.x` (`arm64`), eligible for the **Runs on Atlassian** program (`storage:app` scope only, zero external egress)

---

## 1. Project Overview & Problem Statement

Procurement and sourcing teams often coordinate requirements in Jira issues while managing supplier comparisons, RFQs, quotations, and approval rationales across disconnected spreadsheets and email threads. This fragmentation introduces:

- **Inconsistent evaluation criteria** and opaque scoring weights.
- **Eligibility blind spots** where suppliers missing mandatory capabilities or certifications advance too far.
- **Mixed-currency or incomplete landed-cost comparisons** that distort total cost visibility.
- **Weak audit trails** for final supplier selection decisions.

ProcureFlow Intelligence consolidates the entire sourcing lifecycle inside Jira so procurement teams, category managers, and reviewers can evaluate suppliers deterministically, surface deviations and missing commercial data explicitly, and record human-confirmed decisions with an append-only audit trail.

---

## 2. Key Capabilities & Target Users

### Target Users
- **Procurement Specialists / Category Managers:** Structure sourcing briefs, shortlist eligible suppliers, generate supplier-specific RFQs, and log quotations.
- **Technical & Commercial Evaluators:** Score shortlisted suppliers against brief-defined weighted criteria.
- **Approvers / Sourcing Reviewers:** Inspect governance gates, commercial deviations, and risk flags before recording explicit, justified selection decisions.
- **Jira Project Stakeholders:** Link Jira issues directly to Sourcing Briefs via the `ProcureFlow Sourcing Context` issue panel.

### Key Capabilities
- **Deterministic Rules Engine:** Transparent scoring, eligibility gates, deviation detection, and per-currency variance calculations with zero paid AI APIs.
- **Jira Global Page + Issue Context Integration:** Full 6-module workspace in Jira Global Page (`ProcureFlow Intelligence`) plus issue-level brief linking (`ProcureFlow Sourcing Context`).
- **Strict Human-in-the-Loop Governance:** No automatic supplier approval; explicit human confirmation, minimum 10-character justification, and commercial-risk acknowledgement modal before final selection.
- **Append-Only Audit Trail:** Preserves every `Approve Selection`, `Reject Supplier`, `Request Clarification`, and `Reopen Decision` event.

---

## 3. Complete Six-Module Architecture

| Tab | Module | Implemented Capabilities |
| --- | --- | --- |
| **Tab 0 / Tab 1** | **Sourcing Brief Workspace** | Create, list, and update Sourcing Briefs (`Draft`, `In Review`, `Approved`, `Archived`); define custom evaluation criteria whose weights must total `100%`; validate `YYYY-MM-DD` target dates and Jira issue keys; seed synthetic demo briefs; link briefs to Jira issues via `jira:issueContext`. |
| **Tab 2** | **Supplier Discovery & Intelligence** | Search and filter the synthetic supplier directory by name, category, location, certification, status, and capability; run deterministic eligibility & fit assessments (`Strong Fit`, `Moderate Fit`, `Weak Fit`, `Unsuitable`); manage brief-isolated supplier shortlists. |
| **Tab 3** | **Supplier Evaluation & Comparison** | Load shortlisted suppliers; enter human criterion scores (`0–100`) against the brief's dynamic weights; enforce `Draft` vs. `Completed` evaluation states; prevent duplicate `(brief, supplier)` evaluations; keep ineligible suppliers blocked from winning regardless of score. |
| **Tab 4** | **RFQ Generation** | Generate supplier-specific RFQ drafts only for eligible shortlisted suppliers; mark missing commercial/delivery fields as `Buyer Input Required`; validate `responseDeadline <= targetDate`; enforce human-confirmed lifecycle (`Draft` → `Ready for Review` → `Approved for Issue` → `Issued`); lock `Issued` RFQs as immutable and read-only with text export. |
| **Tab 5** | **Quotation Analysis** | Enter supplier quotations linked to existing RFQs; compute deterministic extended price (`unitPrice × quantity`) and total quoted cost; keep missing optional landed costs (`Freight`, `Duties`, `Other Costs`) as `Not Provided`; group price variance strictly per currency and block cross-currency ranking; normalize equivalent payment terms (e.g., `Net 30` and `Net 30 days`) and dynamically recompute deviations and risk flags on workspace load. |
| **Tab 6** | **Human Approval & Supplier Selection** | Aggregate shortlist, eligibility, evaluation, RFQ, and quotation status; enforce 8 server-side approval gates; surface deviations, risk flags, and missing landed-cost disclaimers in a confirmation modal with mandatory risk acknowledgement; record `Approve Selection`, `Reject Supplier`, `Request Clarification`, and explicit `Reopen Decision` actions in an append-only audit log. |

---

## 4. Technology Stack

- **Platform:** Atlassian Forge (`jira:globalPage` and `jira:issueContext` modules)
- **Runtime:** Node.js `24.x` (`arm64`, `256 MB` memory per `manifest.yml`)
- **Frontend:** React `^18.2.0` + Atlassian UI Kit (`@forge/react` `^12.0.0`, `@forge/bridge` `^7.0.0`)
- **Backend Resolvers:** `@forge/resolver` `^2.0.0`
- **Persistence:** Forge Key-Value Storage (`@forge/kvs` `^1.6.5`)
- **Testing:** Node.js built-in test runner (`node --test tests/**/*.test.js`)

---

## 5. Architecture & Data Flow Between Modules

```text
Jira Global Page (src/frontend/global-page/index.jsx + 5 Tab Components)
Jira Issue Context (src/frontend/issue-panel/index.jsx)
        │  @forge/bridge invoke()
        ▼
Forge Resolvers (src/resolvers/jira-global-page.js, jira-issue-panel.js)
        │
        ├──► Domain Layer (src/domain/*) — pure deterministic ES modules
        │      • sourcing-brief.js
        │      • supplier-intelligence.js
        │      • supplier-evaluation.js
        │      • rfq-generation.js
        │      • quotation-analysis.js
        │      • supplier-selection.js
        │
        └──► Storage Layer (src/storage/*) — @forge/kvs repositories
               • brief:<briefId>                         (Module 1)
               • shortlist:<briefId>                     (Module 2)
               • eval:<briefId>:<supplierId>             (Module 3)
               • rfq:<briefId>:<supplierId>              (Module 4)
               • quote:<briefId>:<rfqId>                 (Module 5)
               • selection:<briefId>:<supplierId>        (Module 6 current state)
               • selection_lock:<briefId>                (Module 6 single-winner lock)
               • selection_audit:<briefId>:<ts>:<decId>  (Module 6 append-only audit)
```

### Cross-Module Data Integrity
- **Module 1 → Modules 2–6:** Sourcing Brief IDs, target dates, mandatory requirements, and weighted criteria drive fit checks, evaluation scoring, RFQ deadlines, quotation risk checks, and selection governance.
- **Module 2 → Modules 3, 4, 6:** Only shortlisted, eligible suppliers (`eligibilityPassed === true`) can receive RFQs or final selection approval.
- **Module 3 & 4 → Module 6:** Final selection (`Approve Selection`) requires a `Completed` evaluation, an `Issued` RFQ, and a matching quotation (`quotation.rfqId === rfq.id`).
- **Non-Destructive Reads:** Module 5 recomputes deviations/risk flags on load without mutating KVS; Module 6 never modifies Module 1–5 records (`brief:`, `shortlist:`, `eval:`, `rfq:`, `quote:`).

---

## 6. Installation & Local Development Prerequisites

- **Node.js:** `24.x` (matching `app.runtime.name: nodejs24.x` in `manifest.yml`)
- **npm:** Included with Node.js
- **Atlassian Forge CLI:** `@forge/cli` installed globally and authenticated via `forge login`
- **Atlassian Cloud Site:** A Jira Cloud development site where you have admin/developer permissions to install Forge apps

---

## 7. Setup & Development Commands

Install project dependencies from the repository root:

```powershell
npm install
```

Validate, test, and build locally:

```powershell
# Run the full unit test suite (Node.js built-in test runner)
npm test

# Validate manifest.yml and app code with Forge CLI
forge lint

# Build and upload an app bundle
forge build
```

> **Windows IPv4 Note:** On networks with IPv6/NAT64 DNS issues, set `$env:NODE_OPTIONS="--dns-result-order=ipv4first"` in your PowerShell session before running `forge lint`, `forge build`, or `forge deploy`.

---

## 8. Installing & Accessing in a Jira Development Environment

1. **Deploy to the `development` environment:**

   ```powershell
   forge deploy --non-interactive -e development
   ```

2. **Install onto your Jira Cloud development site (first-time setup or after permission changes):**

   ```powershell
   forge install --non-interactive --site <your-site>.atlassian.net --product jira --environment development
   ```

3. **Access in Jira:**
   - Open **Apps → ProcureFlow Intelligence** in Jira to launch the 6-module Global Page workspace.
   - Open any Jira issue and select **Sourcing Context** (`ProcureFlow Sourcing Context`) to view, link, or create Sourcing Briefs from an issue.

---

## 9. Judge Quick-Start & Synthetic Demo Workflow

All supplier profiles, demo briefs, RFQs, quotations, and selection records are **100% synthetic demo data**. Issuing an RFQ creates an internal application record only (no external supplier emails are sent), and no real procurement award is represented.

### Recommended Judge Walkthrough (`SB-DEMO-002`)

1. **Load Demo Data:** On **Sourcing Briefs** (Tab 0), click **Load Demo Briefs** if demo records are not yet visible, then select **`SB-DEMO-002 — Industrial Fasteners & Light Assembly Kit Supply`**.
2. **Module 1 — Sourcing Briefs:** Inspect `SB-DEMO-002`'s scope, mandatory requirements, target date, linked Jira issue (`PROCFLOW-1`), and weighted evaluation criteria totaling `100%`.
3. **Module 2 — Supplier Discovery:** Filter synthetic suppliers and inspect **`SUP-005: Apex Precision Fasteners`** to view deterministic eligibility matching (`Matching Requirements` / `Missing Requirements / Gaps`) and brief-isolated shortlisting.
4. **Module 3 — Evaluation & Comparison:** Select **`SB-DEMO-002`** to review the side-by-side comparison and completed **`81/100`** evaluation (human-entered scores weighted by brief criteria; missing data shown as `Not Provided`).
5. **Module 4 — RFQ Generation:** Select **`SB-DEMO-002`** to inspect **`RFQ-SB-DEMO-002-SUP-005`** in **`Issued`** status (locked read-only for audit integrity, with structured preview and copyable text export; no external email sent).
6. **Module 5 — Quotation Analysis:** Select **`SB-DEMO-002`** to inspect the linked quotation (**`USD 112,500`** total quoted cost). Notice that `Freight`, `Duties`, and `Other Costs` remain **`Not Provided`** and trigger commercial risk flags—so `USD 112,500` is never represented as a verified fully landed cost.
7. **Module 6 — Human Approval & Selection:** Select **`SB-DEMO-002`** (click **Refresh** if you just issued an RFQ in Module 4 so the latest RFQ state loads) to review the **Approved** decision for `Apex Precision Fasteners`, commercial-risk warnings, documented justification, and append-only audit history. Optionally use **Reopen Decision** (with ≥10-character justification and confirmation) to verify lock release and audit preservation.

---

## 10. Testing Instructions & Verified Test Results

Run the automated test suite locally (uses mocked in-memory Forge KVS; no network or Atlassian tenant required):

```powershell
npm test
```

- **Latest Verified Local Result:** **52 / 52 tests passing** (`0` failed, `0` skipped) across 13 test files in `tests/`:
  - `sourcing-brief.test.js`, `sourcing-brief-repo.test.js`
  - `supplier-intelligence.test.js`, `supplier-repo.test.js`, `shortlist-loader.test.js`
  - `supplier-evaluation.test.js`, `evaluation-repo.test.js`
  - `rfq-generation.test.js`, `rfq-repo.test.js`
  - `quotation-analysis.test.js`, `quotation-repo.test.js`
  - `supplier-selection.test.js`, `selection-repo.test.js`
- **Forge Lint:** `forge lint` passes with `No issues found.`

---

## 11. Human Approval, Governance & Immutable Audit Controls

- **8 Mandatory Approval Gates (Enforced Server-Side):**
  1. Supplier belongs to the Sourcing Brief shortlist.
  2. `eligibilityPassed === true` from Module 2.
  3. Linked Module 3 evaluation is `Completed`.
  4. Linked Module 4 RFQ is `Issued`.
  5. Linked Module 5 quotation exists for that exact RFQ (`quotation.rfqId === rfq.id`).
  6. No competing supplier holds `Approved` status on the same brief.
  7. Explicit human confirmation (`humanConfirmed === true`).
  8. Documented justification of at least `10` trimmed characters.
- **Commercial-Risk Acknowledgement:** When `Freight`, `Duties`, or `Other Costs` are `Not Provided`, or when RFQ deviations or risk flags exist, the final approval modal displays all warnings, explicitly states that the total is a quoted amount rather than a verified fully landed cost, and requires checking an initially unchecked acknowledgement checkbox.
- **Brief-Level Lock & Compensation:** `saveSupplierDecision` acquires `selection_lock:<briefId>` with `{ keyPolicy: 'FAIL_IF_EXISTS' }`, writes an intent audit (`PENDING_COMMIT`), persists `selection:<briefId>:<supplierId>`, and commits (`COMMITTED`) with compensation/rollback on partial write failure and lease-based recovery for expired `ACQUIRING` locks.
- **Safe Reopen Order:** `reopenSupplierDecision` verifies lock ownership, commits the `Reopen Decision` audit entry and `Pending` state first, and releases `selection_lock:<briefId>` last—never deleting historical audit entries.

---

## 12. Security, Permissions & Runs on Atlassian Eligibility

- **Minimal Scopes:** `manifest.yml` requests only `storage:app`.
- **Zero External Egress:** No external HTTP calls, third-party APIs, or email integrations exist in `src/`.
- **Runs on Atlassian:** Development version `2.14.0` is confirmed eligible for the **Runs on Atlassian** program (`RUNS_ON_ATLASSIAN: true`).
- **Decision-Maker Identity:** Captures `req.context?.accountId || 'Not Provided'` from Forge's authenticated resolver context without requiring additional Jira user-profile scopes.

---

## 13. Known Limitations

- **Forge KVS Eventual Consistency & Multi-Key Atomicity:** Standard Forge KVS `set`/`delete` operations across `selection_lock:<briefId>`, `selection:<briefId>:<supplierId>`, and `selection_audit:...` are not wrapped in a multi-key ACID transaction, and `kvs.query()` has eventual consistency (mitigated on conflict checks via direct `kvs.get()` point-reads and `FAIL_IF_EXISTS` locking).
- **No External Supplier Communications:** `Issued` RFQs are internal procurement records with copyable text export; no external supplier emails or vendor portal integrations are sent.
- **Synthetic Data Only:** All bundled supplier profiles and demo briefs are fictional synthetic data; no real supplier or Walmart confidential data is used or permitted.
- **Missing Landed Costs:** When `Freight`, `Duties`, or `Other Costs` are omitted, they remain `Not Provided` (`null`) and are never invented; `totalQuotedCost` must not be interpreted as a verified fully landed cost.
- **No Automatic Supplier Approval:** Decisions are strictly human-initiated and human-confirmed.

---

## 14. Screenshots & Demo Video

### Verified Application Screenshots

- [01 — Sourcing Brief Workspace](demo-video/screenshots/01-sourcing-brief.png)
- [02 — Supplier Discovery & Intelligence](demo-video/screenshots/02-supplier-discovery.png)
- [03 — Supplier Evaluation & Comparison](demo-video/screenshots/03-supplier-evaluation.png)
- [04 — RFQ Generation](demo-video/screenshots/04-rfq-generation.png)
- [05 — Quotation Analysis](demo-video/screenshots/05-quotation-analysis.png)
- [06 — Human Approval & Supplier Selection](demo-video/screenshots/06-human-approval.png)

### Demo Video

- **Status:** Captioned live Jira Cloud walkthrough (`4m 47s`, `1920 × 1020`, `60 fps`) rendered locally (`ProcureFlow-Intelligence-Codegeist-2026-Final-Polished.mp4`).
- **YouTube Link:** https://youtu.be/Uyb5tM9ZGeo

---

## 15. Contribution & Project Information

- **Event:** Atlassian Codegeist 2026
- **Current Stage:** Deployed to Forge `development` (`v2.14.0`), `52 / 52` unit tests passing, `forge lint` and `forge build` passing, and live demo video + screenshots prepared for Atlassian Codegeist 2026.
- **Future Possibilities (Not Yet Implemented):** Optional documented exchange-rate support for cross-currency comparison, Jira issue comment/status sync on final award, and production environment deployment.
- **Disclaimer:** ProcureFlow Intelligence is an independent hackathon project. It is not an official Atlassian or Walmart product and is not affiliated with or endorsed by either company.
