# PrahariPay: An AI-Assisted, Offline-First Guardian Payment Protocol for Low-Connectivity Environments

**Authors:** _[Your Name(s) here]_
**Affiliation:** _[Your College / Department here]_
**System version described:** Backend `0.2.0` (rule-based AI engine)
**Corpus analysed:** FastAPI backend (30 Python modules), React Native/Expo mobile client (25 JS services/screens), Next.js dashboard (28 TS/TSX modules), and **93 automated tests across 8 suites**.
**Date:** 2026-07-10

> **Provenance & honesty statement.** This paper was reconstructed by reading the PrahariPay
> source repository directly (`backend/`, `mobile/`, `dashboard/`, `docs/`) together with the
> project documentation. **Every numeric parameter** (weights, thresholds, quorum sizes, score
> bands, time windows) is quoted from source — file references are given inline. Behaviour is
> corroborated by the test suite, from which we cite concrete worked examples. Claims that the
> code does **not yet** substantiate are labelled **[PROPOSED EVALUATION]**; author-supplied
> inferences are labelled **[ASSUMPTION]**; and places where the implementation is weaker than the
> project's marketing (e.g. client-side signatures) are called out as **[LIMITATION]** rather than
> repeated as fact. This is deliberate: a security paper that overstates its guarantees is worse
> than one that scopes them precisely.

---

## Abstract

Real-time digital payment systems such as the Unified Payments Interface (UPI), card networks, and
custodial wallets are *online-synchronous*: every transaction requires a live round-trip to a
central switch and both counterparties' banks. Connectivity is therefore an implicit precondition
for payment, and it fails routinely — in rural areas, underground transit, disaster zones, and
during administrative internet shutdowns. **PrahariPay** ("Prahari" = *guardian*) is an
offline-first payment protocol that decouples *transacting* from *connectivity*. Payments are
signed and appended to an append-only on-device ledger, propagated opportunistically to nearby
devices over a Bluetooth Low Energy (BLE) gossip mesh with bounded relay, and reconciled later by a
server-side **AI Reconciliation Engine**. Rather than resolving offline conflicts by untrusted
last-writer-wins timestamps, the engine computes a composite **risk score `r ∈ [0,1]`** from seven
weighted heuristics and maps it to a four-band classification `{Valid, Likely Honest Conflict,
Suspicious, Likely Fraud}`, while feeding a per-user **trust score** control loop. Three further
subsystems are analysed: (i) a **graph anomaly detector** for collusion, circular laundering loops,
and burst abuse over a rolling window; (ii) an **AI Spend Analyzer** that categorises transactions
and emits eight classes of behavioural insight; and (iii) a **Guardian social-recovery** scheme
(*k*-of-*n* quorum, default 3-of-5, 48 h expiry) plus a transaction-derived **confidence score**
`s ∈ [300,900]` that turns thin-file payment history into a lender-facing credit signal wired to an
opt-in loan flow. We give the architecture, the data model, the exact scoring mathematics, a
security analysis grounded in three fixed in-code vulnerabilities (unauthenticated sync, IDOR on
the ledger, cross-user injection), and a reproducible evaluation plan. **[PROPOSED EVALUATION]** —
end-to-end quantitative metrics (double-spend catch rate, mesh delivery ratio, classifier
precision/recall) remain to be collected; §10 specifies how.

**Keywords —** offline payments, double-spending, gossip protocol, delay-tolerant networking, BLE
mesh, social recovery, threshold cryptography, behavioural fraud detection, risk scoring, credit
scoring, financial inclusion.

---

## Notation

| Symbol | Meaning |
|--------|---------|
| `t` | a candidate transaction under reconciliation |
| `u`, `pk` | transaction sender and their stored ECDSA public key |
| `fᵢ(t) ∈ {0,1}` | indicator that risk factor `i` fired for `t` |
| `wᵢ` | weight of factor `i` (Appendix B) |
| `r(t) = min(Σ wᵢ·fᵢ, 1.0)` | composite risk score, `∈ [0,1]` |
| `s ∈ [300,900]` | lender-facing confidence score |
| `k`-of-`n` | recovery quorum: `k` approvals from `n` guardians |
| `G = (V,E)` | recent-window transaction graph (nodes = users, edges = payments) |
| `Δ` | max out-degree in `G`; `d` = max DFS depth (=4) |
| `TTL` | BLE relay hop budget (client `relay_ttl=3`; server `MAX_GOSSIP_HOPS=5`) |
| CoV | coefficient of variation, `pstdev/mean` (income stability) |

---

## 1. Introduction

### 1.1 The connectivity single-point-of-failure

The Indian payments stack processes billions of UPI transactions per month, but each one is a
*synchronous* three-party handshake: payer PSP → NPCI switch → payee PSP, all online, all within
seconds. This design is superb when the network exists and useless when it does not. PrahariPay
targets four recurring loss-of-connectivity regimes (`MASTER_DOCUMENTATION.md §2`):

1. **Rural / low-infrastructure regions** — intermittent 2G or no data coverage.
2. **Underground / RF-shielded spaces** — metro tunnels, basements, multi-storey car parks.
3. **Disaster zones** — floods, cyclones, earthquakes where cell towers are down for days.
4. **Deliberate outages** — government-mandated internet shutdowns during civil events.

### 1.2 Problem decomposition

We frame four coupled problems the system is engineered against:

| ID | Problem | Consequence if unsolved |
|----|---------|--------------------------|
| **P1** | Connectivity is a hard dependency | No network ⇒ no payment at all |
| **P2** | Offline double-spending | A payer spends one token to two payees before either syncs |
| **P3** | Catastrophic key/device loss | Lost device or seed phrase ⇒ irreversible loss of funds |
| **P4** | Financial blindness | No real-time on-device insight; thin-file users are invisible to lenders |

### 1.3 Contributions

1. An **offline-first transaction model** — per-device append-only ledger, UUID token accounting,
   and per-user `offline_credit_limit` (default ₹2 000) that bounds worst-case offline exposure
   (addresses P1, P2).
2. A **two-tier gossip redundancy layer** — a client BLE mesh (`react-native-ble-plx` +
   `react-native-ble-peripheral`) with hop-bounded relay, plus a server gossip store able to
   **reconstruct** a lost transaction from peer copies (P1, P2).
3. A **rule-based AI Reconciliation Engine** replacing last-writer-wins with a 7-factor additive
   risk model, a 4-band classifier, and a signed **trust-score feedback loop** (P2).
4. A **graph anomaly detector** — reciprocal-pair collusion, depth-bounded circular-loop DFS, and
   frequency-based burst abuse (P2).
5. A **Guardian social-recovery** protocol — configurable quorum, per-guardian de-duplicated
   approvals, request expiry, atomic public-key rotation on quorum (P3).
6. An **AI Spend Analyzer** (8 insight classes) and a **confidence/credit engine** (300–900) that
   monetises payment history through an authenticated bank-partner loan flow (P4).
7. A **reproducibility artefact**: 93 tests encoding the exact expected behaviour of every
   subsystem above, which we reuse as the scaffold for the evaluation plan (§10).

### 1.4 Design thesis

> PrahariPay is **optimistically available**: the device *never* blocks the user on the network.
> Correctness is enforced **eventually and analytically** at the server. This is a conscious
> position on the CAP spectrum — availability and partition-tolerance now, consistency later — and
> the AI reconciliation layer is precisely the mechanism that makes "consistency later" safe.

---

## 2. Related Work / Background

### 2.1 Comparative positioning

| Dimension | UPI / IMPS | Card rails | Custodial wallet | Public blockchain | **PrahariPay** |
|---|---|---|---|---|---|
| Transact with **zero** connectivity | ✗ | ✗ | ✗ | ✗ (needs peers/nodes) | **✓** (local ledger + BLE mesh) |
| Double-spend control | central switch (online) | issuer auth (online) | central DB | global consensus | **deferred**: used-token registry + risk AI at sync |
| Conflict resolution primitive | none (synchronous) | none | none | longest-chain / finality | **analytical risk score** (untrusted clocks) |
| Key-loss recovery | bank KYC | card reissue | provider reset | seed phrase (unrecoverable) | **guardian quorum**, no seed |
| Behavioural intelligence | app-level, online | statement-level | varies | ✗ | **on-device + server**, 8 insight classes |
| Credit for thin-file users | external bureau | external bureau | ✗ | ✗ | **built-in 300–900 confidence score** |
| Trust model | bank-mediated | issuer/acquirer | provider | trustless | **trust-then-verify + web-of-trust** |

