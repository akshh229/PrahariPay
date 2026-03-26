// Gossip Service
// P2P transaction propagation via backend gossip endpoint

import axios from 'axios';
import { API_BASE_URL, API_TIMEOUT_MS } from './apiConfig';
import { generateUUID } from '../utils/uuid';

const gossipClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: API_TIMEOUT_MS,
});

export const broadcastTransaction = async (tx) => {
    try {
        const payload = {
            message_id: generateUUID(),
            transaction_id: tx.transaction_id,
            source_peer_id: tx.sender_id,
            payload: {
                amount: tx.amount,
                receiver_id: tx.receiver_id,
                timestamp: tx.timestamp,
            },
            hops: 1,
        };
        const response = await gossipClient.post('/gossip', payload);
        return response.data;
    } catch (error) {
        console.warn('Gossip broadcast failed (best-effort):', error?.message);
        return { propagated_to_peers: 0 };
    }
};

/**
 * Bridge: forward P2P-received transactions to the backend gossip layer.
 * Called during sync when device comes online.
 *
 * @param {Array} transactions - Transactions received via P2P mesh
 * @returns {{ forwarded: number, failed: number }}
 */
export const broadcastP2PReceivedToBackend = async (transactions) => {
    let forwarded = 0;
    let failed = 0;

    for (const tx of transactions) {
        try {
            const payload = {
                message_id: generateUUID(),
                transaction_id: tx.transaction_id,
                source_peer_id: tx.sender_id,
                payload: {
                    amount: tx.amount,
                    receiver_id: tx.receiver_id,
                    timestamp: tx.timestamp,
                    source: 'p2p_mesh',
                    p2p_received_at: tx.p2p_received_at,
                },
                hops: (tx.propagated_to_peers || 0) + 1,
            };
            await gossipClient.post('/gossip', payload);
            forwarded += 1;
        } catch (error) {
            console.warn('P2P→gossip bridge failed for tx:', tx.transaction_id?.slice(0, 8), error?.message);
            failed += 1;
        }
    }

    return { forwarded, failed };
};
