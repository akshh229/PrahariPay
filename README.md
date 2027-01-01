# PrahariPay

**AI-Powered Offline-First Guardian Payment Protocol**

*Payments Protected. Even Offline.*

## Overview

PrahariPay is an offline-first digital payment prototype designed for low-connectivity and outage scenarios. It combines locally signed transactions, server-authoritative settlement with double-spend rejection, rule-based risk scoring and spend analytics, social guardian recovery, and authenticated receipt-copy redundancy.

- **Web Dashboard (Netlify):** <https://praharipay.netlify.app>
- **Backend API (Railway):** <https://praharipay-production.up.railway.app> ([API Docs](https://praharipay-production.up.railway.app/docs))

> **Prototype status:** Backend settlement invariants, auth/ownership boundaries, ECDSA P-256 cross-language signing, Alembic migrations, and CI checks are implemented and tested. The AI/risk layer is rule-based/statistical (not trained ML), and native BLE transport still requires a rebuilt dev client and physical two-device testing.

## Architecture

```text
Mobile App (Expo / React Native)
├── Scoped Local Wallet (AsyncStorage, serialized writes)
├── Interoperable ECDSA P-256 Signing (@noble/curves, DER/SHA-256)
├── Framed BLE P2P Mesh (20-byte ATT MTU framing + write-event forwarding)
├── Authenticated Gossip Receipt Relay
└── Online/Offline Sync Client (token refresh + participant sync)
          │
          ▼
Dashboard (Next.js Static Export → Netlify)
├── Merchant & Personal Wallet Views
├── Spend Analyzer, Insights & Loan Applications
├── Guardian Management & Recovery Flow
└── Live SSE Transaction Updates
          │
          ▼
FastAPI Backend (SQLite dev / PostgreSQL prod → Railway)
├── Settlement Engine (atomic balance, cumulative offline allowance, token dedup)
├── Risk Scoring & Anomaly Detection (rule-based / graph heuristics)
├── Spend Analyzer & Lender Confidence Scoring
├── Social Recovery (3-guardian quorum, claim code, session revocation)
├── PrahariPay ID (@ppay handles) & Authenticated Gossip Store
└── Alembic Schema Migrations
```

## Key Features & Implemented Guarantees

- **Server-authoritative settlement:** Online payments (`POST /api/v1/payments`, `POST /api/v1/transfers/ppay`) and offline receipt sync (`POST /api/v1/sync`) execute atomic balance debits/credits using `NUMERIC(16, 2)` precision, idempotency checks, and sender/recipient ownership enforcement. Both senders and recipients can sync signed offline receipts.
- **Protocol validation before acceptance:** Offline transactions are verified against the sender's ECDSA P-256 public key using the canonical `praharipay-offline-v1` payload (`payment_signature_payload` / `paymentCrypto.mjs`). Invalid/missing signatures return `422` and reused `token_id`s return `409` without modifying balances.
- **Cumulative offline credit allowance:** Offline settlements atomically check and increment `offline_spent` against `offline_credit_limit`; online payments do not consume offline allowance.
- **Risk scoring & anomaly detection:** Valid, authenticated payments receive a 0–1 risk score (`Valid`, `Likely Honest Conflict`, `Suspicious`, `Likely Fraud`) across high amount, burst, velocity, circular flow, and (offline-only) zero-peer propagation flags. Collusion/loop/burst checks and spend analytics are scoped to the authenticated user.
- **Guardian social recovery:** Register up to 5 distinct guardians; recovery requires a 3-guardian quorum, enforces rate limits and expiry, requires a claimant code to reset password/public key, and increments `auth_version` to revoke prior access/refresh tokens.
- **Authenticated gossip redundancy:** `POST /api/v1/gossip` stores signed JSON-string receipt copies owned by the authenticated participant with `message_id` conflict detection (`409`), hop caps (`<= 5`), and 30-day retention cleanup.
- **Spend analyzer & loans:** Categorization, daily/weekly/monthly summaries, budget threshold upsert (`(user_id, category)` unique), AI-style rule insights, and Apna Rashi merchant loan applications with server-to-server callback token validation (`x-partner-token`).

## Tech Stack

| Layer | Stack |
|---|---|
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, `psycopg2-binary`, PyJWT, bcrypt, `cryptography` |
| Dashboard | Next.js 16 (static export), React, TypeScript, Tailwind CSS |
| Mobile | Expo SDK 54, React Native 0.81, `@noble/curves` + `@noble/hashes` (P-256), `react-native-ble-plx`, `react-native-ble-peripheral` (`file:./package`), AsyncStorage |
| Deployment & CI | Railway (backend + PostgreSQL), Netlify (dashboard static export), GitHub Actions (`.github/workflows/ci.yml`) |

