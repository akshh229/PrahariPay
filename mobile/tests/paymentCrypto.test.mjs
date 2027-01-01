import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
    canonicalPaymentPayload,
    generateP256KeypairFromSeed,
    signPayloadDER,
    verifyPayloadDER,
} from '../src/services/paymentCrypto.mjs';

const sampleTx = {
    transaction_id: '11111111-1111-4111-8111-111111111111',
    sender_id: 'sender-1',
    receiver_id: 'receiver-1',
    merchant_id: 'receiver-1',
    invoice_id: null,
    amount: '19.99',
    timestamp: '2027-01-01T12:34:56.789Z',
    token_id: '22222222-2222-4222-8222-222222222222',
};

test('formats canonical offline payload identically to backend specification', () => {
    assert.equal(
        canonicalPaymentPayload(sampleTx),
        '["praharipay-offline-v1","11111111-1111-4111-8111-111111111111","sender-1","receiver-1","receiver-1",null,1999,"2027-01-01T12:34:56.789000Z","22222222-2222-4222-8222-222222222222"]',
    );
});

test('generates P-256 SPKI PEM keypair and signs/verifies DER signatures', () => {
    const { privateKey, publicKey } = generateP256KeypairFromSeed(new Uint8Array(randomBytes(32)));
    assert.match(publicKey, /^-----BEGIN PUBLIC KEY-----/);
    const payload = canonicalPaymentPayload(sampleTx);
    const sig = signPayloadDER(payload, privateKey);
    assert.equal(verifyPayloadDER(payload, sig, publicKey), true);
    assert.equal(verifyPayloadDER(payload + 'x', sig, publicKey), false);
    assert.equal(verifyPayloadDER(payload, 'simulated_sig_123', publicKey), false);
});
