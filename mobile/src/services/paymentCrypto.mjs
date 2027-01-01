import { p256 } from '@noble/curves/p256';
import { sha256 } from '@noble/hashes/sha256';

const P256_SPKI_PREFIX = new Uint8Array([
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86,
    0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a,
    0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03,
    0x42, 0x00,
]);

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
        throw new Error('Invalid hex string');
    }
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
        out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

export function bytesToBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i];
        const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        const triple = (a << 16) | (b << 8) | c;
        out += BASE64_CHARS[(triple >> 18) & 63];
        out += BASE64_CHARS[(triple >> 12) & 63];
        out += i + 1 < bytes.length ? BASE64_CHARS[(triple >> 6) & 63] : '=';
        out += i + 2 < bytes.length ? BASE64_CHARS[triple & 63] : '=';
    }
    return out;
}

export function base64ToBytes(input) {
    const clean = input.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
        throw new Error('Invalid base64 string');
    }
    const out = [];
    for (let i = 0; i < clean.length; i += 4) {
        const n0 = BASE64_CHARS.indexOf(clean[i]);
        const n1 = BASE64_CHARS.indexOf(clean[i + 1]);
        const n2 = clean[i + 2] === '=' ? -1 : BASE64_CHARS.indexOf(clean[i + 2]);
        const n3 = clean[i + 3] === '=' ? -1 : BASE64_CHARS.indexOf(clean[i + 3]);
        const triple = (n0 << 18) | (n1 << 12) | (Math.max(n2, 0) << 6) | Math.max(n3, 0);
        out.push((triple >> 16) & 255);
        if (n2 !== -1) out.push((triple >> 8) & 255);
        if (n3 !== -1) out.push(triple & 255);
    }
    return new Uint8Array(out);
}

function utf8ToBytes(str) {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(str);
    }
    const encoded = unescape(encodeURIComponent(str));
    const out = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i += 1) {
        out[i] = encoded.charCodeAt(i);
    }
    return out;
}

function amountToCents(amount) {
    const str = String(amount).trim();
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(str);
    if (!match) {
        throw new Error('Invalid payment amount');
    }
    const whole = Number.parseInt(match[1], 10);
    const frac = (match[2] || '').padEnd(2, '0');
    return whole * 100 + Number.parseInt(frac, 10);
}

function timestampToMicrosZ(timestamp) {
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) {
        throw new Error('Invalid payment timestamp');
    }
    return date.toISOString().replace(/\.(\d{3})Z$/, '.$1000Z');
}

/**
 * Matches backend app.services.settlement.payment_signature_payload byte-for-byte.
 */
export function canonicalPaymentPayload(tx) {
    return JSON.stringify([
        'praharipay-offline-v1',
        String(tx.transaction_id),
        String(tx.sender_id),
        String(tx.receiver_id),
        tx.merchant_id ?? null,
        tx.invoice_id ?? null,
        amountToCents(tx.amount),
        timestampToMicrosZ(tx.timestamp),
        String(tx.token_id),
    ]);
}

function publicKeyToPem(uncompressed65) {
    if (uncompressed65.length !== 65 || uncompressed65[0] !== 0x04) {
        throw new Error('Expected uncompressed 65-byte P-256 public key');
    }
    const der = new Uint8Array(P256_SPKI_PREFIX.length + uncompressed65.length);
    der.set(P256_SPKI_PREFIX, 0);
    der.set(uncompressed65, P256_SPKI_PREFIX.length);
    const b64 = bytesToBase64(der);
    const lines = b64.match(/.{1,64}/g) || [];
    return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

function pemToPublicKeyBytes(pem) {
    const body = String(pem || '')
        .replace('-----BEGIN PUBLIC KEY-----', '')
        .replace('-----END PUBLIC KEY-----', '')
        .replace(/\s+/g, '');
    const der = base64ToBytes(body);
    if (der.length !== P256_SPKI_PREFIX.length + 65) {
        throw new Error('Unsupported public key format');
    }
    for (let i = 0; i < P256_SPKI_PREFIX.length; i += 1) {
        if (der[i] !== P256_SPKI_PREFIX[i]) {
            throw new Error('Unsupported public key algorithm');
        }
    }
    return der.slice(P256_SPKI_PREFIX.length);
}

export function generateP256KeypairFromSeed(seed32) {
    if (!(seed32 instanceof Uint8Array) || seed32.length !== 32) {
        throw new Error('Expected a 32-byte random seed');
    }
    const privateKeyBytes = p256.utils.normPrivateKeyToScalar
        ? seed32
        : seed32;
    if (!p256.utils.isValidPrivateKey(privateKeyBytes)) {
        throw new Error('Generated seed is not a valid P-256 private key');
    }
    const publicKeyBytes = p256.getPublicKey(privateKeyBytes, false);
    return {
        privateKey: bytesToHex(privateKeyBytes),
        publicKey: publicKeyToPem(publicKeyBytes),
    };
}

export function signPayloadDER(payload, privateKeyHex) {
    const digest = sha256(utf8ToBytes(payload));
    const sig = p256.sign(digest, hexToBytes(privateKeyHex), { prehash: false, lowS: false });
    return bytesToBase64(sig.toDERRawBytes());
}

export function verifyPayloadDER(payload, signatureB64, publicKeyPem) {
    try {
        const digest = sha256(utf8ToBytes(payload));
        const sigBytes = base64ToBytes(signatureB64);
        const pubBytes = pemToPublicKeyBytes(publicKeyPem);
        return p256.verify(sigBytes, digest, pubBytes, { prehash: false, format: 'der', lowS: false });
    } catch {
        return false;
    }
}
