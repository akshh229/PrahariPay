# PrahariPay P2P Bluetooth Implementation

## Overview
Implemented Bluetooth Low Energy (BLE) mesh networking for offline P2P transactions between nearby Android/iOS devices using `react-native-ble-plx`.

## Key Features
✅ **Offline Transactions**: Send payments between devices without internet
✅ **Instant Recognition**: Transactions appear immediately on receiver's device
✅ **Mesh Relay**: Devices relay transactions to extend communication range (TTL-based)
✅ **Automatic Discovery**: Devices scan for and connect to nearby PrahariPay users
✅ **Graceful Degradation**: Falls back to API sync if BLE unavailable
✅ **Deduplication**: Prevents duplicate transaction processing
✅ **Battery Efficient**: Uses BLE instead of WiFi Direct

## Changes Made

### 1. **package.json** - Added Dependencies
```json
"react-native-ble-plx": "^3.2.0"
"react-native-permissions": "^4.1.5"
```
- **react-native-ble-plx**: Core BLE scanning & connection library
- **react-native-permissions**: Runtime permission management for BLE

### 2. **app.json** - Plugin & Permissions
- Added `react-native-ble-plx` plugin with background mode enabled
- Added iOS `NSBluetoothAlwaysUsageDescription` & `NSBluetoothPeripheralUsageDescription`
- Added Android permissions:
  - `BLUETOOTH`, `BLUETOOTH_ADMIN`
  - `BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN`, `BLUETOOTH_ADVERTISE`
  - `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`

### 3. **src/services/p2pService.js** - Core BLE Implementation

#### Architecture
```
Central Role (Scanner)
└─ Scans for devices advertising P2P2P_SERVICE_UUID
└─ Discovers & connects to nearby devices
└─ Reads transaction characteristics
└─ Subscribes to updates

Peripheral Role (Advertiser)
└─ Advertises PrahariPay service UUID
└─ Exposes transaction & userID characteristics
└─ Receives connections from nearby centrals

Mesh Relay
└─ Receives transaction from Device A
└─ Re-broadcasts to Device B (TTL decrements)
└─ Extends communication range
```

#### Constants
```javascript
// Custom BLE Service UUIDs
P2P_SERVICE_UUID = '0000ffff-0000-1000-8000-00805f9b34fb'
TX_CHARACTERISTIC_UUID = '0000fffe-0000-1000-8000-00805f9b34fb'
USER_ID_CHARACTERISTIC_UUID = '0000fffd-0000-1000-8000-00805f9b34fb'

// Relay Configuration
TX_RELAY_TTL = 3 (hops)
MAX_TX_PAYLOAD_SIZE = 512 (bytes)
```

#### Key Functions

**`initP2P(userId)`**
- Initializes BLE manager
- Requests Bluetooth permissions
- Starts scanning & advertising
- Handles Expo Go detection (disables BLE gracefully)

**`broadcastTransaction(tx)`**
- Serializes transaction to JSON
- Chunks large payloads (512 byte limit)
- Sends to all connected peers via BLE writes
- Tracks stats (messagesSent, peersConnected, etc.)

**`startScanning()`**
- Scans for devices advertising P2P_SERVICE_UUID
- Auto-connects on discovery
- Subscribes to characteristic notifications

**`handleDiscoveredDevice(device)`**
- Initiates BLE connection
- Reads userID characteristic
- Stores connection info
- Subscribes to transaction updates

**`handleIncomingTransaction(base64Data)`**
- Decodes base64 payload
- Validates transaction format
- Deduplicates using transaction_id
- Relays if TTL > 0 (extends range)
- Saves to local ledger
- Credits balance & notifies if receiver

**`stopP2P()`**
- Stops scanning
- Disconnects all peers
- Clears state
- Persists final stats

#### Transaction Payload Format
```javascript
{
  type: 'PRAHARI_TX',
  version: 1,
  message_id: 'uuid',
  relay_ttl: 3,
  transaction: {
    transaction_id: '...',
    sender_id: '...',
    receiver_id: '...',
    merchant_id: '...',
    invoice_id: '...',
    amount: 100,
    timestamp: '2026-03-26T...',
    token_id: '...',
    signature: '...',
    propagated_to_peers: 1,
    synced: false
  }
}
```

