import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeFrames, createFrameReceiver } from '../src/services/bleFrames.mjs';

test('reassembles UTF-8 payloads across default-MTU frames in any order', () => {
    const bytes = Buffer.from('₹500 · ग्राहक invoice and payment details');
    const frames = encodeFrames(bytes, '0123abcd');
    assert.ok(frames.every(frame => frame.length <= 20));
    const receiver = createFrameReceiver();
    let result;
    for (const frame of frames.toReversed()) {
        result = receiver.accept(frame, 'peer');
        assert.equal(receiver.accept(frame, 'peer'), null);
    }
    assert.deepEqual(Buffer.from(result), bytes);
});

test('missing, expired, and cross-device fragments do not complete a transfer', () => {
    let time = 100;
    const receiver = createFrameReceiver(() => time);
    const frames = encodeFrames(Buffer.from('a payload longer than one frame'), '0123abcd');
    assert.equal(receiver.accept(frames[0], 'first'), null);
    assert.equal(receiver.accept(frames[1], 'second'), null);
    time += 21_000;
    for (const frame of frames.slice(1)) assert.equal(receiver.accept(frame, 'first'), null);
});