## Getting Started

### Clone

```bash
git clone https://github.com/akshh229/PrahariPay.git
cd PrahariPay
```

### Backend Setup

```bash
cd backend
python -m venv .venv312
# Windows: .venv312\Scripts\activate
# macOS/Linux: source .venv312/bin/activate
pip install -r requirements.txt
cp .env.example .env
python ../scripts/check_env.py
alembic upgrade head
python -m uvicorn app.main:app --reload
```

API docs are served at `http://127.0.0.1:8000/docs`.

#### Demo Data (Isolated Local DB Only)

New registrations start with a zero balance. `DEMO_SEED_ENABLED` defaults to `false`; enable it only against a separate local demo database.

- Auto-seeded demo accounts (when `DEMO_SEED_ENABLED=true`): `demo_merchant`, `demo_alice`, `demo_bob`, `demo_charlie`, `demo_diana` (password: `demo1234`).
- Signed settlement demo script (refuses `APP_ENV=production`, uses real P-256 signatures, and demonstrates `409`/`422` rejections):

```bash
cd backend
python scripts/seed_admin_demo.py
```

### Dashboard Setup

```bash
cd dashboard
npm install
cp .env.example .env.local
# Set NEXT_PUBLIC_API_URL=http://127.0.0.1:8000/api/v1 for local dev
npm run dev
```

Production build (static export to `dashboard/out/`):

```bash
npx tsc --noEmit --incremental false && npm run build
```

### Mobile Setup

```bash
cd mobile
npm install
# Configure EXPO_PUBLIC_API_URL (and optional EXPO_PUBLIC_USE_LAN=true) in mobile/.env
npx expo start
```

> BLE peripheral/central features require a native development client build (`npx expo run:android` / `npx expo run:ios`), not Expo Go. The patched `react-native-ble-peripheral` module lives in `mobile/package/`.

## Environment & Deployment

### Railway (Backend)

- **Root Directory:** `backend`
- **Config file:** `backend/railway.json` (`python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`, healthcheck `/`)
- **Python version:** `backend/.python-version` (`3.12`)
- **URL normalization:** `postgres://` and `postgresql://` are normalized to `postgresql+psycopg2://` automatically.
- **Required environment variables:**
  - `APP_ENV=production`
  - `SECRET_KEY` (unique random string, at least 32 characters)
  - `DATABASE_URL` (PostgreSQL connection URL)
  - `CORS_ORIGINS` (comma-separated frontend origins, no trailing slash, e.g. `https://praharipay.netlify.app`)
- **Optional environment variables:**
  - `APNA_RASHI_CALLBACK_TOKEN` (server-to-server bank callback token; never expose in browser code)
  - `ACCESS_TOKEN_EXPIRE_MINUTES` (default `60`)
  - `REFRESH_TOKEN_EXPIRE_DAYS` (default `7`)

### Netlify (Dashboard)

Configured via [netlify.toml](netlify.toml) (`base = "dashboard"`, `command = "npm run build"`, `publish = "out"`).

- Set `NEXT_PUBLIC_API_URL=https://praharipay-production.up.railway.app/api/v1` in Netlify Site Configuration (Next.js inlines `NEXT_PUBLIC_*` variables at build time, so rebuild after changing it).

## Testing & Verification

GitHub Actions (`.github/workflows/ci.yml`) runs all three suites on pushes to `main` and pull requests:

```bash
# Backend (use an isolated temp SQLite database)
cd backend
DATABASE_URL=sqlite:////tmp/praharipay_test.db DEMO_SEED_ENABLED=false pytest tests -q

# Dashboard
cd dashboard
npx tsc --noEmit --incremental false && npm run build

# Mobile unit tests (BLE framing, gossip payload contract, ECDSA P-256)
cd mobile
npm test
```

See [docs/PROJECT_AUDIT.md](docs/PROJECT_AUDIT.md) for the historical audit baseline and remaining roadmap considerations.

## Roadmap

- Physical two-device BLE outage/reconnect verification on rebuilt native dev clients
- SQLite-backed mobile persistence for transactional ledger + outbox storage
- Shared event broker for multi-worker SSE notifications
- ML-backed risk scoring and spend forecasting (replacing current rule-based heuristics)

## License

MIT License
