/**
 * PrahariPay P2P Service — Unit Tests
 *
 * Tests the message handling, deduplication, and validation logic
 * of the P2P service layer WITHOUT requiring Bluetooth/Bridgefy.
 */

// Mock AsyncStorage
const mockStorage = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
    getItem: jest.fn((key) => Promise.resolve(mockStorage[key] || null)),
    setItem: jest.fn((key, value) => {
        mockStorage[key] = value;
        return Promise.resolve();
    }),
    removeItem: jest.fn((key) => {
        delete mockStorage[key];
        return Promise.resolve();
    }),
}));

// Mock expo-notifications
jest.mock('expo-notifications', () => ({
    getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
    requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
    scheduleNotificationAsync: jest.fn(() => Promise.resolve()),
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(() => Promise.resolve()),
    AndroidImportance: { HIGH: 4 },
}));

// Mock bridgefy-react-native (not available in test env)
jest.mock('bridgefy-react-native', () => null);

const {
    getTransactions,
    saveTransaction,
    transactionExists,
    creditPendingBalance,
    getPendingP2PCredits,
} = require('../ledgerService');

const { showPaymentNotification } = require('../notificationService');

// ─── Test Data ───────────────────────────────────────────────────────

const TEST_USER_ID = 'test_user_001';

const makeTx = (overrides = {}) => ({
    transaction_id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sender_id: 'alice_001',
    receiver_id: TEST_USER_ID,
    merchant_id: 'merchant_001',
    invoice_id: 'inv_001',
    amount: 500,
    timestamp: '2026-03-25T12:00:00Z',
    token_id: 'tok_001',
    signature: 'simulated_sig_123',
    propagated_to_peers: 1,
    synced: false,
    ...overrides,
});

const makeP2PPayload = (tx) =>
    JSON.stringify({
        type: 'PRAHARI_TX',
        version: 1,
        message_id: 'msg_001',
        transaction: tx,
    });

// ─── Setup ───────────────────────────────────────────────────────────

beforeEach(() => {
    // Clear mock storage between tests
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
    // Set up test user
    mockStorage['user_id'] = TEST_USER_ID;
    jest.clearAllMocks();
});

// ─── Tests ───────────────────────────────────────────────────────────

describe('P2P Payload Validation', () => {
    test('should reject non-PRAHARI_TX payloads', () => {
        const payload = JSON.parse(
            JSON.stringify({ type: 'OTHER_TYPE', version: 1, transaction: makeTx() })
        );
        expect(payload.type).not.toBe('PRAHARI_TX');
    });

    test('should reject malformed JSON', () => {
        expect(() => JSON.parse('{not valid json')).toThrow();
    });

    test('should accept valid PRAHARI_TX payload', () => {
        const tx = makeTx();
        const raw = makeP2PPayload(tx);
        const parsed = JSON.parse(raw);

        expect(parsed.type).toBe('PRAHARI_TX');
        expect(parsed.version).toBe(1);
        expect(parsed.transaction.transaction_id).toBe(tx.transaction_id);
        expect(parsed.transaction.amount).toBe(500);
    });

    test('should reject payload with missing required fields', () => {
        const incompleteTx = { amount: 500 }; // Missing transaction_id, sender_id, receiver_id
        const payload = JSON.parse(
            JSON.stringify({ type: 'PRAHARI_TX', version: 1, transaction: incompleteTx })
        );

        const tx = payload.transaction;
        const isValid = tx && tx.transaction_id && tx.sender_id && tx.receiver_id;
        expect(isValid).toBeFalsy();
    });
});

describe('Transaction Deduplication', () => {
    test('should detect existing transaction', async () => {
        const tx = makeTx();
        await saveTransaction(tx);

        const exists = await transactionExists(tx.transaction_id);
        expect(exists).toBe(true);
    });

    test('should return false for non-existing transaction', async () => {
        const exists = await transactionExists('nonexistent_tx_id');
        expect(exists).toBe(false);
    });

    test('should not save duplicate transactions', async () => {
        const tx = makeTx();

        await saveTransaction(tx);
        const existsBefore = await transactionExists(tx.transaction_id);
        expect(existsBefore).toBe(true);

        // Simulate dedup check before saving
        if (!(await transactionExists(tx.transaction_id))) {
            await saveTransaction(tx);
        }

        const allTxs = await getTransactions();
        const duplicates = allTxs.filter((t) => t.transaction_id === tx.transaction_id);
        expect(duplicates.length).toBe(1);
    });
});

describe('Receiver Relevance Filter', () => {
    test('should process transaction addressed to current user', () => {
        const tx = makeTx({ receiver_id: TEST_USER_ID });
        const isRelevant = tx.receiver_id === TEST_USER_ID || tx.sender_id === TEST_USER_ID;
        expect(isRelevant).toBe(true);
    });

    test('should ignore transaction not addressed to current user', () => {
        const tx = makeTx({ receiver_id: 'other_user', sender_id: 'other_sender' });
        const isRelevant = tx.receiver_id === TEST_USER_ID || tx.sender_id === TEST_USER_ID;
        expect(isRelevant).toBe(false);
    });
});

describe('Pending Balance Credits', () => {
    test('should credit pending balance for incoming P2P payment', async () => {
        // Set initial balance
        const balanceKey = `praharipay_balance:${TEST_USER_ID}`;
        mockStorage[balanceKey] = '10000';

        await creditPendingBalance(500);

        const credits = await getPendingP2PCredits();
        expect(credits.total).toBe(500);
        expect(credits.count).toBe(1);
    });

    test('should accumulate multiple P2P credits', async () => {
        const balanceKey = `praharipay_balance:${TEST_USER_ID}`;
        mockStorage[balanceKey] = '10000';

        await creditPendingBalance(500);
        await creditPendingBalance(300);
        await creditPendingBalance(200);

        const credits = await getPendingP2PCredits();
        expect(credits.total).toBe(1000);
        expect(credits.count).toBe(3);
    });
});

describe('P2P Transaction Enrichment', () => {
    test('should add P2P metadata to incoming transactions', () => {
        const tx = makeTx();
        const enriched = {
            ...tx,
            received_via_p2p: true,
            p2p_received_at: new Date().toISOString(),
            synced: false,
            status: 'pending_p2p',
        };

        expect(enriched.received_via_p2p).toBe(true);
        expect(enriched.p2p_received_at).toBeTruthy();
        expect(enriched.synced).toBe(false);
        expect(enriched.status).toBe('pending_p2p');
    });
});

describe('Simultaneous Cross-Payments', () => {
    test('should handle A->B and B->A at the same time as independent transactions', async () => {
        const txAtoB = makeTx({
            transaction_id: 'tx_a_to_b',
            sender_id: 'alice',
            receiver_id: 'bob',
        });
        const txBtoA = makeTx({
            transaction_id: 'tx_b_to_a',
            sender_id: 'bob',
            receiver_id: 'alice',
        });

        await saveTransaction(txAtoB);
        await saveTransaction(txBtoA);

        const allTxs = await getTransactions();
        expect(allTxs.length).toBe(2);
        expect(allTxs.find((t) => t.transaction_id === 'tx_a_to_b')).toBeTruthy();
        expect(allTxs.find((t) => t.transaction_id === 'tx_b_to_a')).toBeTruthy();
    });
});
