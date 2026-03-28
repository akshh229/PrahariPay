/**
 * PrahariPay P2P Service v2
 * Offline device-to-device transaction sync via Bluetooth Low Energy mesh.
 *
 * Architecture:
 *   - Each device runs as both Central (scanning) + Peripheral (advertising)
 *   - Central discovers nearby Peripherals and reads transactions
 *   - Peripheral advertises its userId and broadcasts transactions
 *   - Mesh relay: devices re-broadcast received txs to extend range
 *
 * Flow:
 *   initP2P(userId) → start BLE scanning + advertising
 *   broadcastTransaction(tx) → add to local service + broadcast to connected peers
 *   handleDiscoveredDevice() → connect + read characteristics + save txs
 *   stopP2P() → cleanup scanning + advertising
 */

import { BleManager } from 'react-native-ble-plx';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, PermissionsAndroid } from 'react-native';
import Constants from 'expo-constants';
import { getTransactions, saveTransaction, creditPendingBalance } from './ledgerService';
import { showPaymentNotification } from './notificationService';
import { generateUUID } from '../utils/uuid';

// ─── Constants ───────────────────────────────────────────────────────
const P2P_SERVICE_UUID = '0000ffff-0000-1000-8000-00805f9b34fb'; // Custom PrahariPay service
const TX_CHARACTERISTIC_UUID = '0000fffe-0000-1000-8000-00805f9b34fb'; // Transaction data
const USER_ID_CHARACTERISTIC_UUID = '0000fffd-0000-1000-8000-00805f9b34fb'; // User ID advertiser

const P2P_STATUS_KEY = 'praharipay_p2p_status';
const P2P_STATS_KEY = 'praharipay_p2p_stats';
const PRAHARI_TX_TYPE = 'PRAHARI_TX';
const PAYLOAD_VERSION = 1;
const MAX_TX_PAYLOAD_SIZE = 512; // bytes: chunk large txs if needed
const TX_RELAY_TTL = 3; // hops: how many times to relay

// ─── Module State ────────────────────────────────────────────────────
let bleManager = null;
let blePeripheral = null;
let currentUserId = null;
let isActive = false;
let isAdvertising = false;
let connectedPeers = new Map(); // { deviceId: { device, characteristics, userId } }
let discoveredDevices = new Set();
let scanSubscription = null;
let peripheralConfigured = false;

// ─── Stats tracking ──────────────────────────────────────────────────
let stats = {
    messagesSent: 0,
    messagesReceived: 0,
    duplicatesDropped: 0,
    peersConnected: 0,
    peersDisconnected: 0,
    lastBroadcast: null,
    lastReceived: null,
    txRelayed: 0,
};


// ─── Lifecycle ───────────────────────────────────────────────────────

/**
 * Initialize P2P mesh with Bluetooth. Call after user login.
 * @param {string} userId - Current logged-in user's ID
 */
export const initP2P = async (userId) => {
    if (isActive) {
        console.log('[P2P] Already active, skipping init');
        return;
    }

    currentUserId = userId;

    try {
        // Check platform support
        const supportedPlatform = Platform.OS === 'android' || Platform.OS === 'ios';
        if (!supportedPlatform) {
            console.warn('[P2P] BLE not supported on this platform');
            return;
        }

        // Check if running in Expo Go (no native BLE support)
        const appOwnership = Constants?.appOwnership || Constants?.executionEnvironment;
        const runningInExpoGo = appOwnership === 'expo' || appOwnership === 'storeClient';
        if (runningInExpoGo) {
            console.warn('[P2P] BLE not available in Expo Go, use dev-client for P2P');
            return;
        }

        // Request permissions
        if (Platform.OS === 'android') {
            const hasPermission = await requestBluetoothPermissions();
            if (!hasPermission) {
                console.warn('[P2P] Bluetooth permissions denied');
                return;
            }
        }

        // Initialize BLE manager
        if (!bleManager) {
            bleManager = new BleManager();
        }

        // Start as Central (scanner)
        await startScanning();

        // Start as Peripheral (advertiser)
        await startAdvertising(userId);

        isActive = true;
        await persistStatus();
        console.log('[P2P] BLE mesh initialized for user:', userId);
    } catch (error) {
        console.warn('[P2P] Failed to initialize:', error?.message);
        isActive = false;
    }
};

