import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGossipPayload } from '../src/services/gossipPayload.mjs';

const sampleTx = {
    transaction_id: '11111111-1111-4111-8111-111111111111',
    token_id: '22222222-2222-4222-8222-222222222222',
    sender_id: 'user-a',
    receiver_id: 'user-b',
    merchant_id: 'user-b',
    invoice_id: 'inv-1',
    amount: 42.5,
    timestamp: '2027-01-01T00:00:00.000Z',
    signature: 'sig-base64',
    propagated_to_peers: 7,
    synced: false,
};

test('builds complete JSON-string receipt payload matching backend contract', () => {
    const body = buildGossipPayload(sampleTx, 'user-b', 'msg-1');
    assert.equal(body.source_peer_id, 'user-b');
    assert.equal(body.transaction_id, sampleTx.transaction_id);
    assert.equal(body.hops, 5);
    assert.equal(typeof body.payload, 'string');
    const parsed = JSON.parse(body.payload);
    assert.equal(parsed.amount, '42.50');
    assert.equal(parsed.token_id, sampleTx.token_id);
    assert.equal(parsed.signature, sampleTx.signature);
    assert.equal(parsed.sender_id, sampleTx.sender_id);
});

test('rejects incomplete or non-UUID receipts', () => {
    assert.equal(buildGossipPayload({ ...sampleTx, transaction_id: 'not-a-uuid' }, 'user-b', 'msg-2'), null);
    assert.equal(buildGossipPayload({ ...sampleTx, signature: '' }, 'user-b', 'msg-3'), null);
    assert.equal(buildGossipPayload({ ...sampleTx, amount: -5 }, 'user-b', 'msg-4'), null);
    assert.equal(buildGossipPayload(sampleTx, '', 'msg-5'), null);
});
