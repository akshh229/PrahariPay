// A 20-byte write fits a default BLE ATT MTU of 23 bytes.
const FRAME_BYTES = 20;
const HEADER_BYTES = 8;
const PAYLOAD_BYTES = FRAME_BYTES - HEADER_BYTES;
const MAGIC = 0x50;
const VERSION = 1;
const MAX_PACKETS = 192;
const MAX_TRANSFERS = 24;
const TTL_MS = 20_000;

export function encodeFrames(bytes, transferId) {
    const count = Math.ceil(bytes.length / PAYLOAD_BYTES);
    if (!count || count > MAX_PACKETS || !/^[0-9a-f]{8}$/i.test(transferId)) {
        throw new Error('Invalid BLE transfer size or identifier');
    }
    const id = new Uint8Array(4);
    for (let byte = 0; byte < id.length; byte++) {
        id[byte] = Number.parseInt(transferId.slice(byte * 2, byte * 2 + 2), 16);
    }
    return Array.from({ length: count }, (_, index) => {
        const chunk = bytes.subarray(index * PAYLOAD_BYTES, (index + 1) * PAYLOAD_BYTES);
        const frame = new Uint8Array(HEADER_BYTES + chunk.length);
        frame.set([MAGIC, VERSION, ...id, index, count]);
        frame.set(chunk, HEADER_BYTES);
        return frame;
    });
}

export function createFrameReceiver(now = Date.now) {
    const transfers = new Map();
    return {
        clear: () => transfers.clear(),
        accept(frame, source) {
            if (frame.length <= HEADER_BYTES || frame.length > FRAME_BYTES ||
                frame[0] !== MAGIC || frame[1] !== VERSION) return null;
            const index = frame[6];
            const count = frame[7];
            if (!count || count > MAX_PACKETS || index >= count ||
                (index < count - 1 && frame.length !== FRAME_BYTES)) return null;

            const time = now();
            for (const [key, transfer] of transfers) {
                if (transfer.expires <= time) transfers.delete(key);
            }
            const key = source + ':' + Array.from(frame.subarray(2, 6)).join(',');
            if (!transfers.has(key)) {
                if (transfers.size >= MAX_TRANSFERS) return null;
                transfers.set(key, { count, expires: time + TTL_MS, chunks: new Map() });
            }
            const transfer = transfers.get(key);
            if (transfer.count !== count || transfer.chunks.has(index)) return null;
            transfer.chunks.set(index, frame.slice(HEADER_BYTES));
            if (transfer.chunks.size !== count) return null;

            const bytes = new Uint8Array((count - 1) * PAYLOAD_BYTES + transfer.chunks.get(count - 1).length);
            for (const [position, chunk] of transfer.chunks) bytes.set(chunk, position * PAYLOAD_BYTES);
            transfers.delete(key);
            return bytes;
        },
    };
}
