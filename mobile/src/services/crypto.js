/**
 * PrahariPay Crypto Service
 * Interoperable ECDSA P-256 (SHA-256, DER) key generation, signing, and verification
 * matching backend app.core.security and app.services.settlement.payment_signature_payload.
 */

import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    canonicalPaymentPayload,
    generateP256KeypairFromSeed,
    signPayloadDER,
    verifyPayloadDER,
} from './paymentCrypto.mjs';

const keyStorageFor = (accountId) =>
    accountId ? `praharipay_keys:${accountId}` : 'praharipay_keys';

export { canonicalPaymentPayload };

export const generateKeys = async (accountId) => {
    const owner = accountId ?? await AsyncStorage.getItem('user_id');
    let keypair = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const seed = new Uint8Array(await Crypto.getRandomBytesAsync(32));
        try {
            keypair = generateP256KeypairFromSeed(seed);
            break;
        } catch {
            // Retry on astronomically rare out-of-range scalar
        }
    }
    if (!keypair) {
        throw new Error('Failed to generate P-256 keypair');
    }
    await AsyncStorage.setItem(keyStorageFor(owner), JSON.stringify(keypair));
    return keypair;
};

export const loadKeys = async (accountId) => {
    try {
        const owner = accountId ?? await AsyncStorage.getItem('user_id');
        const raw = await AsyncStorage.getItem(keyStorageFor(owner));
        return raw ? JSON.parse(raw) : { publicKey: null, privateKey: null };
    } catch {
        return { publicKey: null, privateKey: null };
    }
};

export const signTransaction = async (payload, privateKey) => {
    if (!privateKey) {
        throw new Error('ECDSA private key is required to sign offline payments');
    }
    const text = typeof payload === 'string' ? payload : canonicalPaymentPayload(payload);
    return signPayloadDER(text, privateKey);
};

export const verifySignature = async (payload, signature, publicKey) => {
    if (!signature || !publicKey) return false;
    const text = typeof payload === 'string' ? payload : canonicalPaymentPayload(payload);
    return verifyPayloadDER(text, signature, publicKey);
};
