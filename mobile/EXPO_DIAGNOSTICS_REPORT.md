# Expo Diagnostics Report

Date: 2026-03-26

## 1) Expo Doctor
Command:

```powershell
npx --yes expo-doctor
```

Result:

- 17/17 checks passed.
- No issues detected.

## 2) Expo Start
Command:

```powershell
npx expo start --clear --port 8082
```

Result:

- Project starts successfully.
- Metro bundler starts successfully.
- Expo Go QR endpoint is generated:
  - exp://172.21.163.162:8082

## 3) Notes

- Port 8081 was already in use in this environment, so startup validation was done on port 8082.
- Physical device interaction is still required for manual UX flow verification (login navigation, camera scan permission flow, ledger refresh rendering).

## 4) Backend Reachability Follow-up

Command used:

```powershell
f:/PrahariPay/.venv/Scripts/python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Verification:

- Backend docs are reachable at `http://127.0.0.1:8000/docs` from this machine.
- If Expo Go still reports backend unreachable on device, verify phone and laptop are on the same LAN and that firewall allows inbound TCP `8000`.
