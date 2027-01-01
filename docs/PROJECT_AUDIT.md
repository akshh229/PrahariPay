# PrahariPay project audit

Date: 2027-01-01. Repository: `E:\PrahariPay\PrahariPay`. Baseline: `3a4ba19` plus the existing working tree, including unfinished, untracked PrahariPay ID work.

**Verdict: useful prototype, with critical blockers for real-money use.** The dashboard compiles and most backend tests pass. The system does not yet enforce settlement, balance conservation, transaction authenticity, or reliable offline recovery. Those are functional gaps in the payment protocol, beyond presentation or cleanup work.

This was an engineering audit of backend APIs, services, models, persistence, dashboard routes and API clients, mobile screens and services, native BLE integration, existing tests, evaluation harness, dependencies, deployment configuration, and documentation. Application source was not modified. Audit scripts and evidence are under [audit/](audit/).

## Validation results

| Check | Result | Evidence / qualification |
|---|---|---|
| Backend test suite | **102 passed, 6 failed**, 4 warnings | `.venv312` interpreter, temporary SQLite startup database, demo startup seeding disabled; 57.37 seconds |
| Dashboard TypeScript | Pass | `tsc --noEmit --incremental false` |
| Dashboard ESLint | Pass with 2 warnings | Both concern custom font loading; [output](audit/dashboard-eslint.txt) |
| Dashboard production build / static export | Pass | Built in a separate directory, preserving the running developer `.next`; [output](audit/dashboard-build.txt) |
| Backend targeted probes | Confirmed payment, access, recovery, and contract defects | [results](audit/backend-probes.json), [script](audit/probe_backend.py) |
| Mobile service probes | Confirmed lost writes, account-data leakage, unvalidated credits, missing frame reassembly | [results](audit/mobile-probes.json), [script](audit/probe_mobile.cjs) |
| Dashboard dependency audit | 18 affected package entries: 2 critical, 11 high, 4 moderate, 1 low | [npm output](audit/dashboard-npm-audit.json) |
| Mobile dependency audit | 47 affected package entries: 3 critical, 21 high, 22 moderate, 1 low | [npm output](audit/mobile-npm-audit.json) |
| Backend dependency audit | 9 reported advisory entries across 4 installed packages; 7 unique advisory IDs | [pip-audit output](audit/backend-pip-audit.json); duplicate IDs occur in the scanner output |
| Expo dependency compatibility | Fail: 5 installed packages outside recommended versions | [validation summary](audit/validation-summary.json) |
| UI source check | 17 automated findings across 3 selected files | [21st.dev output](audit/ui-check.json); manually reviewed, not all accepted as defects |

The first isolated dashboard build used a cross-drive dependency junction and failed because of that audit setup. Repeating it with the build directory on the project drive succeeded. That initial failure is not classified as an application defect. The successful build still reports ambiguous workspace-root detection because multiple lockfiles exist.

Dependency counts include development/build dependencies and transitive packages. They are not counts of demonstrated production exploits. Netlify is configured to serve a static export, so Next.js server-only advisories require deployment-specific assessment. Python results describe the local `.venv312` installation, not a verified production environment.

## Prioritized findings

Severity reflects impact on the intended payment application. **Critical** blocks real-money operation; **High** affects security, data integrity, or a principal flow; **Medium** affects correctness, reliability, maintainability, or usability.

