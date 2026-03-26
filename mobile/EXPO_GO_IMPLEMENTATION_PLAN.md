# Expo Go Stability Implementation Plan

## Goal
Make the mobile app reliably launch and run on Expo Go by removing schema-invalid config, guarding unsupported native modules, and validating startup-critical flows.

## Issues Found
1. Expo config schema failure in app.json due to unsupported android.usesCleartextTraffic field.
2. Duplicate Android permissions in app.json increasing config noise and maintenance risk.
3. Bridgefy P2P path can fail on Expo Go because Expo Go cannot load custom native modules.

## Implemented Fixes
1. Removed android.usesCleartextTraffic from app.json to satisfy Expo schema validation.
2. De-duplicated Android permission entries in app.json.
3. Hardened p2pService Bridgefy loader to skip loading on Expo Go and unsupported platforms.

## Validation Strategy
1. Run Expo Doctor and confirm schema validation passes.
2. Start Expo and verify app launches in Expo Go.
3. Login and navigate through Dashboard, Scan, Ledger, Sync, and Settings screens.
4. Confirm camera permission and QR scan flow still works.
5. Confirm app does not crash when P2P initialization runs on Expo Go.

## Validation Results (Current)
1. `npx --yes expo-doctor` passed with `17/17 checks passed. No issues detected!`.
2. Expo Metro starts successfully with `npx expo start --clear --port 8082` and provides Expo Go QR link.
3. In-app Expo Go P2P notice is implemented in Sync screen.
4. Bridgefy fallback telemetry is implemented in p2pService for Expo Go and unsupported platforms.

## Risk Notes
1. Removing usesCleartextTraffic means plain HTTP backend targets may fail in Android production builds unless handled with a proper network security config in native build setup.
2. Bridgefy remains disabled in Expo Go by design; this is expected behavior.

## Next Technical Step
Run on physical Expo Go device and complete manual smoke checklist in `mobile/README.md` for navigation, scan permission, and ledger refresh validation.
