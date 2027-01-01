// Gossip Service
// Authenticated receipt copy propagation via backend gossip endpoint

import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, API_TIMEOUT_MS } from './apiConfig';
import { accessTokenFor } from './authService';
import { generateUUID } from '../utils/uuid';
import { buildGossipPayload } from './gossipPayload.mjs';

const gossipClient = axios.create({
    baseURL: API_BASE_URL,
    timeout: API_TIMEOUT_MS,
});

async function postAuthenticatedGossip(body, accountId) {
    const token = await accessTokenFor(accountId);
    const send = (accessToken) =>
        gossipClient.post('/gossip', body, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
    return send(token).catch(async (error) => {
        if (error.response?.status !== 401) throw error;
        return send(await accessTokenFor(accountId, true));
    });
}

export const broadcastTransaction = async (tx) => {
    try {
        const accountId = await AsyncStorage.getItem('user_id');
        const payload = buildGossipPayload(tx, accountId, generateUUID(), 1);
        if (!payload) {
            return { propagated_to_peers: 0 };
        }
        const response = await postAuthenticatedGossip(payload, accountId);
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
    const accountId = await AsyncStorage.getItem('user_id');
    if (!accountId) {
        return { forwarded: 0, failed: transactions.length };
    }

    for (const tx of transactions) {
        try {
            const payload = buildGossipPayload(tx, accountId, generateUUID());
            if (!payload) {
                failed += 1;
                continue;
            }
            await postAuthenticatedGossip(payload, accountId);
            forwarded += 1;
        } catch (error) {
            console.warn('P2P→gossip bridge failed for tx:', tx.transaction_id?.slice(0, 8), error?.message);
            failed += 1;
        }
    }

    return { forwarded, failed };
};