/**
 * Stop P2P mesh. Call on logout or app going to deep background.
 */
export const stopP2P = async () => {
    if (!isActive) {
        return;
    }

    try {
        await stopScanning();
        await stopAdvertising();
        await disconnectAllPeers();

        isActive = false;
        isAdvertising = false;
        connectedPeers.clear();
        discoveredDevices.clear();
    } catch (error) {
        console.warn('[P2P] Error stopping:', error?.message);
    }

    await persistStatus();
    console.log('[P2P] Mesh stopped');
};

/**
 * Check if P2P is currently active.
 */
export const isP2PActive = () => isActive;

/**
 * Get current P2P status for UI display.
 */
export const getP2PStatus = () => ({
    active: isActive,
    nearbyPeers: connectedPeers.size,
    userId: currentUserId,
    advertising: isAdvertising,
    stats: { ...stats },
});

export const getP2PDeliveryReadiness = () => {
    const nearbyPeers = connectedPeers.size;
    const canDeliverNow = isActive && nearbyPeers > 0;

    if (canDeliverNow) {
        return {
            canDeliverNow: true,
            reason: 'ready',
            nearbyPeers,
        };
    }

    if (!isActive) {
        return {
            canDeliverNow: false,
            reason: 'p2p_inactive',
            nearbyPeers,
        };
    }

    return {
        canDeliverNow: false,
        reason: 'no_peers',
        nearbyPeers,
    };
};

// ─── Sending ─────────────────────────────────────────────────────────

/**
 * Broadcast a transaction to nearby peers via BLE mesh.
 * Best-effort: failures are logged but not thrown.
 *
 * @param {Object} tx - Transaction object from the local ledger
 * @returns {{ propagated: boolean, peerCount: number }}
 */
export const broadcastTransaction = async (tx) => {
    if (!isActive) {
        console.log('[P2P] Not active, skipping broadcast');
        return { propagated: false, peerCount: 0 };
    }

    try {
        const payload = JSON.stringify({
            type: PRAHARI_TX_TYPE,
            version: PAYLOAD_VERSION,
            message_id: generateUUID(),
            relay_ttl: TX_RELAY_TTL,
            transaction: {
                transaction_id: tx.transaction_id,
                sender_id: tx.sender_id,
                receiver_id: tx.receiver_id,
                merchant_id: tx.merchant_id,
                invoice_id: tx.invoice_id || '',
                amount: tx.amount,
                timestamp: tx.timestamp,
                token_id: tx.token_id,
                signature: tx.signature,
                propagated_to_peers: (tx.propagated_to_peers || 0) + 1,
                synced: false,
            },
        });

        // Broadcast to all connected peers immediately via central->peripheral writes
        let broadcastCount = 0;
        for (const [deviceId, peerInfo] of connectedPeers.entries()) {
            try {
                await broadcastToDevice(peerInfo, payload);
                broadcastCount += 1;
            } catch (e) {
                console.warn(`[P2P] Failed to broadcast to ${deviceId}:`, e?.message);
            }
        }

        // Also notify any centrals subscribed to our peripheral TX characteristic.
        const notifiedPeers = await notifySubscribedPeers(payload);
        broadcastCount = Math.max(broadcastCount, notifiedPeers);

        stats.messagesSent += 1;
        stats.lastBroadcast = new Date().toISOString();
        await persistStats();

        console.log(
            '[P2P] Broadcast tx:',
            tx.transaction_id.slice(0, 8),
            'to',
            broadcastCount,
            'peers'
        );
        return { propagated: broadcastCount > 0, peerCount: broadcastCount };
    } catch (error) {
        console.warn('[P2P] Broadcast failed:', error?.message);
        return { propagated: false, peerCount: 0 };
    }
};