| ID | Severity | Finding | Primary source |
|---|---|---|---|
| A01 | Critical | Sync records payments without debiting/crediting server balances or checking available funds | `backend/app/services/reconciliation.py:179` |
| A02 | Critical | Duplicate tokens and invalid signatures are scored but still accepted as synced | `backend/app/services/reconciliation.py:158` |
| A03 | Critical | Incoming mobile messages can directly alter spendable balance without validation | `mobile/src/services/p2pService.js:430` |
| A04 | Critical | Browser code contains the credential that authorizes bank loan-status callbacks | `dashboard/app/lib/apiBaseUrl.ts:16` |
| A05 | High | Financial reads expose other users' data without ownership enforcement | `backend/app/api/v1/spend.py:62` |
| A06 | High | Anyone can create or overwrite another user's budget | `backend/app/api/v1/spend.py:91` |
| A07 | High | Demo funding/history is mixed into application financial data | `backend/app/api/v1/spend.py:178` |
| A08 | High | Public recovery initiation cancels an existing recovery | `backend/app/services/guardian_service.py:100` |
| A09 | High | Approved recovery does not restore a usable login session | `backend/app/services/guardian_service.py:170` |
| A10 | High | Adding one guardian replaces the entire guardian set and reduces quorum | `dashboard/app/guardians/page.tsx:39` |
| A11 | High | Mobile ledger and balance writes are neither serialized nor atomic | `mobile/src/services/ledgerService.js:58` |
| A12 | High | Legacy storage migration copies the same account data into multiple accounts | `mobile/src/services/ledgerService.js:14` |
| A13 | High | Restarting offline forces a network login before accessing the wallet | `mobile/src/screens/SplashScreen.js:16` |
| A14 | High | Both clients submit a gossip payload that the backend rejects | `backend/app/models/gossip.py:16` |
| A15 | High | Recipient-held transactions cannot complete sender-only sync | `mobile/src/services/syncService.js:73` |
| A16 | High | Send flow reports success without confirmed delivery or settlement | `mobile/src/screens/SendPpayScreen.js:152` |
| A17 | High | BLE payload chunks lack framing and reassembly | `mobile/src/services/p2pService.js:612` |
| A18 | High | Native peripheral writes do not reach the JS transaction receiver | `mobile/package/android/src/main/java/com/himelbrand/ble/peripheral/RNBLEModule.java:146` |
| A19 | High | PrahariPay ID feature has missing routes and a missing database attribute | `backend/app/api/v1/ppay.py:28` |
| A20 | High | Runtime configuration accepts development secrets/defaults and does not load the documented env file | `backend/app/core/config.py:18` |
| A21 | High | Dependencies have known advisories and the mobile SDK set is inconsistent | `dashboard/package.json:13` |
| A22 | Medium | Confidence scoring mixes rolling-day windows with calendar-month buckets | `backend/app/services/spend_analyzer.py:217` |
| A23 | Medium | A failed sync batch can already have committed some transactions | `backend/app/api/v1/sync.py:40` |
| A24 | Medium | P2P initialization state survives logout and can suppress initialization for the next account | `mobile/App.js:113` |
| A25 | Medium | Money uses floats and accepts non-finite values | `backend/app/models/transaction.py:16` |
| A26 | Medium | Dashboard session handling leaves unauthenticated routes usable and misses same-tab login notifications | `dashboard/app/login/page.tsx:35` |
| A27 | Medium | Mobile-width dashboard navigation and form accessibility are incomplete | `dashboard/app/components/Sidebar.tsx:22` |
| A28 | Medium | UI security claims and controls do not consistently reflect implemented protection | `dashboard/app/generate-qr/page.tsx:36` |
| A29 | Medium | API work and history retrieval have no practical scaling bounds | `backend/app/api/v1/ledger.py:42` |
| A30 | Medium | Database evolution relies on incomplete startup compatibility changes | `backend/app/db/database.py:50` |
| A31 | Medium | Runtime environments, databases, and logs are tracked in Git | `.gitignore:1` |
| A32 | Medium | Test and delivery automation do not cover the important cross-application contracts | `mobile/package.json:6` |

### A01 — No authoritative settlement or balance conservation

`reconcile_transaction` persists a transaction and adjusts trust, but does not debit the sender, credit the receiver, validate recipient existence, or reserve an offline allowance. The separate `update_balance` helper is not invoked in that flow. New accounts also receive an unconditional 100,000 balance (`user_service.py:24`).

