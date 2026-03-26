/**
 * PrahariPay P2P Service
 * Offline device-to-device transaction sync via Bridgefy BLE mesh.
 *
 * Architecture:
 *   initP2P(userId)  →  starts Bridgefy, registers message listener
 *   broadcastTransaction(tx)  →  serializes + sends to mesh
 *   onP2PMessageReceived(data) →  dedup → save → notify → credit balance
 *   stopP2P()  →  teardown on logout / app background
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getTransactions, saveTransaction, creditPendingBalance } from './ledgerService';
import { showPaymentNotification } from './notificationService';
import { generateUUID } from '../utils/uuid';

// ─── Constants ───────────────────────────────────────────────────────
const P2P_STATUS_KEY = 'praharipay_p2p_status';
const P2P_STATS_KEY = 'praharipay_p2p_stats';
const P2P_FALLBACK_KEY = 'praharipay_p2p_fallback';
const PRAHARI_TX_TYPE = 'PRAHARI_TX';
const PAYLOAD_VERSION = 1;

// ─── Module State ────────────────────────────────────────────────────
let bridgefyInstance = null;
let currentUserId = null;
let isActive = false;
let nearbyPeerCount = 0;
let messageListener = null;

// ─── Stats tracking ──────────────────────────────────────────────────
let stats = {
    messagesSent: 0,
    messagesReceived: 0,
    duplicatesDropped: 0,
    lastBroadcast: null,
    lastReceived: null,
};

// ─── Lifecycle ───────────────────────────────────────────────────────

/**
 * Initialize P2P mesh. Call after user login.
 * @param {string} userId - Current logged-in user's ID
 */
export const initP2P = async (userId) => {
    if (isActive) {
        console.log('[P2P] Already active, skipping init');
        return;
    }

    currentUserId = userId;

    try {
        // Dynamic import so the app doesn't crash if Bridgefy isn't available
        // (e.g., running in Expo Go or web)
        const Bridgefy = await loadBridgefy();
        if (!Bridgefy) {
            console.warn('[P2P] Bridgefy not available on this platform');
            return;
        }

        bridgefyInstance = Bridgefy;

        // Initialize Bridgefy with a unique user identifier
        await bridgefyInstance.initialize(userId);

        // Start advertising and scanning for nearby peers
        await bridgefyInstance.start();

        // Register message listener
        messageListener = bridgefyInstance.addListener('onMessageReceived', (event) => {
            handleIncomingMessage(event.data || event.message);
        });

        // Track nearby peers
        bridgefyInstance.addListener('onDeviceConnected', () => {
            nearbyPeerCount += 1;
        });

        bridgefyInstance.addListener('onDeviceDisconnected', () => {
            nearbyPeerCount = Math.max(0, nearbyPeerCount - 1);
        });

        isActive = true;
        await persistStatus();
        console.log('[P2P] Mesh initialized for user:', userId);
    } catch (error) {
        console.warn('[P2P] Failed to initialize:', error?.message);
        // P2P is best-effort; app continues without it
    }
};

/**
 * Stop P2P mesh. Call on logout or app going to deep background.
 */
export const stopP2P = async () => {
    if (!isActive || !bridgefyInstance) {
        return;
    }

    try {
        if (messageListener) {
            messageListener.remove();
            messageListener = null;
        }
        await bridgefyInstance.stop();
        bridgefyInstance = null;
    } catch (error) {
        console.warn('[P2P] Error stopping:', error?.message);
    }

    isActive = false;
    nearbyPeerCount = 0;
    currentUserId = null;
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
    nearbyPeers: nearbyPeerCount,
    userId: currentUserId,
    stats: { ...stats },
});

// ─── Sending ─────────────────────────────────────────────────────────

/**
 * Broadcast a transaction to nearby peers via BLE mesh.
 * Best-effort: failures are logged but not thrown.
 *
 * @param {Object} tx - Transaction object from the local ledger
 * @returns {{ propagated: boolean, peerCount: number }}
 */