### 2.2 Intellectual lineage

PrahariPay is closer to **offline digital cash** and **delay-tolerant networking (DTN)** than to
UPI. Four ideas are inherited and recombined:

- **Used-token registry** for double-spend detection — the offline e-cash tradition
  (Chaum 1982; Chaum–Fiat–Naor 1988). PrahariPay's `used_tokens` table with a `UNIQUE` constraint
  is the modern SQL analogue of the "deposit-time double-spender detection" property.
- **Epidemic / anti-entropy propagation** (Demers et al. 1987) and **store-carry-forward** DTN
  routing (Fall 2003; Vahdat–Becker 2000) — realised here as a BLE mesh with `relay_ttl` and a
  server gossip hub.
- **Threshold / quorum recovery** (Shamir 1979) and guardian-based smart-contract wallet recovery
  — realised as a *k*-of-*n* approval workflow rather than literal secret-sharing (a deliberate
  simplification; see §7.4).
- **Behavioural fraud analytics** (Phua et al. 2010; West–Bhattacharya 2016) — realised as an
  explainable weighted-rule scorer with a documented ML upgrade path.

The **distinguishing design choice** is that conflict resolution is *analytical* (a risk model),
not *positional* (timestamp ordering), because in a disconnected setting device clocks are
adversary-controlled and cannot be trusted to order events.

---

## 3. System Design / Architecture

### 3.1 Layered component diagram

> Renderable vector versions of every diagram in this paper live in
> `docs/figures/` (Mermaid `.mmd` + Graphviz `.dot` + a matplotlib plotter); see
> `docs/figures/README.md`. The ASCII diagrams below are inline placeholders.

```
┌────────────────────────────────────────────────────────────────────────────────────┐
│                            MOBILE CLIENT (React Native / Expo)                        │
│                                                                                       │
│  ┌────────────┐   ┌───────────────┐   ┌──────────────────┐   ┌───────────────────┐  │
│  │ Offline    │   │ Local Ledger  │   │ BLE P2P Mesh      │   │ Guardian /        │  │
│  │ Pay Engine │──▶│ ledgerService │──▶│ p2pService.js     │   │ Recovery Client   │  │
│  │ sign+debit │   │ AsyncStorage  │   │ central+peripheral│   │                   │  │
│  │ crypto.js  │   │ append-only   │   │ relay_ttl=3, 512B │   │                   │  │
│  └────────────┘   └───────┬───────┘   └────────┬─────────┘   └───────────────────┘  │
│                           │                    │                                      │
│                   ┌───────▼────────┐   ┌───────▼────────┐   ┌───────────────────┐   │
│                   │ On-device      │   │ Smart Sync     │   │ Insights / Spend  │   │
│                   │ Spend Analyzer │   │ syncService.js │   │ Screen (charts)   │   │
│                   └────────────────┘   └───────┬────────┘   └───────────────────┘   │
└──────────────────────────────────────────────┼──────────────────────────────────────┘
                                                │  HTTPS · JWT(HS256) · owner-checked
                                                ▼
┌────────────────────────────────────────────────────────────────────────────────────┐
│                            BACKEND (FastAPI / Uvicorn ASGI)                           │
│                                                                                       │
│  POST /api/v1/sync  ──▶  ┌──────────────────────────────────────────────────────┐   │
│  (JWT required,          │        AI RECONCILIATION ENGINE  reconciliation.py    │   │
│   sender==caller)        │  f1 dup-token(+.50) f2 high-amt(+.20) f3 burst(+.25)  │   │
│                          │  f4 velocity(+.20)  f5 no-propagation(+.10)           │   │
│                          │  f6 circular(+.20)  f7 bad-ECDSA-sig(+.30)            │   │
│                          │  r = min(Σ,1.0) → classify(r) → Δtrust → persist      │   │
│                          └───────────────────────┬──────────────────────────────┘   │
│                                                   │  writes TransactionRecord,       │
│                                                   │  UsedToken (UNIQUE), category    │
│  ┌───────────────┐   ┌──────────────────┐   ┌─────▼─────────┐   ┌────────────────┐  │
│  │ Anomaly Engine│   │ Spend Analyzer   │   │ Guardian Mgr  │   │ Gossip Store & │  │
│  │ core/ai.py    │   │ spend_analyzer.py│   │ 3-of-5 quorum │   │ Reconstruction │  │
│  │ collusion /   │   │ categorize,      │   │ 48h expiry    │   │ hops≤5         │  │
│  │ circular DFS/ │   │ summary, alerts, │   │ key rotation  │   └────────────────┘  │
│  │ burst abuse   │   │ 8 AI insights,   │   └───────────────┘                       │
│  └───────────────┘   │ confidence→Loans │        SQLite (dev) / PostgreSQL (prod)   │
│                      └────────┬─────────┘        via SQLAlchemy ORM                   │
└───────────────────────────────┼──────────────────────────────────────────────────────┘
                                 │  event_bus.publish() → per-user asyncio.Queue(64)
                                 ▼  Server-Sent Events, 15s heartbeat
┌────────────────────────────────────────────────────────────────────────────────────┐
│                        DASHBOARD (Next.js 16 / React 19 / Tailwind 4)                 │
│  useTransactionStream(SSE) · RiskBadge · AIInsightsFeed · ConfidenceScoreCard ·      │
│  ApnaRashiLoanDrawer · /spend-analyzer · guardians · recovery · network · tx feed    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 The five resilience layers (defence in depth)

| Layer | Where | Mechanism | Failure it survives |
|-------|-------|-----------|---------------------|
| L1 Local ledger | device | sign + append-first; optimistic debit | no network (P1) |
| L2 Gossip redundancy | device ↔ device ↔ server | BLE relay (TTL 3) + server gossip store | device destroyed pre-sync (P1/P2) |
| L3 AI reconciliation | server | 7-factor risk score + classify + token registry | offline double-spend (P2) |
| L4 Anomaly detection | server | graph collusion/loop/burst over 24 h | coordinated fraud rings (P2) |
| L5 Social recovery | server + guardians | 3-of-5 quorum, key rotation | key/device loss (P3) |

### 3.3 End-to-end sequence (offline pay → mesh → deferred reconciliation)

```
 PAYER (offline)                     PAYEE (offline)              SERVER (later, online)
 ───────────────                     ───────────────             ─────────────────────
 1 build tx{id, token_id, amt, ts}
 2 sig = sign(tx, privKey)           ── BLE advert PPAY_<uid> ──▶
 3 append→local ledger; debit bal    4 scan→connect→read TX char
 5 broadcast(tx), relay_ttl=3   ────▶ 6 type/version/relevance check
                                      7 dedup by transaction_id
                                      8 credit *pending* P2P balance
                                      9 append→local ledger (synced=false)
                                     10 if not addressed to me & ttl>0:
                                        relay_ttl-- ; re-broadcast to peers
          … connectivity returns for either party …
11 POST /sync [tx], JWT ───────────────────────────────────────▶ 12 auth: sender_id==caller? else 403
                                                                 13 reconcile_transaction(tx):
                                                                    r=0
                                                                    +.50 if token∈used_tokens
                                                                    +.20 if amt>5000
                                                                    +.25 if ≥5 tx/300s (sender)
                                                                    +.20 if Σamt/3600s>50000
                                                                    +.10 if propagated_to_peers==0
                                                                    +.20 if ∃ reverse edge (circular)
                                                                    +.30 if ECDSA verify fails
                                                                    r=min(r,1.0); class=classify(r)
                                                                 14 persist tx; INSERT used_token
                                                                    (UNIQUE guards double-spend)
                                                                 15 category=categorize(tx)
                                                                 16 Δtrust(sender, class)
                                                                 17 event_bus.publish(sender/receiver)
