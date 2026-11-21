import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BLE_CONFIG,
  formatOledWindow,
  buildEsp32Packet,
  chunkUtf8Payload,
  shouldTransmitDelta,
  isValidBleUuid,
  countTranscriptWords,
  buildTranscriptExport,
  createThrottledTransmitter,
} from '../script.js';

test('formatOledWindow wraps text into 3 lines of at most 21 chars and rolls window', () => {
  const shortLines = formatOledWindow('Hello world');
  assert.deepEqual(shortLines, ['Hello world', '', '']);

  const longText =
    'Today we are testing our real time live caption glasses over Bluetooth in a noisy lecture hall';
  const rolled = formatOledWindow(longText, 21, 3);
  assert.equal(rolled.length, 3);
  for (const line of rolled) {
    assert.ok(Array.from(line).length <= 21, `Line exceeded 21 chars: "${line}"`);
  }
  assert.ok(rolled[2].includes('hall'), 'Rolling window should keep latest words');
});

test('formatOledWindow splits unbroken tokens longer than maxCols and strips carriage returns', () => {
  const token = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ12345';
  const lines = formatOledWindow(`${token}\r\nOK`, 21, 3);
  assert.equal(lines[0], 'ABCDEFGHIJKLMNOPQRSTU');
  assert.equal(lines[1], 'VWXYZ12345 OK');
  assert.equal(lines[2], '');
});

test('formatOledWindow handles empty and Indic UTF-8 strings cleanly', () => {
  assert.deepEqual(formatOledWindow('   '), ['', '', '']);
  const hindi = formatOledWindow('नमस्ते आज की कक्षा में आपका स्वागत है', 21, 3);
  assert.equal(hindi.length, 3);
  for (const line of hindi) {
    assert.ok(Array.from(line).length <= 21);
  }
});

test('buildEsp32Packet and chunkUtf8Payload round-trip cleanly within 20-byte MTU chunks', () => {
  const lines = formatOledWindow('Welcome to embedded systems class today', 21, 3);
  const packet = buildEsp32Packet(lines);
  assert.ok(packet.endsWith('\r'));
  assert.equal(packet.split('\n').length, 3);

  const chunks = chunkUtf8Payload(packet, 20);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.byteLength <= 20);
  }

  // Reassemble bytes just like the ESP32 GATT write callback
  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  const decoded = new TextDecoder().decode(merged);
  assert.equal(decoded, packet);
});

test('shouldTransmitDelta skips duplicate frames and transmits changed frames', () => {
  assert.equal(shouldTransmitDelta('A\nB\nC\r', 'A\nB\nC\r'), false);
  assert.equal(shouldTransmitDelta('A\nB\nC\r', 'A\nB\nD\r'), true);
});

test('isValidBleUuid validates standard 128-bit NUS UUIDs and rejects malformed strings', () => {
  assert.equal(isValidBleUuid(DEFAULT_BLE_CONFIG.serviceUuid), true);
  assert.equal(isValidBleUuid(DEFAULT_BLE_CONFIG.txUuid), true);
  assert.equal(isValidBleUuid('0x180f'), true);
  assert.equal(isValidBleUuid('not-a-uuid'), false);
  assert.equal(isValidBleUuid(''), false);
});

test('transcript word counting and plain-text export formatting work accurately', () => {
  const entries = [
    { timestamp: '09:15:02', lang: 'en-IN', source: 'Speech', text: 'Welcome to physics 101.' },
    { timestamp: '09:15:10', lang: 'en-IN', source: 'Manual', text: 'Check OLED focus.' },
  ];
  assert.equal(countTranscriptWords(entries), 7);

  const exported = buildTranscriptExport(entries, new Date('2026-11-21T09:16:00.000Z'));
  assert.ok(exported.includes('PrismCaption — Live Caption Transcript'));
  assert.ok(exported.includes('[09:15:02] (en-IN · Speech) Welcome to physics 101.'));
  assert.ok(exported.includes('[09:15:10] (en-IN · Manual) Check OLED focus.'));
});

test('createThrottledTransmitter coalesces rapid updates and skips identical deltas', async () => {
  const sent: string[] = [];
  const tx = createThrottledTransmitter({
    getThrottleMs: () => 40,
    onFlush: async (frame: string) => {
      sent.push(frame);
    },
  });

  tx.enqueue('FRAME 1\n\n\r');
  tx.enqueue('FRAME 2\n\n\r');
  tx.enqueue('FRAME 3\n\n\r'); // Coalesces FRAME 2 away during throttle window

  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(sent, ['FRAME 1\n\n\r', 'FRAME 3\n\n\r']);

  // Duplicate frame should not trigger a transmit
  const queuedDup = tx.enqueue('FRAME 3\n\n\r');
  assert.equal(queuedDup, false);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(sent.length, 2);

  tx.cancel();
});
