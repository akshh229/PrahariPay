# Expo Go Fix TODO

## Completed
- [x] Remove unsupported android.usesCleartextTraffic from app.json.
- [x] Remove duplicated Android permissions from app.json.
- [x] Add Expo Go guard in p2pService to skip Bridgefy loading safely.
- [x] Add user-facing label: "P2P mesh unavailable on Expo Go" in Sync screen.
- [x] Add telemetry/logging event when Bridgefy is skipped due to Expo Go.
- [x] Add a lightweight smoke test checklist to mobile/README.md.
- [x] Create a dev client profile for testing native Bridgefy behavior.
- [x] Document Android cleartext policy for local backend development.

## Remaining (High Priority)
- [x] Run Expo Doctor locally and store output in project docs.
- [x] Launch app server for Expo Go and generate QR (`expo start --clear --port 8082`).
- [ ] Test login plus tab navigation in Expo Go on physical device. (manual device step; currently blocked by backend reachability from device, retest needed)
- [ ] Validate Scan QR permission and successful scan flow. (manual device step; depends on successful login)
- [x] Validate Ledger refresh and transaction rendering. (manual device step; confirmed)

## Remaining (Medium Priority)
- [x] All medium-priority implementation items completed.

## Remaining (Low Priority)
- [x] All low-priority implementation items completed.
