const MAX_GOSSIP_HOPS = 5;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildGossipPayload(tx, sourcePeerId, messageId, hopsOverride) {
    if (!tx || typeof sourcePeerId !== 'string' || !sourcePeerId.trim()) {
        return null;
    }
    if (
        typeof tx.transaction_id !== 'string' || !UUID_PATTERN.test(tx.transaction_id) ||
        typeof tx.token_id !== 'string' || !UUID_PATTERN.test(tx.token_id) ||
        typeof tx.sender_id !== 'string' || !tx.sender_id ||
        typeof tx.receiver_id !== 'string' || !tx.receiver_id ||
        typeof tx.signature !== 'string' || !tx.signature.trim() || tx.signature.length > 1024 ||
        !Number.isFinite(Number(tx.amount)) || Number(tx.amount) <= 0 ||
        !tx.timestamp || !Number.isFinite(Date.parse(tx.timestamp))
    ) {
        return null;
    }

    const receipt = {
        transaction_id: tx.transaction_id,
        sender_id: tx.sender_id,
        receiver_id: tx.receiver_id,
        merchant_id: tx.merchant_id ?? null,
        invoice_id: tx.invoice_id ?? null,
        amount: Number(tx.amount).toFixed(2),
        timestamp: new Date(tx.timestamp).toISOString(),
        token_id: tx.token_id,
        signature: tx.signature,
        propagated_to_peers: Math.max(0, Math.min(10000, Math.trunc(tx.propagated_to_peers || 0))),
        synced: Boolean(tx.synced),
    };

    const rawHops = hopsOverride ?? (receipt.propagated_to_peers + 1);
    const hops = Math.max(0, Math.min(MAX_GOSSIP_HOPS, Math.trunc(rawHops)));
    const serialized = JSON.stringify(receipt);
    if (serialized.length > 4096) {
        return null;
    }

    return {
        message_id: messageId,
        transaction_id: receipt.transaction_id,
        source_peer_id: sourcePeerId,
        payload: serialized,
        hops,
    };
}