/**
 * Send transaction payload to a specific connected device.
 */
const broadcastToDevice = async (peerInfo, payload) => {
    const { device, characteristics } = peerInfo;
    if (!device || !characteristics?.tx) {
        throw new Error('Device or TX characteristic not available');
    }

    // Split large payloads into chunks
    const chunks = chunkPayload(payload);
    for (const chunk of chunks) {
        const base64chunk = Buffer.from(chunk).toString('base64');
        await device.writeCharacteristicWithResponseForService(
            P2P_SERVICE_UUID,
            TX_CHARACTERISTIC_UUID,
            base64chunk
        );
    }
};

// ─── Scanning & Discovery ─────────────────────────────────────────────

/**
 * Start scanning for nearby BLE devices advertising PrahariPay service.
 */
const startScanning = async () => {
    try {
        console.log('[P2P] Starting BLE scan...');

        // Scan for devices with our custom service UUID
        scanSubscription = bleManager.startDeviceScan(
            [P2P_SERVICE_UUID],
            { matchMode: null },
            (error, device) => {
                if (error) {
                    console.warn('[P2P] Scan error:', error?.message);
                    return;
                }

                if (device && device.id) {
                    handleDiscoveredDevice(device);
                }
            }
        );

        console.log('[P2P] Scan started');
    } catch (error) {
        console.warn('[P2P] Failed to start scanning:', error?.message);
    }
};

/**
 * Stop scanning for devices.
 */
const stopScanning = async () => {
    try {
        if (scanSubscription) {
            scanSubscription.remove();
            scanSubscription = null;
        }
        await bleManager?.stopDeviceScan();
        console.log('[P2P] Scan stopped');
    } catch (error) {
        console.warn('[P2P] Error stopping scan:', error?.message);
    }
};

/**
 * Handle a newly discovered BLE device.
 * Connect and read transaction characteristics.
 */
const handleDiscoveredDevice = async (device) => {
    try {
        // Skip if already connected
        if (connectedPeers.has(device.id)) {
            return;
        }

        // Avoid rapid re-connection attempts
        if (discoveredDevices.has(device.id)) {
            return;
        }
        discoveredDevices.add(device.id);

        console.log('[P2P] Discovered device:', device.id);

        // Connect
        const connectedDevice = await device.connect();

        // Discover services & characteristics
        await connectedDevice.discoverAllServicesAndCharacteristics();

        let peerUserId = extractPeerUserIdFromName(connectedDevice?.name || device?.name);
        if (!peerUserId) {
            try {
                const userIdChar = await connectedDevice.readCharacteristicForService(
                    P2P_SERVICE_UUID,
                    USER_ID_CHARACTERISTIC_UUID
                );

                peerUserId =
                    userIdChar.value &&
                    Buffer.from(userIdChar.value, 'base64').toString('utf8');
            } catch {
                peerUserId = null;
            }
        }

        console.log('[P2P] Connected to peer:', peerUserId, '(', device.id, ')');

        // Store connection
        connectedPeers.set(device.id, {
            device: connectedDevice,
            characteristics: {
                tx: TX_CHARACTERISTIC_UUID,
            },
            userId: peerUserId,
            connectedAt: new Date().toISOString(),
        });

        stats.peersConnected += 1;

        // Subscribe to transaction updates (if supported)
        try {
            await connectedDevice.monitorCharacteristicForService(
                P2P_SERVICE_UUID,
                TX_CHARACTERISTIC_UUID,
                (error, characteristic) => {
                    if (error) {
                        console.warn('[P2P] Monitor error:', error?.message);
                        return;
                    }
                    if (characteristic?.value) {
                        handleIncomingTransaction(characteristic.value);
                    }
                }
            );
        } catch (e) {
            console.log('[P2P] Monitoring not supported, will use polling');
        }

        // Persist stats
        await persistStats();
    } catch (error) {
        console.warn('[P2P] Error handling discovered device:', error?.message);
        discoveredDevices.delete(device.id);
    }
};

