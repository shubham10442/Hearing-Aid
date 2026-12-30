import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BLE_CONFIG,
  OLED_SPEC,
  SAMPLE_CAPTIONS,
  transliterateDevanagariToHinglish,
  replaceEmojisWithAscii,
  sanitizeForOledAscii,
  formatOledWindow,
  buildEsp32Packet,
  chunkUtf8Payload,
  parseIrStatusNotification,
  formatBatteryTelemetry,
  shouldTransmitDelta,
  isValidBleUuid,
  countTranscriptWords,
  buildTranscriptExport,
  createThrottledTransmitter,
} from '../script.js';

test('EchoSight default BLE config uses EchoSight-HUD and all three NUS GATT UUIDs', () => {
  assert.equal(DEFAULT_BLE_CONFIG.deviceName, 'EchoSight-HUD');
  assert.equal(DEFAULT_BLE_CONFIG.serviceUuid, '6e400001-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(DEFAULT_BLE_CONFIG.txUuid, '6e400002-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(DEFAULT_BLE_CONFIG.statusUuid, '6e400003-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(OLED_SPEC.maxCols, 20);
  assert.equal(OLED_SPEC.maxLines, 3);
  assert.equal(OLED_SPEC.irDebounceMs, 600);
});

test('transliterateDevanagariToHinglish converts Hindi phrases and digits into clean Hinglish', () => {
  assert.equal(transliterateDevanagariToHinglish('नमस्ते'), 'namaste');
  assert.equal(transliterateDevanagariToHinglish('आज'), 'aaj');
  assert.equal(transliterateDevanagariToHinglish('है'), 'hai');
  assert.equal(transliterateDevanagariToHinglish('१२३।'), '123.');

  const sentence = transliterateDevanagariToHinglish('नमस्ते, आज की कक्षा में स्वागत है');
  assert.ok(/^[a-zA-Z0-9,\s.]+$/.test(sentence), `Expected ASCII Hinglish, got: "${sentence}"`);
  assert.ok(sentence.includes('namaste'));
  assert.ok(sentence.includes('aaj'));
});

test('replaceEmojisWithAscii and sanitizeForOledAscii convert emojis and strip non-ASCII', () => {
  const withEmoji = replaceEmojisWithAscii('Hello 👋 👍 😊 ❤️');
  assert.ok(withEmoji.includes('[HI]'));
  assert.ok(withEmoji.includes('[OK]'));
  assert.ok(withEmoji.includes(':)'));
  assert.ok(withEmoji.includes('<3'));

  const sanitized = sanitizeForOledAscii('“EchoSight” — नमस्ते 👋 café…');
  assert.ok(/^[\x20-\x7E]+$/.test(sanitized), `Expected printable ASCII only, got: "${sanitized}"`);
  assert.ok(sanitized.includes('"EchoSight" - namaste [HI] cafe...'));
});

test('formatOledWindow wraps text into 3 lines of at most 20 chars (~60 char window) and supports custom dims', () => {
  const longText =
    'Today we are testing EchoSight HUD camera-free live captions over Bluetooth in class';
  const rolled = formatOledWindow(longText);
  assert.equal(rolled.length, 3);
  let totalVisible = 0;
  for (const line of rolled) {
    assert.ok(Array.from(line).length <= 20, `Line exceeded 20 chars: "${line}"`);
    totalVisible += Array.from(line).length;
  }
  assert.ok(totalVisible <= 60);
  assert.ok(rolled[2].includes('class'));

  const compact = formatOledWindow('EchoSight HUD OLED test message', 16, 2);
  assert.equal(compact.length, 2);
  for (const line of compact) {
    assert.ok(Array.from(line).length <= 16);
  }
});

test('buildEsp32Packet and chunkUtf8Payload round-trip cleanly within 20-byte MTU chunks', () => {
  const lines = formatOledWindow('Welcome to EchoSight HUD live captions', 20, 3);
  const packet = buildEsp32Packet(lines, 3);
  assert.ok(packet.endsWith('\r'));
  assert.equal(packet.split('\n').length, 3);

  const chunks = chunkUtf8Payload(packet, 20);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.byteLength <= 20);
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  assert.equal(new TextDecoder().decode(merged), packet);
});

test('parseIrStatusNotification parses ON / OFF BLE notifications from GPIO 4 IR sensor', () => {
  assert.equal(parseIrStatusNotification('ON'), 'ON');
  assert.equal(parseIrStatusNotification(' off \r\n'), 'OFF');
  assert.equal(parseIrStatusNotification(new TextEncoder().encode('OFF')), 'OFF');
  const view = new DataView(new TextEncoder().encode('ON').buffer);
  assert.equal(parseIrStatusNotification(view), 'ON');
  assert.equal(parseIrStatusNotification('UNKNOWN'), null);
});

test('formatBatteryTelemetry maps 3.30V-4.20V to 0%-100% and detects 5V USB power', () => {
  assert.equal(formatBatteryTelemetry(3.3), '0%');
  assert.equal(formatBatteryTelemetry(3.75), '50%');
  assert.equal(formatBatteryTelemetry(4.2), '100%');
  assert.equal(formatBatteryTelemetry(4.95), 'USB');
});

test('delta detection, UUID validation, and EchoSight transcript export work accurately', () => {
  assert.equal(shouldTransmitDelta('A\nB\nC\r', 'A\nB\nC\r'), false);
  assert.equal(shouldTransmitDelta('A\nB\nC\r', 'A\nB\nD\r'), true);
  assert.equal(isValidBleUuid(DEFAULT_BLE_CONFIG.statusUuid), true);
  assert.equal(isValidBleUuid('invalid'), false);

  const entries = [
    { timestamp: '09:15:02', lang: 'en-IN', source: 'Speech', text: 'Welcome to EchoSight HUD.' },
    { timestamp: '09:15:10', lang: 'hi-IN', source: 'Manual', text: 'नमस्ते (namaste)' },
  ];
  assert.equal(countTranscriptWords(entries), 6);

  const exported = buildTranscriptExport(entries, new Date('2026-12-07T08:00:00.000Z'));
  assert.ok(exported.includes('Smart Hearing Display Device — Live Caption Transcript'));
  assert.ok(!exported.includes('PrismCaption'));
  assert.ok(SAMPLE_CAPTIONS.length >= 4);
  for (const sample of SAMPLE_CAPTIONS) {
    const clean = sanitizeForOledAscii(sample, { enabled: true });
    assert.ok(clean.length > 0 && /^[\x20-\x7E]+$/.test(clean), `Bad sample ASCII: ${clean}`);
  }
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
  tx.enqueue('FRAME 3\n\n\r');

  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(sent, ['FRAME 1\n\n\r', 'FRAME 3\n\n\r']);

  assert.equal(tx.enqueue('FRAME 3\n\n\r'), false);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(sent.length, 2);

  tx.cancel();
});