export const broadcastTransaction = async (tx) => {
    if (!isActive || !bridgefyInstance) {
        console.log('[P2P] Not active, skipping broadcast');
        return { propagated: false, peerCount: 0 };
    }

    try {
        const payload = JSON.stringify({
            type: PRAHARI_TX_TYPE,
            version: PAYLOAD_VERSION,
            message_id: generateUUID(),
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

        // Broadcast to all nearby peers (mesh mode)
        await bridgefyInstance.send(payload, { mode: 'broadcast' });

        stats.messagesSent += 1;
        stats.lastBroadcast = new Date().toISOString();
        await persistStats();

        console.log('[P2P] Broadcast tx:', tx.transaction_id.slice(0, 8));
        return { propagated: true, peerCount: nearbyPeerCount };
    } catch (error) {
        console.warn('[P2P] Broadcast failed:', error?.message);
        return { propagated: false, peerCount: 0 };
    }
};

// ─── Receiving ───────────────────────────────────────────────────────

/**
 * Handle an incoming P2P message. Called by the Bridgefy listener.
 * Validates, deduplicates, saves to ledger, and triggers notification.
 *
 * @param {string} rawData - Raw JSON string from mesh
 */
const handleIncomingMessage = async (rawData) => {
    try {
        // 1. Parse
        const payload = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;

        // 2. Type check
        if (payload?.type !== PRAHARI_TX_TYPE) {
            return; // Not a PrahariPay message
        }

        // 3. Version check
        if (payload.version > PAYLOAD_VERSION) {
            console.warn('[P2P] Received newer payload version:', payload.version);
            // Still try to process — forward compatibility
        }

        const tx = payload.transaction;
        if (!tx || !tx.transaction_id || !tx.sender_id || !tx.receiver_id) {
            console.warn('[P2P] Malformed transaction payload, dropping');
            return;
        }

        // 4. Relevance check — only process if we're the receiver or sender
        if (tx.receiver_id !== currentUserId && tx.sender_id !== currentUserId) {
            // Not ours, but we can relay (Bridgefy handles this automatically in mesh mode)
            return;
        }

        // 5. Deduplication
        const existingTxs = await getTransactions();
        const alreadyExists = existingTxs.some(
            (existing) => existing.transaction_id === tx.transaction_id
        );

        if (alreadyExists) {
            stats.duplicatesDropped += 1;
            return; // Already have this transaction
        }

        // 6. Save to local ledger with P2P metadata
        const enrichedTx = {
            ...tx,
            received_via_p2p: true,
            p2p_received_at: new Date().toISOString(),
            synced: false, // Still needs backend verification
            status: 'pending_p2p', // Will be confirmed after backend sync
        };

        await saveTransaction(enrichedTx);
        console.log('[P2P] Saved incoming tx:', tx.transaction_id.slice(0, 8));

        // 7. Credit pending balance if we're the receiver
        if (tx.receiver_id === currentUserId) {
            await creditPendingBalance(tx.amount);

            // 8. Trigger local notification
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
        console.warn('[P2P] Error processing incoming message:', error?.message);
        // Silently drop malformed messages
    }
};

// ─── Helpers ─────────────────────────────────────────────────────────

/**
 * Dynamically load Bridgefy to avoid crashes on unsupported platforms.
 */
const loadBridgefy = async () => {
    try {
        // Expo Go cannot load custom native Bridgefy modules.
        const appOwnership = Constants?.appOwnership || Constants?.executionEnvironment;
        const runningInExpoGo = appOwnership === 'expo' || appOwnership === 'storeClient';
        const supportedPlatform = Platform.OS === 'android' || Platform.OS === 'ios';

        if (runningInExpoGo || !supportedPlatform) {
            await recordFallbackReason(
                runningInExpoGo ? 'expo_go' : 'unsupported_platform',
                appOwnership || Platform.OS
            );
            return null;
        }

        const mod = require('bridgefy-react-native');
        return mod.default || mod;
    } catch (e) {
        console.warn('[P2P] Bridgefy module not found:', e?.message);
        return null;
    }
};

const persistStatus = async () => {
    try {
        await AsyncStorage.setItem(
            P2P_STATUS_KEY,
            JSON.stringify({ active: isActive, nearbyPeers: nearbyPeerCount })
        );
    } catch {}
};

const persistStats = async () => {
    try {
        await AsyncStorage.setItem(P2P_STATS_KEY, JSON.stringify(stats));
    } catch {}
};

const recordFallbackReason = async (reason, context) => {
    try {
        const raw = await AsyncStorage.getItem(P2P_FALLBACK_KEY);
        const fallback = raw
            ? JSON.parse(raw)
            : { count: 0, lastReason: null, lastContext: null, lastAt: null };

        fallback.count += 1;
        fallback.lastReason = reason;
        fallback.lastContext = context;
        fallback.lastAt = new Date().toISOString();

        await AsyncStorage.setItem(P2P_FALLBACK_KEY, JSON.stringify(fallback));
        console.log(`[P2P] Bridgefy fallback triggered: ${reason}`);
    } catch {}
};

export const getP2PFallbackStats = async () => {
    try {
        const raw = await AsyncStorage.getItem(P2P_FALLBACK_KEY);
        return raw
            ? JSON.parse(raw)
            : { count: 0, lastReason: null, lastContext: null, lastAt: null };
    } catch {
        return { count: 0, lastReason: null, lastContext: null, lastAt: null };
    }
};

/**
 * Load persisted stats (call on app start for UI display).
 */
export const loadPersistedStats = async () => {
    try {
        const raw = await AsyncStorage.getItem(P2P_STATS_KEY);
        if (raw) {
            stats = { ...stats, ...JSON.parse(raw) };
        }
    } catch {}
    return { ...stats };
};