/**
 * Disconnect all connected peers.
 */
const disconnectAllPeers = async () => {
    for (const [deviceId, peerInfo] of connectedPeers.entries()) {
        try {
            await peerInfo.device.cancelConnection();
            stats.peersDisconnected += 1;
        } catch (e) {
            console.warn(`[P2P] Error disconnecting ${deviceId}:`, e?.message);
        }
    }
    connectedPeers.clear();
};

// ─── Receiving ───────────────────────────────────────────────────────

/**
 * Handle incoming transaction data from a connected peer.
 *
 * @param {string} base64Data - Base64-encoded transaction payload
 */
const handleIncomingTransaction = async (base64Data) => {
    try {
        const rawData = Buffer.from(base64Data, 'base64').toString('utf8');
        const payload = JSON.parse(rawData);

        // 1. Type check
        if (payload?.type !== PRAHARI_TX_TYPE) {
            return;
        }

        // 2. Version check
        if (payload.version > PAYLOAD_VERSION) {
            console.warn('[P2P] Received newer payload version:', payload.version);
        }

        const tx = payload.transaction;
        if (!tx || !tx.transaction_id) {
            console.warn('[P2P] Malformed transaction, dropping');
            return;
        }

        // 3. Relevance check
        if (tx.receiver_id !== currentUserId && tx.sender_id !== currentUserId) {
            // Not ours, but relay to extend mesh range
            if (payload.relay_ttl > 0) {
                payload.relay_ttl -= 1;
                const relayPayload = JSON.stringify(payload);
                for (const [, peerInfo] of connectedPeers.entries()) {
                    try {
                        await broadcastToDevice(peerInfo, relayPayload);
                        stats.txRelayed += 1;
                    } catch (e) {
                        // Silently fail on relay
                    }
                }
            }
            return;
        }

        // 4. Deduplication
        const existingTxs = await getTransactions();
        const alreadyExists = existingTxs.some((existing) => existing.transaction_id === tx.transaction_id);

        if (alreadyExists) {
            stats.duplicatesDropped += 1;
            return;
        }

        // 5. Save to local ledger
        const enrichedTx = {
            ...tx,
            received_via_p2p: true,
            p2p_received_at: new Date().toISOString(),
            synced: false,
            status: 'pending_p2p',
        };

        await saveTransaction(enrichedTx);
        console.log('[P2P] Saved incoming tx:', tx.transaction_id.slice(0, 8));

        // 6. Credit balance & notify if receiver
        if (tx.receiver_id === currentUserId) {
            await creditPendingBalance(tx.amount);
            await showPaymentNotification({
                senderId: tx.sender_id,
                amount: tx.amount,
                transactionId: tx.transaction_id,
            });
        }

        stats.messagesReceived += 1;
        stats.lastReceived = new Date().toISOString();
        await persistStats();
    } catch (error) {
        console.warn('[P2P] Error processing incoming transaction:', error?.message);
    }
};

// ─── Advertising ──────────────────────────────────────────────────────

/**
 * Start advertising as a BLE peripheral with our custom service.
 */
const startAdvertising = async (userId) => {
    try {
        blePeripheral = loadBlePeripheralModule();
        if (!blePeripheral) {
            console.warn('[P2P] Peripheral module unavailable in this build');
            isAdvertising = false;
            return;
        }

        if (!peripheralConfigured) {
            blePeripheral.addService(P2P_SERVICE_UUID, true);

            // Permissions: read + write; properties: read + write + notify
            if (Platform.OS === 'ios') {
                blePeripheral.addCharacteristicToService(
                    P2P_SERVICE_UUID,
                    TX_CHARACTERISTIC_UUID,
                    17,
                    26,
                    ''
                );
                blePeripheral.addCharacteristicToService(
                    P2P_SERVICE_UUID,
                    USER_ID_CHARACTERISTIC_UUID,
                    1,
                    2,
                    userId
                );
            } else {
                blePeripheral.addCharacteristicToService(P2P_SERVICE_UUID, TX_CHARACTERISTIC_UUID, 17, 26);
                blePeripheral.addCharacteristicToService(P2P_SERVICE_UUID, USER_ID_CHARACTERISTIC_UUID, 1, 2);
            }

            peripheralConfigured = true;
        }

        // Encode user id into advertised name so peers can identify sender without a read.
        const shortUser = String(userId || '').slice(0, 16);
        blePeripheral.setName(`PPAY_${shortUser}`);

        await blePeripheral.start();
        console.log('[P2P] Advertising as:', userId);
        isAdvertising = true;
    } catch (error) {
        console.warn('[P2P] Failed to start peripheral advertising:', error?.message);
        isAdvertising = false;
    }
};