**Confirmed:** a new account with 100,000 submitted a payment of 101,000; sync returned HTTP 200 and `synced: true`, while the profile balance remained 100,000. Mobile login subsequently overwrites the device balance with that unchanged server value (`mobile/src/services/authService.js:59`), undoing local debits.

**Fix:** define a server-authoritative settlement model with explicit pending/accepted/rejected states, atomic balanced postings, sufficient-funds and recipient validation, idempotency, and reserved offline spending capacity. Keep simulated balances in an explicitly separate demo mode.

### A02 — Risk classification is being used in place of acceptance rules

Duplicate-token detection adds a risk flag, but the second transaction is still persisted. Failed signature verification also only increases a score. Every newly stored row receives `synced=True`, including suspicious/fraud classifications. A missing public key skips verification; mobile callers normally provide simulated signatures.

**Confirmed:** reusing a spent token under another transaction ID returned HTTP 200 with `DUPLICATE_TOKEN` and `synced: true`. After registering a real server-side public key, an invalid signature still returned HTTP 200 with `INVALID_SIGNATURE` and `synced: true`.

**Fix:** enforce protocol validity before acceptance. Reject/quarantine duplicate spends and failed/missing authentication independently of risk scoring, with a durable settlement decision. Use established interoperable signing/verification libraries; remove simulated signing from production flows. Add client/server canonical-payload interoperability tests.

### A03 — Untrusted P2P data changes the available balance

The receive handler checks message type, a transaction ID, and whether the transaction mentions the current user. It does not validate amount type/range, authenticate the sender, verify a signature, or check token uniqueness before `creditPendingBalance`. That function changes the same balance used to authorize outgoing payments.

**Confirmed using the actual service bodies with mocked storage/native adapters:** an unsigned incoming amount of 100 changed 1,000 to 1,100; the string `"500"` changed it to 1,000,500 through concatenation; an amount of -25 changed it to 975. These are application-logic probes, not a claim of a physical BLE exploit demonstration.

**Fix:** validate a strict incoming transaction schema and sender authentication before recording it. Keep provisional incoming value separate from spendable funds until the protocol explicitly permits its use. Deduplicate transaction IDs and token spends transactionally.

### A04 — Partner authorization credential is published to clients

`NEXT_PUBLIC_APNA_RASHI_PARTNER_TOKEN` is compiled into browser code, with a development default. `simulateApnaRashiStatusUpdate` sends it directly to the backend callback endpoint (`dashboard/app/services/api.ts:400`). The normal loan-applications UI exposes status simulation. Anyone able to read the bundle can obtain that credential; knowing an application ID is then sufficient for the callback to change its status. Changing the environment value does not make a browser-shipped secret private.

**Fix:** remove callback credentials and bank-status simulation from the public application. Keep partner callbacks server-to-server, rotate exposed credentials, and validate permitted state transitions and replay/idempotency. Put demo simulation behind an isolated demo service or appropriately authorized server endpoint.

### A05 — Financial data access is not consistently scoped

Merchant history and summary use optional authentication and ignore the returned user. Spend analysis, summaries, alerts, insights, and lender scores have no authentication dependency. `merchant_store.get_transactions` also treats any receiver as a merchant, exposing ordinary received-payment history through that route. An ordinary authenticated account can request global anomaly output (`backend/app/api/v1/ai.py:18`).

**Confirmed:** anonymous requests returned HTTP 200 for merchant history/summary and user spend/score/insights. The same user's ledger route correctly returned 401, demonstrating inconsistent protection rather than an absent auth system.

**Fix:** require authentication and resource ownership, and define explicit administrator/partner roles for broader access. Test anonymous, wrong-user, correct-user, and privileged cases for every sensitive endpoint.

### A06 — Public budget mutation

`POST /spend/budget/{user_id}` neither authenticates nor validates ownership. `monthly_limit` has no positive/finite constraint. **Confirmed:** an anonymous request set another account's FOOD budget to -1 and returned HTTP 200.