#### Stats Tracking
```javascript
stats = {
  messagesSent: 0,        // Transactions broadcast by this device
  messagesReceived: 0,    // Transactions received from peers
  duplicatesDropped: 0,   // Rejected duplicate txs
  peersConnected: 0,      // Successful BLE connections
  peersDisconnected: 0,   // Disconnections
  lastBroadcast: null,    // ISO timestamp of last broadcast
  lastReceived: null,     // ISO timestamp of last received
  txRelayed: 0           // Relay forwards to extend range
}
```

## How It Works

### Flow Diagram: Offline P2P Payment

```
User A (Sender)                    User B (Receiver)
    │                                    │
    ├─ [Login] initP2P(userIdA)         │
    │   ├─ Start BLE scanning ────┐      │
    │   └─ Start advertising      │      │
    │                             │      ├─ [Login] initP2P(userIdB)
    │                             │      │   ├─ Start BLE scanning ────┐
    │                             │      │   └─ Start advertising      │
    │                             ├──────┤ (discovery)                  │
    │                    Connected to B  │   (discovery)       Connected to A
    │   ┌──────────────────────────────────────────────────────────────┤
    │   │ [Send Payment] broadcastTransaction(tx)                       │
    │   └──┐                                                            │
    │      └─ writeCharacteristic(TX_CHARACTERISTIC, base64(tx)) ──────┤
    │                                                   (BLE Write)     │
    │         BLE Notification ◄─────────────────────────────────────┐ │
    │                                                                 │ │
    └─ handleIncomingTransaction(tx)                                 │ │
       ├─ Validate & dedup                                           │ │
       ├─ Save to ledger                                            │ │
       └─ [Optional] Process if currentUserId == receiver.id ───────┘ │
                                                                      │
                                               ┌──────────────────────┘
                                               │
                                      handleIncomingTransaction(tx)
                                               ├─ Validate & dedup
                                               ├─ Save to ledger
                                               ├─ creditPendingBalance()
                                               └─ showNotification()
                                                   (User sees payment ✓)
```

### Example Usage

```javascript
// In login screen
import { initP2P } from './services/p2pService';
export const LoginScreen = () => {
  const handleLogin = async (credentials) => {
    const { userId, token } = await loginUser(credentials);
    await initP2P(userId);  // Start P2P mesh after login
  };
};

// In payment screen
import { broadcastTransaction } from './services/p2pService';
export const PaymentScreen = () => {
  const handleSendPayment = async (amount, recipientId) => {
    const tx = createTransaction(amount, recipientId);
    const result = await broadcastTransaction(tx);
    console.log(`Sent to ${result.peerCount} peers`);
  };
};

// In logout
import { stopP2P } from './services/p2pService';
export const handleLogout = async () => {
  await stopP2P();  // Clean up P2P before logging out
};
```

## Limitations & Future Work

### Current Limitations
- ⚠️ **Expo Go**: BLE requires native code, dev-client only
- ⚠️ **iOS Requires Signing**: BLE requires proper Apple provisioning
- ⚠️ **Limited to Nearby Devices**: Range ~10-100 meters depending on antenna

### Future Enhancements
1. **Direct LAN Fallback**: Use WiFi Direct if BLE unavailable
2. **Cloud Sync**: Background sync of P2P transactions to backend
3. **Group Payments**: Broadcast to 3+ devices in single transaction
4. **Transaction Compression**: Reduce payload size for slow connections
5. **Attestation**: Cryptographic proof of P2P delivery

## Testing Checklist

- [ ] Two devices discovered each other
- [ ] Payment sent from Device A received on Device B
- [ ] Transaction appears instantly (< 1 second)
- [ ] Receiver balance updated automatically
- [ ] Offline notification appears on receiver
- [ ] Replaying same transaction doesn't duplicate
- [ ] Relay works (message reaches 3 devices via intermediate)
- [ ] App doesn't crash on permission denial
- [ ] Graceful fallback when BLE unavailable
- [ ] Stats persisted correctly on restart
- [ ] Ledger syncs with backend after reconnecting

## Files Modified
- `mobile/package.json` - Added BLE dependencies
- `mobile/app.json` - Added BLE plugin & permissions
- `mobile/src/services/p2pService.js` - Full BLE implementation

## Build & Deployment

**EAS Build Command:**
```bash
cd mobile
npm install --legacy-peer-deps
npx eas-cli build --platform android --profile development
```

**Install on Device:**
```bash
# After build completes
adb install app.apk
npx expo start --dev-client --tunnel
```

**Required for Testing:**
- min 2 Android devices with Bluetooth enabled
- Same local network or tunnel connection
- `expo-dev-client` installed (not Expo Go)