/**
 * Stop advertising.
 */
const stopAdvertising = async () => {
    try {
        if (blePeripheral && typeof blePeripheral.stop === 'function') {
            blePeripheral.stop();
        }
    } catch (error) {
        console.warn('[P2P] Failed to stop peripheral advertising:', error?.message);
    } finally {
        isAdvertising = false;
    }
};

// ─── Permissions ──────────────────────────────────────────────────────

/**
 * Request required Bluetooth permissions on Android.
 */
const requestBluetoothPermissions = async () => {
    if (Platform.OS !== 'android') {
        return true;
    }

    try {
        const granted = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        ]);

        const allGranted = Object.values(granted).every(
            (status) => status === PermissionsAndroid.RESULTS.GRANTED
        );

        return allGranted;
    } catch (error) {
        console.warn('[P2P] Permission request error:', error?.message);
        return false;
    }
};

// ─── Utilities ────────────────────────────────────────────────────────

/**
 * Split large payloads into chunks for BLE writing.
 * BLE characteristic writes are typically limited to 512 bytes.
 */
const chunkPayload = (payload) => {
    const payloadSize = Buffer.byteLength(payload, 'utf8');
    if (payloadSize <= MAX_TX_PAYLOAD_SIZE) {
        return [payload];
    }

    const chunks = [];
    let offset = 0;
    while (offset < payloadSize) {
        const size = Math.min(MAX_TX_PAYLOAD_SIZE, payloadSize - offset);
        chunks.push(payload.slice(offset, offset + size));
        offset += size;
    }
    return chunks;
};

const notifySubscribedPeers = async (payload) => {
    if (!blePeripheral || typeof blePeripheral.sendNotificationToDevices !== 'function') {
        return 0;
    }

    try {
        const data = Array.from(Buffer.from(payload, 'utf8')).map((value) =>
            value > 127 ? value - 256 : value
        );

        blePeripheral.sendNotificationToDevices(P2P_SERVICE_UUID, TX_CHARACTERISTIC_UUID, data);
        return connectedPeers.size;
    } catch (error) {
        console.warn('[P2P] Peripheral notify failed:', error?.message);
        return 0;
    }
};

const loadBlePeripheralModule = () => {
    try {
        const mod = require('react-native-ble-peripheral');
        return mod?.default || mod;
    } catch {
        return null;
    }
};

const extractPeerUserIdFromName = (name) => {
    if (!name || typeof name !== 'string') {
        return null;
    }
    if (!name.startsWith('PPAY_')) {
        return null;
    }
    return name.slice(5) || null;
};

const persistStatus = async () => {
    try {
        await AsyncStorage.setItem(
            P2P_STATUS_KEY,
            JSON.stringify({
                active: isActive,
                nearbyPeers: connectedPeers.size,
                userId: currentUserId,
            })
        );
    } catch (e) {
        console.warn('[P2P] Failed to persist status:', e?.message);
    }
};

const persistStats = async () => {
    try {
        await AsyncStorage.setItem(P2P_STATS_KEY, JSON.stringify(stats));
    } catch (e) {
        console.warn('[P2P] Failed to persist stats:', e?.message);
    }
};

// ─── Export for Testing ───────────────────────────────────────────────
export const __testApi__ = {
    handleIncomingTransaction,
    chunkPayload,
};