**Fix:** bind writes to the authenticated user, validate finite positive limits, and enforce uniqueness for `(user_id, category)` so concurrent updates cannot create duplicates.

### A07 — Demo data affects real financial views and lender inputs

Startup seeding defaults to enabled. The separate authenticated `/spend/seed-demo/{user_id}` route ignores that setting and can add arbitrary simulated incoming/outgoing history repeatedly. Scoring and merchant summaries query the same transaction table without excluding demo rows. Seeded records also use different classification strings from reconciliation.

**Confirmed:** with `DEMO_SEED_ENABLED=false`, requesting five seeded transactions still returned `created_count: 5`.

**Fix:** isolate demo accounts/data and disable all seed endpoints outside that mode. Do not let synthetic history influence lender decisions. Remove unconditional signup funding from a production ledger.

### A08 — Anyone can repeatedly invalidate a recovery in progress

Recovery initiation is intentionally public, but it immediately expires every pending request for the supplied user. **Confirmed:** starting another anonymous request changed the existing request to `expired` before creating its replacement. This permits repeated interruption of legitimate guardian approvals.

**Fix:** avoid destructive replacement merely from an unauthenticated initiation request. Add a recovery challenge, throttling, explicit cancellation rules, and a stable request/approval lifecycle.

### A09 — Recovery approval does not recover application access

Approval only replaces `User.public_key`, if a key was supplied. Login still requires the old username/password; there is no recovery completion exchange that establishes a new session or resets credentials. Keyless requests can reach `approved` while changing nothing. Recovery also does not revoke existing access/refresh sessions.

**Confirmed:** a request with no replacement key reached `approved` after its configured quorum. The API only returned recovery status.

**Fix:** implement a claimant-bound recovery completion flow, validate replacement credentials/key material, issue a usable recovered session, and invalidate previous sessions according to the recovery policy. Expired requests should be consistently represented as expired even without an approval attempt.

### A10 — Guardian UI replaces the set when it appears to add a guardian

The UI calls `registerGuardians([newGuardianId])`. The backend revokes every existing guardian and creates the supplied set. The effective recovery threshold is `min(3, len(guardians))`, so adding one person through the UI leaves a one-person quorum despite advertising a 3-of-5 model. Duplicate guardian identifiers are also not rejected.

**Fix:** make add/remove/set operations explicit, preserve the full intended set, deduplicate IDs, and enforce a clearly communicated minimum quorum. Enforce unique approvals in the database and make approval updates safe under concurrent requests.

### A11 — Mobile persistence can lose transactions or leave an unmatched debit

`saveTransaction` reads an array, appends, and rewrites the whole array without a lock/transaction. Other update functions use the same pattern. Send/scan debit balance before saving the ledger entry, and receive handling saves the entry before crediting balance; a failure between operations leaves inconsistent state.

**Confirmed:** two concurrent `saveTransaction` calls persisted only one row.

**Fix:** use transactional local persistence, ideally SQLite, for ledger entries, deduplication, balance changes, and outbox state. Serialize mutations and define crash/retry behavior before relying on concurrent BLE and UI activity.

### A12 — Legacy migration leaks data between accounts

If an account-scoped key is absent, `readWithLegacyFallback` copies the shared legacy key into that account without an ownership check or one-time migration marker. The legacy key remains available for the next account.

**Confirmed:** after user A accessed legacy history, user B received the same history under B's scoped key.

**Fix:** migrate only when ownership can be established, record completion, and remove/quarantine the old shared record. Scope all account data consistently and test switching accounts.

### A13 — Offline-first access fails after an application restart

Splash always navigates to Login. Login performs a network request before opening Main, without restoring an already authorized local session. An existing user who restarts the app during an outage cannot reach the offline wallet. Mobile sync also reads only the current access token; unlike the dashboard, it has no refresh flow after token expiry.

