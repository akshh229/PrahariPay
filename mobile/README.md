# PrahariPay Mobile

## Expo Go Smoke Test Checklist

Use this checklist after running the app with `npx expo start --clear`.

### Pre-flight
- [ ] `npx expo-doctor` passes.
- [ ] Expo server starts without Metro bundling errors.
- [ ] App opens in Expo Go.

### Core Navigation
- [ ] Login succeeds.
- [ ] Tab navigation works across Dashboard, Scan, Ledger, Sync, Insights, Settings.
- [ ] No red-screen or fatal runtime errors during navigation.

### Sync Screen
- [ ] Pending count renders correctly.
- [ ] `Sync Now` executes without crash.
- [ ] `Verify Recent (Online)` executes without crash.
- [ ] Expo Go notice appears: `P2P mesh unavailable on Expo Go`.

### Scan and Ledger
- [ ] Camera permission prompt appears in Scan.
- [ ] Valid QR flow completes and creates a local transaction.
- [ ] Invalid QR shows validation feedback.
- [ ] Ledger list renders transactions.
- [ ] Pull-to-refresh in Ledger updates content without crash.

### P2P Behavior
- [ ] On Expo Go, app does not crash when P2P init path runs.
- [ ] Fallback telemetry is recorded in local storage (key: `praharipay_p2p_fallback`).

## Android Cleartext Policy (Local Development)

`android.usesCleartextTraffic` is not supported in Expo app config schema. For local HTTP APIs:

1. Use LAN URL only for development in `.env`.
2. Prefer HTTPS for shared/dev cloud environments.
3. For production or custom native builds requiring HTTP exceptions, configure Android network security in native project/eas build pipeline instead of `app.json`.
