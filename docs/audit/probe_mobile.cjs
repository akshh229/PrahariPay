// Runs the actual service function bodies with storage/native adapters replaced.
// This checks application logic only; it does not simulate BLE transport or Hermes.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const storage = new Map();
const AsyncStorage = {
  async getItem(key) { return storage.has(key) ? storage.get(key) : null; },
  async setItem(key, value) { storage.set(key, value); },
  async removeItem(key) { storage.delete(key); },
};
const silent = { log() {}, warn() {}, error() {} };
function load(relative, names, adapters = {}) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8')
    .replace(/^import .*;\r?$/gm, '')
    .replace(/export const /g, 'const ');
  const context = vm.createContext({
    AsyncStorage, console: silent, Buffer, setTimeout, clearTimeout,
    Platform: { OS: 'web' }, Constants: {}, PermissionsAndroid: {},
    BleManager: class {}, generateUUID: () => 'audit-message',
    showPaymentNotification: async () => {}, ...adapters,
  });
  vm.runInContext(`${source}\n globalThis.result = {${names.join(',')}};`, context);
  return context.result;
}

(async () => {
  const ledger = load('mobile/src/services/ledgerService.js', [
    'getTransactions', 'saveTransaction', 'getBalance', 'setBalance', 'creditPendingBalance',
  ]);
  const results = {};
  storage.set('user_id', 'audit_receiver');
  await Promise.all([
    ledger.saveTransaction({ transaction_id: 'first' }),
    ledger.saveTransaction({ transaction_id: 'second' }),
  ]);
  results.concurrent_ledger_writes = { requested: 2, persisted: (await ledger.getTransactions()).length };

  storage.clear();
  storage.set('praharipay_ledger', JSON.stringify([{ transaction_id: 'legacy-user-a-private-row' }]));
  storage.set('user_id', 'user_a');
  await ledger.getTransactions();
  storage.set('user_id', 'user_b');
  results.legacy_account_migration = { user_b_received_user_a_ledger: (await ledger.getTransactions())[0].transaction_id === 'legacy-user-a-private-row' };

  storage.clear();
  storage.set('user_id', 'audit_receiver');
  const p2p = load('mobile/src/services/p2pService.js', ['initP2P', '__testApi__'], ledger);
  await p2p.initP2P('audit_receiver');
  async function receive(id, amount) {
    await ledger.setBalance(1000);
    const payload = { type: 'PRAHARI_TX', version: 1, transaction: {
      transaction_id: id, sender_id: 'audit_sender', receiver_id: 'audit_receiver', amount,
    }};
    await p2p.__testApi__.handleIncomingTransaction(Buffer.from(JSON.stringify(payload)).toString('base64'));
    return ledger.getBalance();
  }
  results.unverified_incoming_credit = { initial: 1000, final: await receive('unsigned', 100), signature_present: false };
  results.string_amount_credit = { initial: 1000, received_amount: '500', final: await receive('string', '500') };
  results.negative_amount_credit = { initial: 1000, received_amount: -25, final: await receive('negative', -25) };

  const longPayload = JSON.stringify({ type: 'PRAHARI_TX', transaction: { invoice_id: 'x'.repeat(900) } });
  const chunks = p2p.__testApi__.chunkPayload(longPayload);
  results.chunk_framing = { chunks: chunks.length, independently_parseable: chunks.map(chunk => {
    try { JSON.parse(chunk); return true; } catch { return false; }
  }) };

  assert.equal(results.concurrent_ledger_writes.persisted, 1);
  assert.equal(results.legacy_account_migration.user_b_received_user_a_ledger, true);
  assert.equal(results.unverified_incoming_credit.final, 1100);
  assert.equal(results.string_amount_credit.final, 1000500);
  assert.equal(results.negative_amount_credit.final, 975);
  assert.equal(results.chunk_framing.chunks, 2);
  assert.equal(results.chunk_framing.independently_parseable.every(value => value === false), true);
  fs.writeFileSync(path.join(__dirname, 'mobile-probes.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