**Fix:** restore the account locally, add an appropriate local unlock/session policy, and refresh server credentials when connectivity returns. Preserve offline ledger access while expired online credentials await refresh.

### A14 — Gossip schema mismatch breaks redundancy

Backend `GossipPayload.payload` is a string containing JSON. Mobile gossip sends an object; dashboard `GossipSubmitPayload` also declares/sends an object. **Confirmed:** the client-shaped request returned HTTP 422 with `string_type` on `body.payload`.

Even with serialization corrected, mobile sends only amount, receiver, timestamp, and limited metadata. Sender identity, token ID, and signature needed for a complete verifiable transaction are missing. Reconstruction returns stored data without settling it. The public gossip store accepts arbitrary claimed source peers, and selects the earliest copy without authenticity checks.

**Fix:** share one typed complete transaction envelope across all clients, authenticate its contents, store sufficient reconstruction data, and define the path from validated reconstruction to reconciliation. Add request/response contract tests and storage/retention limits.

### A15 — Recipient-held offline receipts cannot be reconciled through sync

Mobile sync filters to transactions where the current user is the sender. Backend sync independently enforces sender ownership. Received transactions are only forwarded to gossip, which is not a settlement path. A receiver cannot finalize a receipt if the sender never returns online. Received rows remain pending locally, and a receiver-only sync may announce success with zero results.

**Fix:** distinguish a signed payment's sender from its authorized uploader/relay, validate that envelope, and support recipient/relay submission under explicit rules. Return receipt-specific settlement states to both parties.

### A16 — Send success does not establish that the payee received payment

The handle-based send flow debits locally, calls gossip/P2P best effort, and displays `Sent` regardless of returned delivery counts. It never calls online sync. The offline readiness check only proves that some peer is connected, not that the intended payee received the transaction. QR online sync also does not persist the successful sync result to the saved local row.

**Fix:** define visible queued/delivered/accepted/settled states, retain a reliable outbox, require a payee receipt for delivery claims, and persist online sync results. Protect the send operation against repeated taps before the async balance lookup completes.

### A17 — BLE messages exceeding a frame cannot be decoded

The sender splits JSON into chunks, while the receiver applies `JSON.parse` to each incoming notification independently. There is no message ID/sequence/length framing or assembly buffer. Character slicing is also inconsistent with the byte-length measurement for non-ASCII data, and the chunk size is not negotiated against the actual BLE MTU.

**Confirmed at the service layer:** a two-chunk payment-shaped payload produced two non-parseable JSON fragments.

**Fix:** implement bounded transport framing/reassembly with message IDs, ordering, expiry, and MTU-aware byte chunks; test long notes, multibyte text, packet loss, duplication, and reconnects on real devices.

### A18 — The peripheral write path lacks a receiver callback

Android's `onCharacteristicWriteRequest` updates a characteristic and creates a map, but does not emit that data to JavaScript. The iOS implementation also updates the characteristic without forwarding the transaction to the JS handler. JS listens to remote characteristic notifications; its catch says it will poll, but no polling implementation follows.

**Confidence:** confirmed source-level integration gap in the central-to-peripheral write path; physical two-device behavior was not tested. A separate notification path exists, so this is not a claim that every BLE transport path is necessarily broken.

**Fix:** wire peripheral writes through an explicit native event into the common receive handler, with tested permissions, subscription handling, backpressure, and cleanup. Verify the actual installed native module and a two-device development build.

### A19 — The PrahariPay ID work is incomplete

The new `ppay.py` router is neither imported nor mounted by `main.py`. It accesses `User.ppay_id`, which is absent from the ORM model. The tested `/auth/set-ppay-id` endpoint is absent. A different, existing `/auth/resolve-ppay/{id}` endpoint resolves usernames and is what the mobile client currently calls.

**Confirmed:** five backend test failures return 404 for the new routes. Some unknown-handle tests pass because a missing route also returns 404; that does not validate handle lookup. These files were already untracked before the audit, so this is unfinished working-tree functionality, not attributed as a regression in the committed baseline.

