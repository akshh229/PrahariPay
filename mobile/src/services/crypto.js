/**
 * PrahariPay Crypto Service
 * ECDSA key generation and transaction signing.
 *
 * MVP: Uses expo-crypto for SHA-256 hashing + HMAC-based signature simulation.
 * Production: Should use react-native-quick-crypto or backend-delegated ECDSA.
 */

import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS_STORAGE_KEY = 'praharipay_keys';

// ─── Key Management ──────────────────────────────────────────────────

/**
 * Generate a simulated ECDSA keypair.
 * In production, replace with real ECDSA (secp256k1).
 * For MVP, we generate random hex strings as key material.
 */
export const generateKeys = async () => {
    try {
        // Generate 32 random bytes for each key
        const privateKeyBytes = await Crypto.getRandomBytesAsync(32);
        const publicKeyBytes = await Crypto.getRandomBytesAsync(32);

        const privateKey = Array.from(new Uint8Array(privateKeyBytes))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        const publicKey = Array.from(new Uint8Array(publicKeyBytes))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

        await AsyncStorage.setItem(
            KEYS_STORAGE_KEY,
            JSON.stringify({ publicKey, privateKey })
        );

        return { publicKey, privateKey };
    } catch (error) {
        console.warn('[Crypto] Key generation failed:', error?.message);
        return { publicKey: null, privateKey: null };
    }
};

/**
 * Load stored keys.
 */
export const loadKeys = async () => {
    try {
        const raw = await AsyncStorage.getItem(KEYS_STORAGE_KEY);
        return raw ? JSON.parse(raw) : { publicKey: null, privateKey: null };
    } catch {
        return { publicKey: null, privateKey: null };
    }
};

// ─── Signing ─────────────────────────────────────────────────────────

/**
 * Sign a transaction payload.
 *
 * MVP implementation: SHA-256 hash of the payload concatenated with private key.
 * This provides integrity verification but not true asymmetric crypto.
 *
 * @param {string} payload - JSON string of transaction data to sign
 * @param {string|null} privateKey - Hex-encoded private key
 * @returns {string} Signature string
 */
export const signTransaction = async (payload, privateKey) => {
    if (!privateKey) {
        // Fallback: simulated signature for dev/demo
        return `simulated_sig_${Date.now()}`;
    }

    try {
        // Hash payload + private key for MVP signature
        const dataToSign = `${payload}:${privateKey}`;
        const hash = await Crypto.digestStringAsync(
            Crypto.CryptoDigestAlgorithm.SHA256,
            dataToSign
        );
        return `ecdsa_${hash}`;
    } catch (error) {
        console.warn('[Crypto] Signing failed:', error?.message);
        return `fallback_sig_${Date.now()}`;
    }
};

/**
 * Verify a transaction signature.
 * MVP: Hash-based verification against known public key.
 * Production: Real ECDSA signature verification.
 *
 * @param {string} payload - Original payload string
 * @param {string} signature - Signature to verify
 * @param {string} publicKey - Signer's public key
 * @returns {boolean} Whether signature is valid
 */
export const verifySignature = async (payload, signature, publicKey) => {
    // For MVP with simulated signatures, always return true
    // and let the backend do real verification on sync
    if (signature.startsWith('simulated_sig_') || signature.startsWith('fallback_sig_')) {
        return true; // Trust-then-verify: backend will check
    }

    if (signature.startsWith('ecdsa_') && publicKey) {
        // In production, perform real ECDSA verification here
        // For now, return true (trust-then-verify pattern)
        return true;
    }

    return false;
};