18 mark local tx.synced=true ◀──────────────────────────────────  19 return {r, class, flags}
                                                                 20 SSE push → dashboard RiskBadge
```

---

## 4. Implementation Details

### 4.1 Technology stack (evidence-linked)

| Tier | Components | Source |
|------|-----------|--------|
| Mobile | Expo RN; AsyncStorage ledger; `react-native-ble-plx` (central) + `react-native-ble-peripheral` (peripheral); `expo-crypto`; axios with dev-fallback base URLs | `mobile/src/services/*` |
| Backend | FastAPI + Uvicorn (ASGI, `lifespan` DB init); SQLAlchemy ORM; Pydantic v2 models; `python-jose` JWT HS256; `passlib[bcrypt]`; `cryptography` ECDSA **SECP256R1 / P-256** | `backend/app/*` |
| Persistence | SQLite (`praharipay.db`, dev) / PostgreSQL (prod) via a single `DATABASE_URL` | `core/config.py` |
| Realtime | in-process `event_bus` pub/sub → SSE (`text/event-stream`, `X-Accel-Buffering: no`, 15 s heartbeat) | `services/event_bus.py`, `api/v1/events.py` |
| Dashboard | Next.js 16 / React 19 / Tailwind v4 / Recharts; SSE client hook | `dashboard/app/*` |

### 4.2 Canonical data model (`db/models.py`)

Ten tables. `⚿` = unique/indexed; defaults in parentheses.

| Table | Salient columns | Role |
|-------|-----------------|------|
| `users` | `id`(uuid) ⚿, `username`⚿, `hashed_password`(bcrypt), `public_key`(PEM), `balance`(100000), `offline_credit_limit`(2000), `trust_score`(1.0), `is_merchant`(F) | identity · funds · reputation |
| `transactions` | `transaction_id`⚿, `sender_id`⚿, `receiver_id`⚿, `merchant_id`, `amount`, `timestamp`⚿, `token_id`⚿, `signature`, `propagated_to_peers`(0), `synced`(F), `risk_score`, `classification`, `risk_flags`(JSON), `category`⚿ | ledger + AI outputs |
| `used_tokens` | `token_id`⚿(UNIQUE), `transaction_id` | **double-spend backstop** |
| `budget_thresholds` | `user_id`⚿, `category`, `monthly_limit`, `alert_enabled`(T) | analyzer budgets |
| `spend_snapshots` | `period_type`, `period_start`, `category`, `total_amount` | pre-aggregated spend cache |
| `guardians` | `user_id`⚿, `guardian_id`⚿, `guardian_name`, `status`(active) | web of trust |
| `recovery_requests` | `id`⚿, `status`(pending), `approvals`(0), `required_approvals`(3), `new_public_key`, `expires_at` | recovery FSM |
| `recovery_approvals` | `recovery_id`(FK)⚿, `guardian_id` | per-guardian approval (dedup) |
| `gossip_messages` | `message_id`⚿(UNIQUE), `transaction_id`⚿, `source_peer_id`, `payload`(JSON), `hops`(0) | redundancy + reconstruction |
| `loan_applications` | `id`⚿, `partner`⚿, `requested_amount`, `confidence_score`, `confidence_band`, `status`(PENDING_BANK) | lending |

**Idempotency & the double-spend backstop.** `reconcile_transaction()` first checks for an
existing `transaction_id`; a re-sync of the *same* transaction returns the stored verdict without
re-applying side effects (test `test_sync_duplicate_transaction_id_is_idempotent`). A *different*
transaction reusing a spent `token_id` trips `DUPLICATE_TOKEN` (+0.50); even under a race, the
`UNIQUE(used_tokens.token_id)` constraint raises `IntegrityError`, which is caught, rolled back,
and resolved to the already-stored record. Two independent mechanisms therefore guard P2 —
application-level detection and a database-level hard constraint.

**Entity-relationship view.** The schema centres on `users` and `transactions`; the AI, recovery,
gossip, and lending subsystems hang off them.

```
                         ┌─────────────┐
                         │    users    │  balance, offline_credit_limit,
                         │ id (PK,uuid)│  trust_score, public_key, is_merchant
                         └──────┬──────┘
        sender_id / receiver_id │ 1                    1 │ user_id
             ┌──────────────────┼───────────────┐        │
           N │                N │             1 │ N      │ N
   ┌─────────▼────────┐  ┌──────▼───────┐  ┌─────▼──────┐ │  ┌──────────────────┐
   │  transactions    │  │  guardians   │  │ budget_    │ │  │ loan_applications│
   │ transaction_id ⚿ │  │ user_id      │  │ thresholds │ │  │ confidence_score │
   │ token_id ────────┼┐ │ guardian_id──┼┐ │ category   │ │  │ status (FSM)     │
   │ risk_score       ││ │ status       ││ │ monthly_lim│ │  └──────────────────┘
   │ classification   ││ └──────────────┘│ └────────────┘ │
   │ category ────────┼┼───┐             │                │
   └──────┬───────────┘│   │ 1:1 spend   │ user_id        │
        1 │ token_id   │   ▼ category    ▼                │
   ┌──────▼──────┐  ┌──▼──────────┐  ┌──────────────────┐ │
   │ used_tokens │  │spend_       │  │ recovery_requests│◀┘ user_id
   │ token_id ⚿  │  │snapshots    │  │ id (PK)          │
   │ (UNIQUE)    │  └─────────────┘  │ status, approvals│
   └─────────────┘                   │ required_approv. │
                                     └────────┬─────────┘
   ┌──────────────────┐                     1 │ recovery_id
   │ gossip_messages  │              N ┌──────▼───────────┐
   │ message_id ⚿     │                │ recovery_approvals│
   │ transaction_id ──┼── (soft ref)   │ guardian_id       │
   │ payload, hops    │                │ (dedup per guard.)│
   └──────────────────┘                └───────────────────┘
```

Note that `gossip_messages.transaction_id` is a **soft reference** (no FK): a gossip copy may
arrive for a transaction the server has not yet reconciled — precisely the reconstruction case.

### 4.3 Backend API surface (52 handlers across 10 routers)

```
Auth   /api/v1/auth/{register, login, refresh, profile, generate-keys, resolve-ppay/{h}}
Sync   POST /api/v1/sync                         (JWT; sender_id==caller enforced)
Ledger GET  /api/v1/ledger/{user_id}             (JWT; user_id==caller enforced — IDOR fix)
Merch  GET  /api/v1/merchant/{id}/{transactions, summary, spend-insights}
Recov  POST /register-guardians, /initiate-recovery, /approve-recovery
       GET  /guardians, /recovery/{id}, /pending-recoveries
Gossip POST /api/v1/gossip ; GET /gossip/reconstruct/{tx_id}, /gossip/stats
Spend  GET  /api/v1/spend/{analyze, summary, categories, alerts}/{user_id}
       POST /api/v1/spend/budget/{user_id}
Loans  POST /api/v1/loans/{apply-apnarashi, apnarashi-callback} ; GET /loans/applications
AI     GET  /api/v1/ai/...   (anomaly reports)
Events GET  /api/v1/events/stream                (SSE, JWT via get_sse_user)
```

### 4.4 Mobile offline engine (`mobile/src/services/`)

- **Ledger** (`ledgerService.js`) — AsyncStorage keys are **namespaced per user**
  (`praharipay_ledger:<user_id>`) with automatic migration from legacy unscoped keys; supports
  append, batch update, `transactionExists` dedup, and a **separate pending-P2P-credit counter**
  so funds received over the mesh are tracked distinctly until server reconciliation.
- **P2P mesh** (`p2pService.js`, ~690 LOC) — each device runs **simultaneously as BLE central and
  peripheral**. It advertises `PPAY_<userId>` under custom service UUID `0000ffff-…`, exposes a TX
  characteristic (`…fffe`) and a userId characteristic (`…fffd`), and on discovery connects, reads
  the peer's user id, and monitors the TX characteristic. Incoming payloads pass a **five-stage
  pipeline**: (1) type check (`PRAHARI_TX`), (2) version check, (3) relevance filter, (4) dedup,
  (5) persist + credit + notify. Non-addressed transactions with `relay_ttl > 0` are **re-broadcast
  with a decremented TTL** (default 3 hops), and payloads > 512 B are chunked for BLE MTU limits.
- **Sync** (`syncService.js`) — filters the outbound batch to *owned* transactions
  (`sender_id == self`), attaches the JWT, and tries an ordered list of candidate base URLs
  (including `10.0.2.2` for the Android emulator); it maps HTTP 401/403/timeout/connection-refused
  to specific, user-facing messages.
- **Crypto** (`crypto.js`) — **[LIMITATION]** the MVP produces *simulated* signatures
  (`simulated_sig_*`, `ecdsa_<sha256>`) via `expo-crypto` rather than true asymmetric signing.
  Real ECDSA P-256 signing/verification exists but only **server-side** (`core/security.py`). The
  reconciliation engine tolerates `simulated_sig_*` in the MVP with only a minor flag; a rooted
  client could thus forge the client signature until real device keys are wired (§6.3).

### 4.5 Realtime dashboard pipeline

On each successful `/sync`, the backend calls `event_bus.publish(user_id, "new_transaction", …)`
for **both** counterparties. Each dashboard SSE connection owns a bounded `asyncio.Queue(maxsize=64)`;
a full queue causes the subscriber to be dropped (back-pressure safety). The stream emits a
`: heartbeat` comment every 15 s to defeat proxy idle-timeouts. The Next.js `useTransactionStream`
hook renders live `RiskBadge` and `AIInsightsFeed` components — a sub-second path from a phone
coming online in a village to a merchant's dashboard updating.

---

## 5. AI Components — Formal Specification

The shipped `0.2.0` "AI" is a set of **deterministic, explainable heuristics**. For a security
system this is a feature, not a shortcut: every verdict is reproducible, auditable, and unit-tested
(§10 lists the exact tests). We specify each engine mathematically.

### 5.1 Reconciliation risk model (`reconciliation.py`, thresholds from `core/config.py`)

For a candidate transaction `t` with sender `u`, let the seven indicator functions and weights be:

| `i` | Factor `fᵢ(t)` | Weight `wᵢ` | Predicate | Config constant |
|----|----------------|------------|-----------|-----------------|
| 1 | Duplicate token | **0.50** | `token_id(t) ∈ used_tokens` | — |
| 2 | High amount | 0.20 | `amount(t) > 5000` | `HIGH_AMOUNT_THRESHOLD` |
| 3 | Burst | 0.25 | `|{tx of u in [t.ts−300s, t.ts]}| ≥ 5` | `BURST_WINDOW_SECONDS=300`, `BURST_THRESHOLD=5` |
| 4 | Velocity | 0.20 | `Σ amount of u in [t.ts−3600s, t.ts] + amount(t) > 50000` | `VELOCITY_WINDOW_SECONDS=3600`, `VELOCITY_AMOUNT_THRESHOLD=50000` |
| 5 | No propagation | 0.10 | `propagated_to_peers(t) = 0` | — |
| 6 | Circular | 0.20 | `∃ edge receiver(t)→sender(t)` in burst window | — |
| 7 | Invalid signature | 0.30 | ECDSA verify fails vs `u.public_key` | — |

The **composite risk** is the capped weighted sum of fired indicators:

```
r(t) = min( Σᵢ wᵢ · fᵢ(t) , 1.0 )
```

**Signature nuance.** Factor 7 only fires when the sender has a stored `public_key` *and*
verification fails. Absent a key, a `simulated_sig_*` value yields the informational flag
`SIMULATED_SIGNATURE` with **no** score penalty — the MVP's trust-then-verify posture (§6.3).

**Reconciliation decision flow.** The engine short-circuits on a re-synced `transaction_id`
(idempotency) before scoring; otherwise it evaluates all seven factors, classifies, registers the
token, categorises, and closes the trust loop:

```
              ┌───────────────────────────┐
   tx ───────▶│ transaction_id already in │──yes──▶ return stored {r, class, flags}
              │ transactions?             │         (idempotent — no side effects)
              └────────────┬──────────────┘
                           │ no
                           ▼
              ┌───────────────────────────┐
              │ evaluate factors f1..f7   │  (each fires 0/1 → weighted sum)
              │ r = min(Σ wᵢ·fᵢ , 1.0)    │
              └────────────┬──────────────┘
                           ▼
              ┌───────────────────────────┐
              │ class = classify(r)       │
              └────────────┬──────────────┘
                           ▼
              ┌───────────────────────────┐   DUPLICATE_TOKEN ∈ flags?
              │ INSERT used_token          │──yes──▶ skip insert (already spent)
              │ (UNIQUE)                   │          │
              └────────────┬──────────────┘          │
                           │ IntegrityError? ─────────┴──▶ rollback → return stored verdict
                           ▼
              ┌───────────────────────────┐
              │ persist TransactionRecord │
              │ category = categorize(tx) │
              └────────────┬──────────────┘
                           ▼
              ┌───────────────────────────┐        ┌──────────── trust feedback loop ───────────┐
              │ Δtrust(sender, class):    │        │ Fraud −0.20 │ Susp. −0.05 │ Valid +0.01    │
              │ clamp(trust+Δ, 0, 1)      │◀───────│ clamp to [0,1] · asymmetric (fraud 6× valid)│
              └────────────┬──────────────┘        └─────────────────────────────────────────────┘
                           ▼
                 publish SSE · return {r, class, flags}
```

**Classification** `classify_risk(r)` is a monotone 4-band step function:

```
            r < 0.30            → "Valid"
    0.30 ≤  r < 0.60            → "Likely Honest Conflict"
    0.60 ≤  r < 0.80            → "Suspicious"
            r ≥ 0.80            → "Likely Fraud"
```

verified at the exact boundaries by `test_boundary_valid` (`r=0.29`→Valid) and
`test_boundary_conflict` (`r=0.30`→Conflict).

**Worked example (from `test_score_capped_at_one`).** A transaction with a reused token
(`+0.50`), `amount=99 999` (`+0.20`), and `propagated_to_peers=0` (`+0.10`) accrues at least
`0.80` before burst/velocity/circular contributions — well into *Likely Fraud* — and the cap holds
`r ≤ 1.0`.

**Algorithm 1 — composite risk scoring** (`calculate_risk_score`, `O(log n)` per factor via
indexed lookups; overall `O(log n)` dominated by the burst/velocity range scans over the
`(sender_id, timestamp)` index):

```
Input:  transaction t, database D
Output: risk r ∈ [0,1], flag set F
1  r ← 0 ; F ← ∅
2  if t.token_id ∈ D.used_tokens            then r ← r + 0.50 ; F ← F ∪ {DUPLICATE_TOKEN}
3  if t.amount > 5000                        then r ← r + 0.20 ; F ← F ∪ {HIGH_AMOUNT}
4  n ← |{ x ∈ D.tx : x.sender=t.sender ∧ x.ts ∈ [t.ts−300, t.ts] }|
5  if n ≥ 5                                  then r ← r + 0.25 ; F ← F ∪ {BURST_DETECTED}
6  S ← Σ amount over { x.sender=t.sender ∧ x.ts ≥ t.ts−3600 }
7  if S + t.amount > 50000                   then r ← r + 0.20 ; F ← F ∪ {VELOCITY_EXCEEDED}
8  if t.propagated_to_peers = 0              then r ← r + 0.10 ; F ← F ∪ {NO_PEER_PROPAGATION}
9  if ∃ x: x.sender=t.receiver ∧ x.receiver=t.sender ∧ x.ts ≥ t.ts−300
                                             then r ← r + 0.20 ; F ← F ∪ {CIRCULAR_TRANSACTION}
10 if sender.public_key ≠ ∅ ∧ ¬ECDSA_verify(pk, canon(t), t.sig)
                                             then r ← r + 0.30 ; F ← F ∪ {INVALID_SIGNATURE}
11 return (min(r, 1.0), F)
```

**Trust-score control loop.** After each verdict, sender reputation is nudged (clamped to `[0,1]`):

```
 class = Likely Fraud → trust −= 0.20
 class = Suspicious   → trust −= 0.05
 class = Valid        → trust += 0.01
```

An **independent 7-day estimator** `calculate_trust_adjustment` (`core/ai.py`) recomputes an
adjustment from the recent classification mix:

```
Δtrust = 0.05·(n_valid/n) − 0.30·(n_fraud/n) − 0.10·(n_suspicious/n)
```

i.e. fraud is penalised **6×** more steeply than valid behaviour is rewarded and **3×** more than
suspicious — an asymmetric loss deliberately biased toward containing bad actors quickly.

### 5.2 Graph anomaly engine (`core/ai.py`, default window = 24 h)

Three detectors run over the recent transaction graph `G = (V, E)`:

- **Collusion** — for reciprocal pairs, flag `(A,B)` when both `A→B` and `B→A` have `≥ 3`
  transactions in-window (SQL `HAVING count ≥ 3`). Models wash-trading / circular cash-out.
  Severity: high.
- **Circular loops** — a depth-limited DFS (max depth 4) over the distinct-edge adjacency list
  finds cycles `A→B→C→A` of length `≥ 3`; cycles are canonicalised (sorted tuple) to avoid
  duplicates. Severity = *medium* for 3-cycles, *high* for longer laundering chains.
- **Burst abuse** — senders with `≥ 10` transactions in-window are flagged; `≥ 20` ⇒ high.

```
detect_anomalies(G, 24h) = collusion(G) ⊕ circular_dfs(G, depth≤4) ⊕ burst(G, ≥10)
```

**Algorithm 2 — depth-bounded circular-loop detection** (`detect_circular_loops`). With max depth
`d=4`, the traversal is `O(|V|·Δ^d)` worst case (`Δ` = max out-degree), bounded in practice by the
24 h window size and the distinct-edge deduplication:

```
Input:  edge set E over window; max depth d = 4
Output: set of canonical cycles
1  build adjacency: graph[u] ← { v : (u→v) ∈ E }
2  seen ← ∅ ; cycles ← ∅
3  for each start ∈ graph:
4      stack ← [(start, [start])]
5      while stack ≠ ∅:
6          (node, path) ← stack.pop()
7          for neighbor ∈ graph[node]:
8              if neighbor = start ∧ |path| ≥ 3:
9                  c ← canonical(sort(path))
10                 if c ∉ seen: seen ← seen ∪ {c}; emit cycle(path+[start])
11             else if neighbor ∉ path ∧ |path| < 4:
12                 stack.push((neighbor, path+[neighbor]))
13 return cycles          # severity: medium if |cycle|=3 else high
```

Note that factor 6 in §5.1 catches *2-cycles* (A↔B) at reconciliation time for an individual
transaction, while this batch engine catches *longer* cycles across the whole recent graph — the
two are complementary.

### 5.3 AI Spend Analyzer (`spend_analyzer.py`)

**Categorisation** maps a transaction to one of seven categories `{FOOD, TRANSPORT, UTILITIES,
ENTERTAINMENT, HEALTH, TRANSFER, OTHER}` by keyword matching over the uppercased concatenation of
`description ∥ merchant_id ∥ receiver_id`, with a fallback rule (no merchant + a receiver ⇒
`TRANSFER`). It runs **on-device** (offline) and **server-side** at reconciliation. Test
`test_categorize_transaction` pins nine expected mappings ("Uber Ride"→TRANSPORT, "Netflix
Subscription"→ENTERTAINMENT, "Apollo Pharmacy"→HEALTH, …).

**Summaries & trends.** `compute_spend_summary(user, period)` aggregates per-category totals over
`period ∈ {daily(1d), weekly(7d), monthly(30d)}`, computes the period-over-period trend

```
trend_pct = 100 · (total_cur − total_prev) / total_prev      (100.0 if total_prev = 0 < total_cur)
```

and a direction (`up` if `>0.1`, `down` if `<−0.1`, else `flat`). Test
`test_compute_spend_summary_with_data`: two transactions (₹500 FOOD, ₹200 TRANSPORT) yield
`total = 700`, FOOD share `= round(500/700·100,1) = 71.4%`, breakdown sorted descending by amount.

**Budget alerts.** For each category with a `BudgetThreshold`: **breach** (severity high) when
`spend > limit`; **near-breach** (medium) when `spend > 0.85·limit`. Test `test_generate_alerts`:
₹200 spend on a ₹100 FOOD budget → one high `BUDGET` alert containing "exceeded".

**Eight AI insight classes** (`generate_ai_insights`), severity-sorted `high < medium < low < info`:

| Class | Trigger (period-over-period unless noted) |
|-------|-------------------------------------------|
| `trend` | overall spend Δ; `> +10%` = Spending Spike, `< −5%` = positive Spending Down, else stable |
| `anomaly` (category) | `cur > 1.5·prev` **and** `cur > ₹200`; severity high if `>+100%` |
| `budget` | breach / near-breach as above |
| `prediction` | monthly velocity `daily_rate·30` exceeds income by `>10%` (or prev by `>20%`) |
| `recurring` | `≥ 3` payments to one receiver ⇒ "is this a subscription?" |
| `savings` | savings ratio `(income−spend)/income`; `≥30%` praise, `<5%` warning |
| `category_shift` | category mix-share moves `≥ 15` percentage points |
| `anomaly` (risk) | any in-period tx with `risk_score ≥ 0.7` or class∈{fraud, high_risk} |

Tests confirm each path (`test_recurring_payment_detection`, `test_savings_insight`,
`test_risky_transactions_generate_anomaly`, `test_insights_sorted_by_severity`), including the
empty-history fallback that emits a single "All Clear" positive insight
(`test_empty_user_returns_fallback`).

### 5.4 Confidence / credit engine (`compute_confidence_score`, range 300–900)

A lender-facing score over a 6-month lookback from four normalised sub-signals in `[0,100]`:

```
on_time_payment_ratio  = 100 · (n_out − n_risky) / n_out            # n_risky: risk≥0.7 or class∈{fraud,high_risk}
income_stability_ratio = 100 − CoV%(monthly_income)                  # CoV = pstdev/mean
savings_buffer_ratio   = 100 · (avg_income − avg_spend) / avg_income
healthy_utilization    = 100 − utilization%   where utilization% = 100·avg_spend/avg_income

weighted_raw = 0.35·on_time + 0.25·income_stability + 0.25·savings_buffer + 0.15·healthy_utilization
score        = clamp( 300 + (weighted_raw/100)·600 , 300, 900 )
```

**Bands & lending policy:**

| Score | Band | Risk level | Recommended limit multiplier (× avg monthly income) |
|-------|------|-----------|------------------------------------------------------|
| ≥ 780 | Excellent | low | 2.5× |
| ≥ 700 | Good | low-medium | 2.0× |
| ≥ 620 | Fair | medium | 1.2× |
| < 620 | Poor | high | 0.7× |

**Cold-start guard.** Fewer than 5 outgoing transactions **or** fewer than 2 distinct active months
⇒ `Insufficient Data` (`is_insufficient_data=True`), preventing over-confident scoring of thin
files — the very population the feature targets.

**Two worked examples from the test suite:**
- *Excellent* (`test_compute_confidence_score_excellent_band`): 6 months of steady ₹6 000 income
  with disciplined ₹950/₹900 outgoing (low risk) → `score ≥ 780`, band Excellent. Steady income
  ⇒ high `income_stability`; income ≫ spend ⇒ high `savings_buffer`; all low-risk ⇒ high
  `on_time`.
- *Poor* (`test_compute_confidence_score_poor_band`): volatile income
  `[400,0,1400,100,0,600]` with high-risk outgoing (`risk=0.86`, class `high_risk`) →
  `score < 620`, band Poor. Volatility crushes `income_stability`; risky payments crush `on_time`.

**Loan pipeline** (`loans.py`, models in `models/loan.py`). The 300–900 score is normalised to
`0–100` (`round(((s−300)/600)·100)`) and mapped to a `ConfidenceBand ∈ {HIGH, MEDIUM, LOW,
INSUFFICIENT_DATA}`. On a **merchant** with explicit `consent=True`, a `LoanApplication` is created
against partner `APNA_RASHI_BANK` in state `PENDING_BANK`; the bank drives a state machine
`PENDING_BANK → {APPROVED, REJECTED, CANCELLED}` via an authenticated callback guarded by a
partner token header (`test_apnarashi_callback_requires_partner_token`). Consent and merchant-role
are hard gates (`test_apply_apnarashi_requires_{consent,merchant}` → 400/403). This is PrahariPay's
concrete answer to **P4**: payment behaviour becomes portable creditworthiness.

---

## 6. Security Analysis

### 6.1 Layered double-spend defence

```
L1 device   : append-only local ledger + optimistic debit      (honest-user correctness)
L2 mesh     : dedup by transaction_id; propagation ↑ "seen" count and lowers factor-5 risk
L3 sync-AI  : DUPLICATE_TOKEN (+0.50) pushes r into Suspicious/Fraud, attributes to sender
L4 database : UNIQUE(used_tokens.token_id) → hard-rejects the second spend
L5 idempotency: IntegrityError caught → returns stored verdict, no double-apply
```

**Guarantee & its limit.** Against two *simultaneously offline* payees, a malicious payer *can*
complete two spends of one token in the disconnected window — the classic offline e-cash bound.
PrahariPay does **not** claim to prevent this; it guarantees **detection, attribution, and
reputation penalty at sync**, plus a hard DB rejection of the second spend once both reach the
server. The `offline_credit_limit` (default ₹2 000) bounds the exposure of the window.

### 6.2 Fixed vulnerabilities (documented in-code — a security-engineering signal)

The codebase records three patched flaws, each now covered by a regression test:

| Vulnerability | Class | Fix | Regression test |
|---------------|-------|-----|-----------------|
| Unauthenticated `/sync` allowing arbitrary transaction injection | Broken auth | JWT now mandatory on `/sync` | `test_sync_requires_auth` (401/403) |
| Cross-user submission (spoof another sender) | Broken object-level authz | `tx.sender_id == current_user.id` enforced | `test_sync_rejects_sender_mismatch` (403) |
| **IDOR** on `/ledger/{user_id}` — enumerate any user's full history | Broken object-level authz | `user_id == current_user.id` enforced | ledger ownership check |

That these are annotated, fixed, and regression-tested is itself evidence of a maturing threat
posture rather than an afterthought.

### 6.3 Cryptographic integrity

- **Server** holds ECDSA **P-256 (SECP256R1)** keys and verifies signatures over the canonical
  string `tx_id:sender:receiver:amount:timestamp.isoformat()` (`security.py`). Keys are issued via
  `POST /auth/generate-keys` (private key returned once, public key stored).
- **[LIMITATION]** the mobile client does **not** yet produce real asymmetric signatures; it emits
  `simulated_sig_*`/`ecdsa_<hash>` and the server tolerates the former without penalty in the MVP.
  End-to-end non-repudiation is therefore **not** yet achieved: a compromised client can forge its
  own client-side signature. Factor 7's +0.30 penalty only becomes meaningful once real device
  keys are registered (roadmap §11).

### 6.4 Authentication, authorisation & transport

JWT **HS256**, 60-minute access / 7-day refresh, typed (`type: access|refresh`) so a refresh token
cannot be replayed as an access token (`test` on refresh path). Passwords hashed with **bcrypt**
(`passlib`). Object-level authorisation is enforced on `/sync`, `/ledger`, loan endpoints
(merchant-role gate), and the partner callback (shared-secret header).
**[LIMITATION]** `CORSMiddleware` is `allow_origins=["*"]` and the JWT `SECRET_KEY` ships with a dev
default — both explicitly flagged as production TODOs in `main.py`/`config.py`.

### 6.5 Recovery security

3-of-5 quorum (`GUARDIAN_QUORUM=3`, `GUARDIAN_MAX=5`); 48 h request expiry; per-guardian
duplicate-approval prevention (`test_duplicate_approval_rejected` → 400); auto-expiry of prior
pending requests on re-initiation; **atomic public-key rotation** the instant quorum is reached
(`test_full_quorum_approves_recovery`). Guardians are resolvable by UUID, username, or `user@ppay`
handle, and self-designation is rejected (`test_cannot_register_self_as_guardian` → 400).
**[LIMITATION]** the model trusts guardians: **≥3 colluding guardians can seize an account** — the
inherent social-recovery trade-off (mitigation: ZK recovery, §11).

**Recovery finite-state machine.** A request lives through a bounded lifecycle; quorum triggers an
atomic key rotation:

```
                  initiate-recovery
   (no guardians) ──▶ 400 error            ┌──── approve (guardian k, deduped) ────┐
                                           │                                        │
   [start] ──guardians≥1──▶ ┌───────────┐  ▼   approvals < required                │
                            │  PENDING  │──────────────────────────────────────────┘
                            └─────┬─────┘
             approvals ≥ required │        expires_at < now (48h)      re-initiate
                                  ▼                 │                       │
                            ┌───────────┐    ┌──────▼──────┐         ┌──────▼──────┐
                            │ APPROVED  │    │  EXPIRED    │         │  EXPIRED    │
                            │ + rotate  │    └─────────────┘         │ (prior req) │
                            │ public_key│                           └─────────────┘
                            └───────────┘   (rejected is reserved; not emitted in 0.2.0)
```

**Loan application FSM** (`models/loan.py`, `loans.py`) — the bank partner drives transitions via
the authenticated callback:

```
   apply-apnarashi (merchant + consent)          apnarashi-callback (x-partner-token)
   ────────────────────────────────────          ────────────────────────────────────
        [create] ──▶ ┌──────────────┐ ──────────▶ ┌──────────┐
                     │ PENDING_BANK │              │ APPROVED │
                     └──────┬───────┘ ──────────▶ ┌──────────┐
                            │                      │ REJECTED │
                            └───────────────────▶ ┌──────────┐
                                                   │ CANCELLED│
```

### 6.6 Privacy & residual risks

- **Metadata leakage:** gossip payloads carry `receiver_id`, `amount`, `timestamp` in cleartext to
  every relaying peer; peer-benchmarking analytics must be de-identified.
- **Device trackability:** BLE advertises a stable `PPAY_<userId>`, a persistent identifier a
  passive sniffer can follow across space/time (mitigation: rotating ephemeral advertising IDs).
- **Queue back-pressure as a soft-DoS surface:** the SSE `asyncio.Queue(64)` drops slow
  subscribers rather than unbounded buffering — safe, but a burst can silently disconnect a
  dashboard.

---

## 7. Threat Model & Trust Assumptions

| Adversary | Capability | Result under PrahariPay |
|-----------|-----------|-------------------------|
| Offline double-spender | one token → two offline payees | window exposure ≤ `offline_credit_limit`; detected + attributed at sync; 2nd spend DB-rejected |
| Colluding pair | wash trades A↔B | factor-6 (per-tx) + collusion/circular batch detectors + velocity/burst |
| Fraud ring (≥3) | circular laundering A→B→C→A | depth-≤4 circular DFS, high severity for long cycles |
| Impersonator | submit tx as another user | JWT + `sender_id` ownership → 403 |
| History harvester | read another user's ledger | IDOR fix → 403 |
| Rogue partner caller | fake loan status update | shared-secret partner token → 401 |
| Device thief | steals unlocked phone | **[ASSUMPTION]** OS lock/PIN out of scope; funds bounded by offline credit limit |
| Guardian cabal | ≥3 collude | **residual risk** — accept or upgrade to ZK recovery |
| Passive BLE sniffer | track `PPAY_<uid>`, read cleartext tx | **residual risk** — rotate IDs, encrypt payloads |

**Trust assumptions.** (i) The server is honest-but-curious and authoritative at reconciliation.
(ii) A majority of a user's guardians are honest. (iii) The OS keystore and device lock protect
local key material (currently aspirational, §6.3). (iv) Clocks are **not** trusted for ordering —
hence analytical, not positional, conflict resolution.

---

## 8. Reliability & Consistency Model

- **Availability-first:** the device never blocks on connectivity (L1).
- **Eventual consistency:** the server ledger is the source of truth; device `synced` flags and
  pending-P2P-credit counters converge after `/sync`.
- **Survivability:** even if the payer's device is destroyed pre-sync, gossip copies (peer ledgers
  + `gossip_messages`) let any peer sync the record, and `reconstruct_transaction` rebuilds it from
  the earliest stored copy, reporting `gossip_copies`, distinct `sources`, and `first_seen`
  (`test_reconstruct_existing_tx`). Missing data ⇒ 404 (`test_reconstruct_nonexistent_tx`).
- **Flood control:** `MAX_GOSSIP_HOPS = 5` bounds server-side propagation; `hops > 5` ⇒ rejected
  (`test_submit_max_hops_exceeded`); duplicate `message_id` ⇒ idempotent `duplicate`
  (`test_submit_duplicate_gossip`); the client mesh independently bounds range with `relay_ttl = 3`.

**Mesh topology & reconstruction.** A transaction radiates from the payer through the BLE mesh
(hop-bounded) and, whenever any holder comes online, into the server gossip store — from which a
lost record is rebuilt:

```
   OFFLINE BLE MESH (relay_ttl=3)                     SERVER (when any peer syncs)
   ─────────────────────────────                      ───────────────────────────
        A (payer)                                      ┌────────────────────────┐
         │ ttl=3                                       │  gossip_messages        │
         ▼                                             │  ┌──────────────────┐   │
        B ──ttl=2──▶ C ──ttl=1──▶ D  (ttl=0: stop)     │  │ tx_X @ peer_B    │   │
         │                         ▲                   │  │ tx_X @ peer_C    │   │
         └──────── X destroyed ────┘                   │  │ tx_X @ peer_D    │   │
              (payer device lost                       │  └────────┬─────────┘   │
               before it ever synced)                  │           ▼             │
                                                       │  reconstruct(tx_X):     │
   Each of B,C,D holds a copy in its local ledger.     │   earliest payload +    │
   The first to reach connectivity forwards its        │   {gossip_copies,       │
   copy to /gossip → server can then rebuild tx_X      │    sources[], first_seen}│
   even though A never synced.                         └────────────────────────┘
```

Survivability scales with peer count: a transaction seen by `k` peers survives the loss of any
`k−1` of them (plus the payer). **[PROPOSED EVALUATION]** §10.2 measures reconstruction success
against `k`.

---

## 9. Case Studies (qualitative)

1. **Rural market, no data.** Alice pays vendor Bob over BLE; both offline. Bob's app shows a
   *pending P2P credit*. That evening both sync; the engine returns `Valid` (`r < 0.3`), registers
   the token, and clears the pending flag. Bob's dashboard updates live via SSE.
2. **Flood, device destroyed.** A payer's phone is lost after paying three vendors but before
   syncing. Because each transaction was gossiped (mesh relay + server store), the vendors sync
   their copies and `reconstruct_transaction` restores the records — no data loss despite total
   device loss.
3. **Double-spend attempt.** A malicious payer spends token *T* to two vendors offline. The first
   sync registers *T*; the second trips `DUPLICATE_TOKEN` (+0.50), escalates classification, drops
   the sender's trust by up to 0.20, and the DB `UNIQUE` constraint blocks the re-spend.
4. **Thin-file merchant credit.** A demo merchant with 6 months of steady history scores
   *Excellent (≥780 → HIGH)*, consents, and files an ApnaRashi loan; the bank later posts
   `APPROVED` via an authenticated callback — creditworthiness synthesised purely from payment
   behaviour.

---

## 10. Evaluation Plan **[PROPOSED EVALUATION]**

No end-to-end quantitative results exist yet. The **93-test suite** is the natural scaffold: it
already fixes expected *behaviour*; the evaluation must add *distributional* metrics.

**Existing test coverage (baseline of correctness):**

| Suite | Tests | Covers |
|-------|------:|--------|
| `test_reconciliation.py` | 16 | all 7 factors, boundaries, cap, token registration, idempotency |
| `test_spend_analyzer.py` | 12 | categorisation, summary, alerts, confidence bands, 8 insights |
| `test_spend_api.py` | 14 | spend endpoints, auth, shapes |
| `test_recovery.py` | 13 | registration, quorum, dedup, expiry, handle resolution |
| `test_auth.py` | 12 | register/login/refresh/profile, conflicts |
| `test_sync.py` | 11 | sync, flags, idempotency, auth, sender-mismatch |
| `test_gossip.py` | 8 | accept/duplicate/max-hops, reconstruct, stats |
| `test_loans.py` | 7 | consent/role gates, application, callback, ordering |
| **Total** | **93** | |

### 10.1 Security / classifier metrics
| Metric | Method | Target |
|--------|--------|--------|
| Double-spend detection rate | inject N duplicate-token pairs; measure flagged **and** DB-blocked | 100% at DB layer |
| Fraud classifier quality | label a synthetic corpus; report precision/recall/F1, confusion matrix, and **ROC-AUC** across a sweep of the 0.30/0.60/0.80 thresholds | publish the curve |
| Collusion / loop recall | plant K collusion pairs and cycles of length 3–4; measure recall & false-positive rate | ≥ 0.90 recall |
| Trust-score dynamics | simulate honest vs fraudulent senders; plot `trust_score` over 30 days | monotone separation |

### 10.2 Networking / reliability metrics
| Metric | Method |
|--------|--------|
| Mesh delivery ratio | K devices, vary hop distance; fraction delivered at `relay_ttl ∈ {1,2,3}` |
| Propagation latency | timestamp broadcast → receive across 1–3 hops |
| Reconstruction success | destroy payer copy; fraction reconstructable vs peer/copy count |
| Sync throughput | batch of B offline tx → `/sync` wall-clock; report tx · s⁻¹ |

### 10.3 Analyzer / credit metrics
Categorisation accuracy vs a hand-labelled merchant set (per-category precision/recall); insight
precision (are flagged spikes real?); confidence-score stability across lookback windows; and —
**[ASSUMPTION: requires labelled repayment outcomes]** — correlation / AUC of the confidence score
against a held-out default label.

### 10.4 Runnable harness (artefact)

A read-only evaluation harness accompanies this paper under `backend/evaluation/`
(see its `README.md`). It imports the *real* engines and drives them over labelled
synthetic data in a throwaway in-memory database — the production `praharipay.db`
is never touched, and no application file is modified. Three entry points map
directly to the metrics above:

| Command (run from `backend/`) | Real code exercised | Produces |
|---|---|---|
| `python -m evaluation.eval_reconciliation` | `reconciliation.calculate_risk_score` | confusion matrix, P/R/F1, ROC-AUC, threshold sweep, per-pattern & double-spend rates (§10.1) |
| `python -m evaluation.eval_anomaly` | `core.ai.detect_{collusion,circular_loops,burst_abuse}` | collusion/loop/burst recall + FPR (§10.1) |
| `python -m evaluation.eval_confidence` | `spend_analyzer.compute_confidence_score` | band accuracy, monotonicity, cold-start, lookback stability (§10.3) |

The corpus generator (`evaluation/adversary.py`) composes each transaction from a
known factor set, so ground-truth labels are exact. Because every lone weak factor
scores below the 0.30 flag threshold by design, the positive (fraud) class is
*multi-factor*, and deliberate `borderline_fp` (honest-but-noisy) and `stealth`
(single-factor fraud) classes create a **non-degenerate ROC** rather than a trivial
one. Each run prints a machine-readable `JSON:` line consumed by
`docs/figures/plot_results.py` to render the ROC figure.

### 10.5 Reproducible setup
Seed with `DEMO_SEED_ENABLED=true` (auto-generates users + realistic history via
`seed_demo_transactions_for_user`, 24 tx over 60 days, seeded RNG per user for determinism). Script
an adversary generator for the fraud corpus. Run BLE experiments on **≥ 3 physical Android
dev-client devices** — the BLE peripheral role is unavailable in Expo Go and simulators. Report
mean ± sd over ≥ 10 runs; fix the RNG seed for repeatability.

---

## 10.6 Consolidated limitations register

A single place a reviewer (or examiner) can audit what is real vs. aspirational, with severity and
the section that treats it:

| # | Limitation | Severity | Impact | Mitigation / roadmap |
|---|------------|----------|--------|----------------------|
| L1 | Client signs with **simulated** (SHA-256) signatures, not real ECDSA | High | No end-to-end non-repudiation; factor-7 inert until device keys exist | Hardware keystore + real ECDSA (§11.2, §6.3) |
| L2 | CORS `allow_origins=["*"]` | Medium | Any origin may call the API | Restrict to dashboard origin (§11.6) |
| L3 | JWT `SECRET_KEY` has a dev default | High (if shipped) | Token forgery if unchanged in prod | Secret-manage + rotate (§11.6) |
| L4 | Offline double-spend not *prevented* in the disconnected window | By design | Exposure ≤ `offline_credit_limit` until sync | Detection + attribution + DB reject (§6.1) |
| L5 | ≥3 colluding guardians can seize an account | Medium | Account takeover | ZK / diversified guardian policy (§11.4) |
| L6 | Gossip payloads + `PPAY_<uid>` leak metadata to nearby peers | Medium | Privacy / trackability | Rotate BLE IDs, encrypt payloads (§6.6, §11.6) |
| L7 | Anomaly engine runs on-demand, not scheduled | Low | Ring detection is not continuous | Background worker (§11.6) |
| L8 | No rate limiting on public endpoints | Medium | Abuse / soft-DoS surface | Per-endpoint limits (§11.6) |
| L9 | Rule weights are hand-tuned, not learned | Medium | Possible mis-calibration; unmeasured FPR | Supervised calibration + ML (§11.1), evaluate (§10.1) |

---

## 11. Future Work

1. **On-device ML (TensorFlow Lite).** Replace/augment the 7 heuristics with a trained
   gradient-boosted or shallow-NN classifier for real-time edge scoring and NLP-based
   categorisation; **federated learning** to keep raw transactions on-device.
2. **True client-side ECDSA.** Close §6.3 with `react-native-quick-crypto` or a hardware keystore
   (Android StrongBox / iOS Secure Enclave) plus device attestation → genuine end-to-end
   non-repudiation.
3. **Standards-aligned BLE mesh.** Harden `p2pService.js` into a proper store-carry-forward mesh
   with dedup caches, adaptive TTL, and NFC tap-to-pay pairing.
4. **Zero-knowledge recovery.** Guardians approve via ZK proofs (zk-SNARKs) without learning
   *whom* they are recovering — removing the metadata leak and blunting collusion incentives.
5. **Lending at scale.** Multi-lender marketplace over the confidence score; adaptive,
   income-aware budget coaching; predictive alerts ("at this rate you exceed FOOD by Thursday").
6. **Production hardening.** Restrict CORS to the dashboard origin; secret-manage/rotate the JWT
   key; rotate BLE advertising IDs; encrypt gossip payloads; add per-endpoint rate limiting; move
   anomaly detection to a scheduled background worker.

---

## 12. Conclusion

PrahariPay demonstrates that everyday digital payments need not collapse when the network does. By
committing signed transactions to an append-only device ledger, propagating them over a
hop-bounded BLE gossip mesh, and resolving offline conflicts with an **explainable, weighted risk
model** — rather than untrusted timestamps — the system delivers **optimistic availability with
eventual, auditable correctness**, layering five independent defences against the offline
double-spend problem. Guardian social recovery removes the seed-phrase failure mode with a 3-of-5
quorum and atomic key rotation, while the Spend Analyzer and 300–900 confidence engine convert
payment history into both personal financial insight and a bridge to formal credit for exactly the
thin-file users that incumbent rails overlook. The build is a scoped MVP: its limitations
(simulated client signatures, an unmeasured mesh, production-hardening TODOs) are stated plainly,
each with a concrete path forward, and its 93-test suite gives a firm base for the quantitative
evaluation of §10. With those experiments completed, PrahariPay stands as a credible offline-first
payment protocol for the connectivity-constrained contexts that today's online-synchronous rails
cannot serve.

---

## 13. References (verify and reformat to your venue's style)

1. D. Chaum, "Blind Signatures for Untraceable Payments," *CRYPTO*, 1982.
2. D. Chaum, A. Fiat, M. Naor, "Untraceable Electronic Cash," *CRYPTO*, 1988.
3. A. Demers et al., "Epidemic Algorithms for Replicated Database Maintenance," *ACM PODC*, 1987.
4. K. Fall, "A Delay-Tolerant Network Architecture for Challenged Internets," *ACM SIGCOMM*, 2003.
5. A. Vahdat, D. Becker, "Epidemic Routing for Partially Connected Ad Hoc Networks," Duke TR CS-2000-06, 2000.
6. A. Shamir, "How to Share a Secret," *Communications of the ACM*, 22(11), 1979.
7. V. Buterin et al., writings on social-recovery smart-contract wallets (guardian-based account recovery), 2021.
8. Bluetooth SIG, *Bluetooth Mesh Networking Specifications*, 2017–.
9. C. Phua, V. Lee, K. Smith, R. Gayler, "A Comprehensive Survey of Data Mining-based Fraud Detection Research," 2010.
10. J. West, M. Bhattacharya, "Intelligent Financial Fraud Detection: A Comprehensive Review," *Computers & Security*, 2016.
11. E. Ben-Sasson et al., "SNARKs for C: Verifying Program Executions Succinctly and in Zero Knowledge," *CRYPTO*, 2013.
12. R. C. Merkle, "A Digital Signature Based on a Conventional Encryption Function," *CRYPTO*, 1987 (append-only/hash-chain lineage).
13. NPCI, *UPI Product and Procedural Guidelines* — baseline for online-synchronous rails.
14. J. Douceur, "The Sybil Attack," *IPTPS*, 2002 (relevant to guardian/peer trust assumptions).

---

## Appendix A — Configuration constants (`core/config.py`)

```
GUARDIAN_QUORUM = 3            RECOVERY_EXPIRY_HOURS = 48
GUARDIAN_MAX = 5              ACCESS_TOKEN_EXPIRE_MINUTES = 60
HIGH_AMOUNT_THRESHOLD = 5000  REFRESH_TOKEN_EXPIRE_DAYS = 7
BURST_WINDOW_SECONDS = 300    ALGORITHM = HS256
BURST_THRESHOLD = 5          MAX_GOSSIP_HOPS = 5
VELOCITY_WINDOW_SECONDS = 3600     DEMO_SEED_ENABLED = true
VELOCITY_AMOUNT_THRESHOLD = 50000
User defaults: balance = 100000 · offline_credit_limit = 2000 · trust_score = 1.0
```

## Appendix B — Risk-factor reference card

```
factor            weight  window/threshold          flag
────────────────  ──────  ────────────────────────  ────────────────────
duplicate token    0.50   used_tokens membership     DUPLICATE_TOKEN
invalid signature  0.30   ECDSA verify (server)      INVALID_SIGNATURE
burst              0.25   ≥5 tx / 300 s               BURST_DETECTED
high amount        0.20   > ₹5 000                    HIGH_AMOUNT
velocity           0.20   Σ > ₹50 000 / 3 600 s       VELOCITY_EXCEEDED
circular (2-cycle) 0.20   reverse edge in window      CIRCULAR_TRANSACTION
no propagation     0.10   propagated_to_peers == 0    NO_PEER_PROPAGATION
────────────────  ──────
classify:  r<0.30 Valid · r<0.60 Likely Honest Conflict · r<0.80 Suspicious · else Likely Fraud
```

## Appendix C — Confidence-score band ladder

```
 score  300 ─────── 620 ─────── 700 ─────── 780 ─────── 900
        │   POOR    │   FAIR    │   GOOD    │ EXCELLENT │
 limit× │   0.7×    │   1.2×    │   2.0×    │   2.5×    │   (× avg monthly income)
 band   │   LOW     │  MEDIUM   │   HIGH    │   HIGH    │   (normalised 0–100 → ConfidenceBand)
 gate   │  <5 outgoing tx OR <2 active months ⇒ INSUFFICIENT_DATA
```