**Fix:** choose one handle contract, implement the schema/migration and uniqueness/normalization rules, mount the router, and align both clients and tests. Reuse the corrected settlement service rather than adding another record-only transfer path.

### A20 — Unsafe and misleading runtime configuration

Settings accept known development values when secrets are absent, enable startup demo seeding by default, and hardcode token lifetimes rather than reading the documented variables. The documented `.env` copy step does not make plain `uvicorn app.main:app` load it: application startup contains no dotenv/settings-file loader, and the deployment command does not specify an env file. Externally supplied deployment environment variables do work. CORS allows every origin and all methods/headers with credentials enabled.

**Fix:** use validated environment settings, explicitly load local env files, fail startup when production secrets are missing/defaulted, disable demo features by default, and configure allowed frontend origins. Add startup configuration tests without printing secrets.

### A21 — Known vulnerable dependencies and SDK drift

The audit found affected dependencies in all three applications. Dashboard pins Next.js 16.1.6. The live GitHub advisory lists versions below 16.3.3 in the 16.x line as affected by a Windows-hosted server issue; that is a server deployment concern, not proof against the configured static Netlify export. [Next.js advisory](https://github.com/advisories/GHSA-p293-qw3h-jr36).

Both JavaScript dependency trees include affected `cross-spawn` entries; the advisory applies to untrusted arguments passed to batch commands on Windows. [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m).

Mobile also has an affected direct Axios dependency. Local Python scan results include `certifi`, `ecdsa`, `pyasn1`, and `python-jose`; assess reachability and supported fixes using the saved scanner output. Python requirements are otherwise unpinned, so a reinstall need not reproduce the environment tested here.

Expo compatibility expects patch updates for `expo`, `expo-constants`, `expo-crypto`, `expo-dev-client`, and `expo-notifications`. Those patch-alignment suggestions are separate from the larger SDK upgrades proposed by `npm audit`.

**Fix:** perform deliberate dependency upgrades with a Python lock and SDK-compatible mobile versions. Re-run advisory scans, tests, dashboard build, and native builds. Do not apply an automatic forced major Expo upgrade as an unreviewed cleanup step.

### Medium-priority correctness and delivery work

- **A22 — Date-dependent confidence score.** The 180-day filter and six calendar-month buckets disagree near month boundaries. On this audit date, the latest sample payment is in December while the current January bucket is empty; an included July payment can fall outside the income buckets. Totals and income variance then describe different periods. The existing excellent-band test returned `Good`. Use one period definition and freeze time in tests across month/year boundaries. Source: `spend_analyzer.py:217,266`.
- **A23 — Partial sync batches.** Ownership is checked inside the processing loop, while reconciliation commits each transaction. Confirmed: a two-row request returned 403 on row two, but row one was already committed. Validate the entire batch first and choose atomic-batch or explicit per-item outcomes. Also compare immutable payment contents on transaction-ID retries. Source: `sync.py:40`, `reconciliation.py:135,199`.
- **A24 — P2P lifecycle state.** Logout stops the service but never resets `App`'s `p2pInitializedRef`; the navigation callback can skip initialization for a subsequent login. The ref is also set true even when initialization fails or returns unsupported. Drive lifecycle state from actual service status and current account, and test logout/login and permission-denial retries. Source: `mobile/App.js:78,113`, `SettingsScreen.js:43`.
- **A25 — Monetary representation/validation.** Amounts, balances, and limits use binary floats. The schema accepts the string `"Infinity"` as a positive amount; confirmed with the actual Pydantic model. Reject non-finite values and invalid precision/ranges; use integer minor units or fixed-precision decimals consistently. Source: `models/transaction.py:16`, `db/models.py:34,50`.
- **A26 — Dashboard auth/session behavior.** There is no shared authenticated route gate; multiple pages fall back to `merchant_001` when no session exists. Login writes localStorage directly instead of calling `storeSession`, so the mounted notification provider does not receive the same-tab auth-change event. Browser storage events do not notify the writing tab; focus/refresh can later hide the problem. Centralize session state, gate routes, show authentication errors explicitly, and test login-to-SSE startup. Source: `dashboard/app/template.tsx:5`, `login/page.tsx:35`, `components/NotificationProvider.tsx:58`.
- **A27 — Responsive navigation/accessibility.** The only navigation is `hidden md:flex`, with no mobile menu. Login labels lack `htmlFor`/matching input IDs, the merchant toggle has no accessible name/state, and modal focus management is incomplete. Add mobile navigation, semantic control states, associated labels, keyboard/dialog behavior, and reduced-motion support. The automated check's two focus-outline errors were **not accepted as confirmed defects**, because those same inputs already supply focus rings; contrast/keyboard behavior still needs browser validation. Source: `components/Sidebar.tsx:22`, `login/page.tsx:89,133`, `globals.css:84`.
- **A28 — Protection claims exceed behavior.** QR generation advertises cryptographic signing but writes a constant placeholder hash. Recovery approval asks for a PIN but does not send or validate it. Security toggles largely change component state only. Guardian strength and several trust indicators are hardcoded; the settings trust score also mixes a 0–1 backend score with percentage-scale values. Make claims reflect actual enforcement, persist/wire meaningful controls, and label demo information. Source: `generate-qr/page.tsx:36,107`, `recovery/page.tsx:53`, `guardians/page.tsx:107`, `settings/page.tsx:64`, `mobile/src/screens/SettingsScreen.js:75`.
- **A29 — Scaling and availability.** Ledger/merchant history use unbounded `.all()`; the dashboard repeatedly polls entire history. Async API functions perform synchronous ORM work, password hashing, and graph calculations, blocking their event loop under load. Sync batch size and public gossip storage are unbounded; there is no application-level throttling. SSE is process-local, so notifications do not cross workers/replicas. Add limits, cursor pagination, appropriate execution offloading, retention/throttling, and a shared event broker before scaling. Sources: `ledger.py:42`, `merchant_store.py:18`, `auth.py:36`, `core/ai.py:103`, `services/event_bus.py:16`.
- **A30 — Migration/data constraints.** Startup `create_all` plus a few SQLite-only ALTERs cannot reliably evolve PostgreSQL or existing account/handle schemas. Financial records mostly lack foreign keys; guardians, budgets, and approvals lack necessary uniqueness constraints. Adopt versioned migrations and explicit relational/check constraints, then test a real PostgreSQL upgrade and restore. Source: `db/database.py:40,50`, `db/models.py`.
- **A31 — Repository hygiene.** Git tracks 2,376 files inside `backend/venv`, plus `backend/.env`, SQLite databases, and application/Expo logs. Current ignore rules do not remove already tracked files and omit several local artifacts. Audit logs/DBs can contain account information even if the tracked env currently uses development defaults. Remove runtime artifacts from tracking without deleting the developer's local copies, expand ignore rules, and keep sanitized fixtures separately. No real third-party credential leak is asserted from this inspection. Evidence: `git ls-files`, `.gitignore`.
- **A32 — Verification/automation gaps.** No tracked CI workflow was found. Dashboard lacks a test script; mobile has a Jest-style test file without a configured test command or Jest dependency. Several mobile tests check locally recreated validation logic rather than the actual receive handler. Backend tests miss cross-client gossip schemas, settlement invariants, receiver submission, and the exposed financial endpoints. Keep the current 6 failures visible; add meaningful integration/contract tests and required CI checks. `scripts/check_env.py` only prints success, so it does not validate the environment. Source: `mobile/package.json:6`, `mobile/src/services/__tests__/p2pService.test.js:84`, `scripts/check_env.py:1`.

## Architecture and feature coverage

| Area | Current implementation | Main gap |
|---|---|---|
| Account/auth | Password login, access/refresh tokens, hashed passwords | Recovery completion, revocation, local offline session, consistent ownership |
| Ledger/sync | Durable records, risk flags, transaction-ID retry lookup | Actual settlement, enforced spend rules, durable per-party outcomes |
| Spend/lender scoring | Rules and statistical summaries; synthetic evaluation harness | Data authenticity, access control, date consistency, real outcome validation |
| Guardian recovery | Guardian records, expiry field, approvals, key replacement | Safe initiation, usable recovered access, stable quorum and concurrent approvals |
| Gossip | Backend copy storage and reconstruction reads | Client schema alignment, complete authenticated envelopes, settlement path |
| BLE/P2P | Central/peripheral integration and best-effort messaging | Verified ingress, framing/ACKs, peer-specific delivery, physical validation |
| Merchant dashboard | Buildable static Next.js application with live API calls and SSE hook | Auth boundary, session synchronization, truthful controls, mobile navigation |
| Mobile | Local ledger, QR flow, handle resolution, manual sync | Transactional storage, offline reopening, authenticated receipts, consistent settlement |
| Deployment | Railway start configuration and Netlify static export | Reproducible dependency set, validated environment, versioned DB migrations, CI |

The existing AI layer is rule-based/statistical and the evaluation harness uses synthetic data. That is a reasonable prototype implementation, but synthetic classifier results do not establish payment safety, lender calibration, or physical mesh reliability. The README and development guide also disagree with current auth requirements and contain a stale backend start command; update them alongside the chosen contracts.

## Recommended repair order

1. **Contain the exposed boundaries:** A04–A08 and A20. Remove public partner credentials and unrestricted financial reads/writes, isolate demo endpoints, validate configuration.
2. **Specify and implement payment settlement:** A01–A03, A11, A15, A23, A25. Define balance conservation, token ownership/use, sender authentication, provisional value, durable statuses, atomic persistence, and retry rules. Establish integration tests for those invariants.
3. **Make recovery and offline access usable:** A09–A13 and A24. Finish recovery completion, preserve guardian sets/quorum, restore local sessions, and cleanly switch accounts.
4. **Repair the transport contracts:** A14, A16–A19. Share schemas, complete handle work, implement real delivery states and native BLE framing/ingress, then run a two-device outage/reconnect exercise.
5. **Stabilize dependencies and delivery:** A21–A22, A29–A32. Upgrade deliberately, lock Python dependencies, add migrations/CI, and fix the six known failures.
6. **Finish product behavior and UI:** A26–A28. Add mobile navigation/accessibility and replace decorative safety claims with tested behavior.

These are ordered work packages, not effort estimates. Settlement rules and the intended demo-versus-production boundary should be settled before committing to implementation dates.

## Reproducing the recorded checks

From the repository root on this Windows workspace:

```powershell
# Isolated backend/API behavior probes; temporary DB only.
& backend\.venv312\Scripts\python.exe docs\audit\probe_backend.py

# Actual JS service bodies with mock platform/storage adapters.
node docs\audit\probe_mobile.cjs

# npm advisory scans and dashboard lint; saves results under docs/audit.
& backend\.venv312\Scripts\python.exe docs\audit\collect_checks.py

# Dashboard production build in a separate directory on the project drive.
& backend\.venv312\Scripts\python.exe docs\audit\collect_checks.py build
```

The full backend suite was run from `backend/` with `DATABASE_URL` pointing to temporary SQLite and `DEMO_SEED_ENABLED=false`. Keep this isolation when re-running: the existing TestClient lifespan calls global database initialization even though individual test sessions are overridden. [Recorded commands and failure names](audit/validation-summary.json).

Limitations: no production endpoint testing, no production DB writes, no physical BLE exercise or native Android/iOS build, no load test or real PostgreSQL migration exercise, and no full browser accessibility assessment. Findings marked source-level still require appropriate runtime/device validation during repair. Dependency recommendations reflect the live scans taken for this audit and can change.
