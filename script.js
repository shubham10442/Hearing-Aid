/**
 * EchoSight HUD — Pure Vanilla JS Companion Engine for Camera-Free ESP32 Smart Glasses
 *
 * Modules included:
 * 1. Devanagari-to-Hinglish transliteration, emoji-to-ASCII mapping & printable-ASCII filtering
 * 2. Rolling 3-line x 20-char (~60 char) OLED formatter, delta detector & UTF-8 BLE chunker
 * 3. Throttled Web Bluetooth (NUS) streaming + GPIO 4 LM393 IR toggle BLE notify handler
 * 4. Continuous Web Speech API (en-IN / hi-IN) + EchoSight HUD Simulator & Transcript manager
 */

export const DEFAULT_BLE_CONFIG = Object.freeze({
  deviceName: 'EchoSight-HUD',
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  txUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  statusUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  throttleMs: 70,
  chunkSize: 20,
});

export const OLED_SPEC = Object.freeze({
  maxCols: 20,
  maxLines: 3,
  maxWindowChars: 60,
  frameTerminator: '\r',
  irDebounceMs: 600,
});

const STORAGE_KEY = 'echosight.ble.config.v1';

const DEMO_SPEECH_SEGMENTS = [
  { lang: 'en-IN', text: 'Welcome to EchoSight HUD — camera-free live captions for class!' },
  { lang: 'hi-IN', text: 'नमस्ते, आज की कक्षा में आपका स्वागत है 👋' },
  { lang: 'en-IN', text: 'Wave past the IR sensor anytime to pause OLED captions 👍' },
];

/* ==========================================================================
   1. Devanagari-to-Hinglish, Emoji-to-ASCII & Printable ASCII Sanitization
   ========================================================================== */

const DEVANAGARI_VOWELS = Object.freeze({
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ॲ: 'ae',
  ऍ: 'e',
});

const DEVANAGARI_CONSONANTS = Object.freeze({
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  // Precomposed nukta codepoints
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
  य़: 'y',
});

const DEVANAGARI_NUKTA_MAP = Object.freeze({
  क: 'q',
  ख: 'kh',
  ग: 'gh',
  ज: 'z',
  ड: 'r',
  ढ: 'rh',
  फ: 'f',
  य: 'y',
});

const DEVANAGARI_MATRAS = Object.freeze({
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
});

const DEVANAGARI_DIGITS = Object.freeze({
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
});

const LABIAL_CONSONANTS = new Set(['प', 'फ', 'ब', 'भ', 'म']);
const HALANT = '\u094D';
const NUKTA = '\u093C';

const EMOJI_ASCII_REPLACEMENTS = [
  [/[\u{1F600}\u{1F603}\u{1F604}\u{1F642}\u{1F60A}\u{263A}\uFE0F]/gu, ':)'],
  [/[\u{1F601}\u{1F602}\u{1F923}\u{1F606}]/gu, ':D'],
  [/[\u{1F609}]/gu, ';)'],
  [/[\u{1F622}\u{1F62D}\u{1F641}\u{2639}\uFE0F]/gu, ':('],
  [/[\u{1F62E}\u{1F62F}\u{1F632}]/gu, ':O'],
  [/[\u{2764}\u{FE0F}\u{2665}\u{1F496}\u{1F499}\u{1F49A}]/gu, '<3'],
  [/\u{1F44D}/gu, '[OK]'],
  [/\u{1F44E}/gu, '[NO]'],
  [/\u{1F44B}/gu, '[HI]'],
  [/\u{1F64F}/gu, '[NAMASTE]'],
  [/\u{1F44F}/gu, '[CLAP]'],
  [/[\u{2705}\u{2714}]/gu, '[OK]'],
  [/[\u{274C}\u{2716}]/gu, '[X]'],
  [/\u{26A0}/gu, '[!]'],
  [/\u{2753}/gu, '?'],
  [/\u{2757}/gu, '!'],
  [/\u{1F525}/gu, '*'],
  [/\u{1F50B}/gu, '[BAT]'],
  [/\u{26A1}/gu, '[USB]'],
  [/\u{1F3A4}/gu, '[MIC]'],
  [/\u{1F50A}/gu, '[VOL]'],
  [/\u{1F507}/gu, '[MUTE]'],
];

function isDevanagariLetter(ch) {
  if (!ch) return false;
  return Boolean(DEVANAGARI_CONSONANTS[ch] || DEVANAGARI_VOWELS[ch]);
}

/**
 * Transliterates Devanagari (Hindi/Marathi) script into readable ASCII Hinglish,
 * handling nukta, matras, conjunct halants, anusvara, and Hindi word-final schwa deletion.
 *
 * @param {string} input
 * @returns {string}
 */
export function transliterateDevanagariToHinglish(input) {
  if (typeof input !== 'string' || !/[\u0900-\u097F]/.test(input)) {
    return String(input ?? '');
  }

  const chars = Array.from(input);
  let out = '';

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];

    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }

    if (ch === '।' || ch === '॥') {
      out += '.';
      continue;
    }

    if (ch === 'ॐ') {
      out += 'om';
      continue;
    }

    if (ch === 'ं') {
      const next = chars[i + 1];
      out += LABIAL_CONSONANTS.has(next) ? 'm' : 'n';
      continue;
    }

    if (ch === 'ँ') {
      out += 'n';
      continue;
    }

    if (ch === 'ः') {
      out += 'h';
      continue;
    }

    if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
      continue;
    }

    if (DEVANAGARI_CONSONANTS[ch]) {
      let base = DEVANAGARI_CONSONANTS[ch];
      let nextIdx = i + 1;

      if (chars[nextIdx] === NUKTA && DEVANAGARI_NUKTA_MAP[ch]) {
        base = DEVANAGARI_NUKTA_MAP[ch];
        i = nextIdx;
        nextIdx = i + 1;
      }

      const next = chars[nextIdx];
      if (next === HALANT) {
        out += base;
        i = nextIdx;
      } else if (next && DEVANAGARI_MATRAS[next]) {
        out += base + DEVANAGARI_MATRAS[next];
        i = nextIdx;
      } else {
        // Apply Hindi word-final schwa deletion when consonant ends a word
        const afterNext = chars[nextIdx + 1];
        const isWordEnd =
          !next ||
          (!isDevanagariLetter(next) &&
            !DEVANAGARI_MATRAS[next] &&
            next !== HALANT &&
            next !== 'ं' &&
            next !== 'ँ' &&
            next !== 'ः');

        const isFollowedByConsonantAfterAnusvara =
          (next === 'ं' || next === 'ँ') && !isDevanagariLetter(afterNext);

        if (isWordEnd && i > 0 && isDevanagariLetter(chars[i - 1])) {
          out += base;
        } else if (isFollowedByConsonantAfterAnusvara) {
          out += `${base}a`;
        } else {
          out += `${base}a`;
        }
      }
      continue;
    }

    if (DEVANAGARI_MATRAS[ch]) {
      out += DEVANAGARI_MATRAS[ch];
      continue;
    }

    if (ch === HALANT || ch === NUKTA) {
      continue;
    }

    out += ch;
  }

  return out;
}

/**
 * Replaces common emojis with crisp ASCII equivalents suitable for 128x64 OLED bitmap fonts.
 *
 * @param {string} input
 * @returns {string}
 */
export function replaceEmojisWithAscii(input) {
  if (typeof input !== 'string') return '';
  let result = input;
  for (const [pattern, replacement] of EMOJI_ASCII_REPLACEMENTS) {
    result = result.replace(pattern, ` ${replacement} `);
  }
  return result;
}

/**
 * Full EchoSight OLED text pipeline:
 * 1. Devanagari -> Hinglish transliteration
 * 2. Emoji -> ASCII replacement
 * 3. Typography normalization (smart quotes, em/en dashes, ellipsis)
 * 4. Printable ASCII filtering (0x20-0x7E) so SSD1306 never renders corrupted glyphs
 *
 * @param {string} rawText
 * @param {{ enabled?: boolean }} [options]
 * @returns {string}
 */
export function sanitizeForOledAscii(rawText, options = { enabled: true }) {
  if (typeof rawText !== 'string') return '';
  if (options && options.enabled === false) {
    return rawText.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
  }

  let text = transliterateDevanagariToHinglish(rawText);
  text = replaceEmojisWithAscii(text);

  // Normalize common Unicode punctuation & Latin diacritics to clean ASCII
  text = text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

  // Strip any remaining non-ASCII / control characters
  text = text.replace(/[^\x20-\x7E]/g, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

/* ==========================================================================
   2. Pure OLED Rolling Window, Packet Framing, Chunking & Hardware Helpers
   ========================================================================== */

/**
 * Wraps text into a rolling OLED window of at most `maxLines` lines, each at most
 * `maxCols` characters wide (default 3 lines x 20 chars = ~60 chars max window).
 *
 * @param {string} rawText
 * @param {number} [maxCols=20]
 * @param {number} [maxLines=3]
 * @returns {string[]}
 */
export function formatOledWindow(
  rawText,
  maxCols = OLED_SPEC.maxCols,
  maxLines = OLED_SPEC.maxLines
) {
  const safeLines = Math.max(1, Math.min(3, Math.floor(Number(maxLines) || OLED_SPEC.maxLines)));
  const safeCols = Math.max(8, Math.min(24, Math.floor(Number(maxCols) || OLED_SPEC.maxCols)));

  if (typeof rawText !== 'string') {
    return Array.from({ length: safeLines }, () => '');
  }

  const normalized = rawText
    .replace(/\r/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return Array.from({ length: safeLines }, () => '');
  }

  const words = normalized.split(' ');
  const wrappedLines = [];
  let currentLine = '';

  const splitLongToken = (token) => {
    const chars = Array.from(token);
    const parts = [];
    for (let i = 0; i < chars.length; i += safeCols) {
      parts.push(chars.slice(i, i + safeCols).join(''));
    }
    return parts;
  };

  for (const word of words) {
    const wordLen = Array.from(word).length;

    if (wordLen > safeCols) {
      if (currentLine) {
        wrappedLines.push(currentLine);
        currentLine = '';
      }
      const pieces = splitLongToken(word);
      for (let i = 0; i < pieces.length - 1; i += 1) {
        wrappedLines.push(pieces[i]);
      }
      currentLine = pieces[pieces.length - 1];
      continue;
    }

    if (!currentLine) {
      currentLine = word;
    } else if (Array.from(currentLine).length + 1 + wordLen <= safeCols) {
      currentLine = `${currentLine} ${word}`;
    } else {
      wrappedLines.push(currentLine);
      currentLine = word;
    }
  }

  if (currentLine) {
    wrappedLines.push(currentLine);
  }

  const visible = wrappedLines.slice(-safeLines);
  while (visible.length < safeLines) {
    visible.push('');
  }
  return visible;
}

/**
 * Serializes formatted OLED lines into the exact EchoSight ESP32 packet payload:
 *   LINE1\nLINE2\nLINE3\r
 *
 * @param {string[]} lines
 * @param {number} [maxLines=3]
 * @returns {string}
 */
export function buildEsp32Packet(lines, maxLines = OLED_SPEC.maxLines) {
  const safeCount = Math.max(1, Math.min(3, Math.floor(Number(maxLines) || OLED_SPEC.maxLines)));
  const safeLines = Array.isArray(lines) ? lines.slice(0, safeCount) : [];
  while (safeLines.length < safeCount) {
    safeLines.push('');
  }
  const clean = safeLines.map((line) => String(line ?? '').replace(/[\r\n]/g, ''));
  return `${clean.join('\n')}${OLED_SPEC.frameTerminator}`;
}

/**
 * Encodes a text packet as UTF-8 and chunks it into Uint8Array slices
 * of at most `chunkSize` bytes for safe BLE GATT Write-Without-Response transmission.
 *
 * @param {string} packetText
 * @param {number} [chunkSize=20]
 * @returns {Uint8Array[]}
 */
export function chunkUtf8Payload(packetText, chunkSize = DEFAULT_BLE_CONFIG.chunkSize) {
  const safeChunkSize = Math.max(1, Math.floor(Number(chunkSize) || 20));
  const encoder = new TextEncoder();
  const bytes = encoder.encode(packetText);

  if (bytes.length === 0) {
    return [];
  }

  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += safeChunkSize) {
    chunks.push(bytes.slice(offset, offset + safeChunkSize));
  }
  return chunks;
}

/**
 * Parses incoming BLE notification payload from the LM393 IR sensor characteristic
 * (6e400003-b5a3-f393-e0a9-e50e24dcca9e) into 'ON', 'OFF', or null.
 *
 * @param {string | DataView | Uint8Array} payload
 * @returns {'ON' | 'OFF' | null}
 */
export function parseIrStatusNotification(payload) {
  let decoded = '';
  if (typeof payload === 'string') {
    decoded = payload;
  } else if (payload instanceof Uint8Array) {
    decoded = new TextDecoder().decode(payload);
  } else if (payload && typeof payload.byteLength === 'number' && payload.buffer) {
    decoded = new TextDecoder().decode(
      new Uint8Array(payload.buffer, payload.byteOffset || 0, payload.byteLength)
    );
  }

  const normalized = decoded.trim().toUpperCase();
  if (normalized === 'ON') return 'ON';
  if (normalized === 'OFF') return 'OFF';
  return null;
}

/**
 * Maps battery voltage measured via the 1:2 (two 100kΩ) voltage divider on GPIO 3:
 * - >= 4.35V (5V USB rail present): 'USB'
 * - 3.30V to 4.20V: clamped 0% to 100%
 *
 * @param {number} batteryVolts
 * @returns {string}
 */
export function formatBatteryTelemetry(batteryVolts) {
  const v = Number(batteryVolts);
  if (!Number.isFinite(v)) return '--%';
  if (v >= 4.35) return 'USB';
  const pct = Math.round(((v - 3.3) / (4.2 - 3.3)) * 100);
  const clamped = Math.max(0, Math.min(100, pct));
  return `${clamped}%`;
}

/**
 * Delta check: returns true only if the new serialized OLED frame differs
 * from the previously transmitted frame.
 *
 * @param {string} previousFrame
 * @param {string} nextFrame
 * @returns {boolean}
 */
export function shouldTransmitDelta(previousFrame, nextFrame) {
  return previousFrame !== nextFrame;
}

/**
 * Validates standard 128-bit Bluetooth UUID strings or 16-bit hex UUIDs.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isValidBleUuid(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  const uuid128 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const uuid16 = /^0x[0-9a-f]{4}$/;
  return uuid128.test(trimmed) || uuid16.test(trimmed);
}

/**
 * Formats a Date into HH:MM:SS tabular timestamp.
 *
 * @param {Date} date
 * @returns {string}
 */
export function formatTimestamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Counts words across transcript entries.
 *
 * @param {Array<{ text: string }>} entries
 * @returns {number}
 */
export function countTranscriptWords(entries) {
  if (!Array.isArray(entries)) return 0;
  return entries.reduce((sum, entry) => {
    const cleaned = String(entry?.text ?? '').trim();
    if (!cleaned) return sum;
    return sum + cleaned.split(/\s+/).length;
  }, 0);
}

/**
 * Formats transcript entries into a downloadable plain-text EchoSight lecture log.
 *
 * @param {Array<{ timestamp: string, lang: string, source: string, text: string }>} entries
 * @param {Date} [exportedAt=new Date()]
 * @returns {string}
 */
export function buildTranscriptExport(entries, exportedAt = new Date()) {
  const header = [
    'EchoSight HUD — Live Caption Transcript',
    `Exported: ${exportedAt.toISOString()}`,
    `Entries: ${entries.length}`,
    '------------------------------------------------------------',
    '',
  ];

  const body = entries.map(
    (entry) => `[${entry.timestamp}] (${entry.lang} · ${entry.source}) ${entry.text}`
  );

  return [...header, ...body, ''].join('\n');
}

/* ==========================================================================
   3. Throttled Coalescing BLE Stream Controller
   ========================================================================== */

export function createThrottledTransmitter({ getThrottleMs, onFlush }) {
  let pendingFrame = null;
  let lastTransmittedFrame = '';
  let lastFlushTime = 0;
  let timerId = null;
  let inFlight = false;

  const flush = async () => {
    timerId = null;
    if (inFlight || pendingFrame === null) return;

    const frameToSend = pendingFrame;
    pendingFrame = null;

    if (!shouldTransmitDelta(lastTransmittedFrame, frameToSend)) {
      return;
    }

    inFlight = true;
    const now = Date.now();
    const intervalMs = lastFlushTime > 0 ? now - lastFlushTime : 0;
    lastFlushTime = now;
    lastTransmittedFrame = frameToSend;

    try {
      await onFlush(frameToSend, { intervalMs, timestamp: now });
    } finally {
      inFlight = false;
      if (pendingFrame !== null && timerId === null) {
        scheduleNext();
      }
    }
  };

  const scheduleNext = () => {
    const throttleMs = Math.max(20, Number(getThrottleMs()) || DEFAULT_BLE_CONFIG.throttleMs);
    const elapsed = Date.now() - lastFlushTime;
    const delay = Math.max(0, throttleMs - elapsed);
    timerId = setTimeout(flush, delay);
  };

  return {
    enqueue(frame) {
      if (!shouldTransmitDelta(lastTransmittedFrame, frame) && pendingFrame === null) {
        return false;
      }
      pendingFrame = frame;
      if (!inFlight && timerId === null) {
        const throttleMs = Math.max(20, Number(getThrottleMs()) || DEFAULT_BLE_CONFIG.throttleMs);
        if (Date.now() - lastFlushTime >= throttleMs) {
          flush();
        } else {
          scheduleNext();
        }
      }
      return true;
    },
    resetDelta() {
      lastTransmittedFrame = '';
    },
    cancel() {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      pendingFrame = null;
    },
  };
}

/* ==========================================================================
   4. Browser Application Runtime (Guarded for Node Unit Tests)
   ========================================================================== */

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  initApp();
}

function initApp() {
  // --- DOM Elements ---
  const els = {
    headerBleBtn: document.getElementById('header-ble-btn'),
    compatBanner: document.getElementById('compat-banner'),
    compatTitle: document.getElementById('compat-title'),
    compatMessage: document.getElementById('compat-message'),
    compatDismissBtn: document.getElementById('compat-dismiss-btn'),
    runtimeNotice: document.getElementById('runtime-notice'),
    runtimeNoticeText: document.getElementById('runtime-notice-text'),
    runtimeNoticeClose: document.getElementById('runtime-notice-close'),

    bleStatusDot: document.getElementById('ble-status-dot'),
    metricBleStatus: document.getElementById('metric-ble-status'),
    hudStateDot: document.getElementById('hud-state-dot'),
    metricHudState: document.getElementById('metric-hud-state'),
    metricPacketCount: document.getElementById('metric-packet-count'),
    metricLatency: document.getElementById('metric-latency'),
    metricSpeechStatus: document.getElementById('metric-speech-status'),

    oledScreen: document.getElementById('oled-screen'),
    oledLine1: document.getElementById('oled-line-1'),
    oledLine2: document.getElementById('oled-line-2'),
    oledLine3: document.getElementById('oled-line-3'),
    oledStandbyOverlay: document.getElementById('oled-standby-overlay'),
    oledStandbyReason: document.getElementById('oled-standby-reason'),
    oledByteCount: document.getElementById('oled-byte-count'),
    oledChunkCount: document.getElementById('oled-chunk-count'),
    oledDeltaState: document.getElementById('oled-delta-state'),
    hudWindowLabel: document.getElementById('hud-window-label'),
    hudOpticalLabel: document.getElementById('hud-optical-label'),
    tintGreenBtn: document.getElementById('tint-green-btn'),
    tintWhiteBtn: document.getElementById('tint-white-btn'),
    mirrorToggle: document.getElementById('mirror-toggle'),
    irWaveBtn: document.getElementById('ir-wave-btn'),
    hudPowerBtn: document.getElementById('hud-power-btn'),

    listenToggleBtn: document.getElementById('listen-toggle-btn'),
    listenBtnLabel: document.getElementById('listen-btn-label'),
    bleConnectBtn: document.getElementById('ble-connect-btn'),
    bleBtnLabel: document.getElementById('ble-btn-label'),
    languageSelect: document.getElementById('language-select'),
    liveInterimText: document.getElementById('live-interim-text'),
    demoStreamBtn: document.getElementById('demo-stream-btn'),

    maxLinesSelect: document.getElementById('max-lines-select'),
    maxColsInput: document.getElementById('max-cols-input'),
    maxColsValue: document.getElementById('max-cols-value'),
    maxWindowValue: document.getElementById('max-window-value'),
    hinglishToggle: document.getElementById('hinglish-toggle'),

    testMessageForm: document.getElementById('test-message-form'),
    testMessageInput: document.getElementById('test-message-input'),
    testMessageError: document.getElementById('test-message-error'),

    settingsToggleBtn: document.getElementById('settings-toggle-btn'),
    settingsBody: document.getElementById('settings-body'),
    bleSettingsForm: document.getElementById('ble-settings-form'),
    deviceNameInput: document.getElementById('device-name-input'),
    serviceUuidInput: document.getElementById('service-uuid-input'),
    txUuidInput: document.getElementById('tx-uuid-input'),
    statusUuidInput: document.getElementById('status-uuid-input'),
    throttleMsInput: document.getElementById('throttle-ms-input'),
    throttleMsValue: document.getElementById('throttle-ms-value'),
    chunkSizeInput: document.getElementById('chunk-size-input'),
    settingsFeedback: document.getElementById('settings-feedback'),
    resetSettingsBtn: document.getElementById('reset-settings-btn'),
    accordionSummary: document.querySelector('.accordion-summary'),

    transcriptList: document.getElementById('transcript-list'),
    transcriptEmpty: document.getElementById('transcript-empty'),
    transcriptCount: document.getElementById('transcript-count'),
    transcriptWordCount: document.getElementById('transcript-word-count'),
    copyTranscriptBtn: document.getElementById('copy-transcript-btn'),
    downloadTranscriptBtn: document.getElementById('download-transcript-btn'),
    clearTranscriptBtn: document.getElementById('clear-transcript-btn'),
  };

  // --- Application State ---
  const state = {
    config: loadBleConfig(),
    maxLines: OLED_SPEC.maxLines,
    maxCols: OLED_SPEC.maxCols,
    hinglishEnabled: true,

    bleDevice: null,
    bleServer: null,
    bleCharacteristic: null,
    bleStatusCharacteristic: null,
    bleConnected: false,
    bleConnecting: false,

    hudCaptionsOn: true,
    hudToggleSource: 'Ready',
    lastIrWaveAt: 0,
    lastRawCaptionText: '',

    recognition: null,
    shouldKeepListening: false,
    isListening: false,
    restartTimer: null,
    consecutiveErrors: 0,
    recentFinalContext: '',

    packetCount: 0,
    transcript: [],
    demoTimers: [],
    demoRunning: false,
    noticeTimer: null,
  };

  // --- Capability Detection ---
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const isSecure = window.isSecureContext;

  renderCompatibilityNotice();
  applyConfigToSettingsForm();
  updateFormatSpecUi();
  updateHudPowerUi();

  // --- Throttled BLE & Simulator Transmitter ---
  const transmitter = createThrottledTransmitter({
    getThrottleMs: () => state.config.throttleMs,
    onFlush: async (packetText, meta) => {
      if (!state.hudCaptionsOn) {
        els.oledDeltaState.textContent = 'Paused (HUD OFF)';
        return;
      }

      const chunks = chunkUtf8Payload(packetText, state.config.chunkSize);
      const totalBytes = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const lines = packetText.slice(0, -1).split('\n');

      // Update OLED HUD immediately so simulator matches exact wire frame
      renderOledLines(lines, totalBytes, chunks.length);

      const writeStart = performance.now();
      let sentOverBle = false;

      if (state.bleConnected && state.bleCharacteristic) {
        try {
          for (const chunk of chunks) {
            if (typeof state.bleCharacteristic.writeValueWithoutResponse === 'function') {
              await state.bleCharacteristic.writeValueWithoutResponse(chunk);
            } else {
              await state.bleCharacteristic.writeValue(chunk);
            }
          }
          sentOverBle = true;
        } catch (err) {
          if (typeof state.bleCharacteristic.writeValue === 'function') {
            try {
              for (const chunk of chunks) {
                await state.bleCharacteristic.writeValue(chunk);
              }
              sentOverBle = true;
            } catch (fallbackErr) {
              handleBleWriteFailure(fallbackErr);
              return;
            }
          } else {
            handleBleWriteFailure(err);
            return;
          }
        }
      }

      const writeDuration = Math.max(1, Math.round(performance.now() - writeStart));
      state.packetCount += 1;
      els.metricPacketCount.textContent = String(state.packetCount);

      const reportedMs = meta.intervalMs > 0 ? Math.min(9999, meta.intervalMs) : writeDuration;
      els.metricLatency.textContent = String(reportedMs);
      els.oledDeltaState.textContent = sentOverBle ? 'Streamed via BLE' : 'Simulated frame';
    },
  });

  /* ------------------------------------------------------------------------
     Compatibility & Notifications
     ------------------------------------------------------------------------ */

  function renderCompatibilityNotice() {
    const issues = [];
    if (!isSecure) {
      issues.push('This page is not running over HTTPS (or localhost).');
    }
    if (!SpeechRecognitionCtor) {
      issues.push('Web Speech API is unavailable in this browser.');
    }
    if (!hasWebBluetooth) {
      issues.push('Web Bluetooth (BLE) is unavailable in this browser.');
    }

    if (issues.length === 0) {
      els.compatBanner.hidden = true;
      return;
    }

    els.compatTitle.textContent = 'EchoSight Simulator Mode Active';
    els.compatMessage.textContent = `${issues.join(' ')} Use Chrome or Edge over HTTPS for live mic STT & EchoSight-HUD BLE. Simulator Mode works here.`;
    els.compatBanner.hidden = false;
  }

  function showRuntimeNotice(message, tone = 'info', autoHideMs = 5000) {
    if (state.noticeTimer) {
      clearTimeout(state.noticeTimer);
      state.noticeTimer = null;
    }
    els.runtimeNotice.dataset.tone = tone;
    els.runtimeNoticeText.textContent = message;
    els.runtimeNotice.hidden = false;

    if (autoHideMs > 0) {
      state.noticeTimer = setTimeout(() => {
        els.runtimeNotice.hidden = true;
      }, autoHideMs);
    }
  }

  /* ------------------------------------------------------------------------
     HUD Captions ON / OFF State (LM393 IR Sensor BLE Notify & Local Control)
     ------------------------------------------------------------------------ */

  function updateHudPowerUi() {
    const isOn = state.hudCaptionsOn;
    els.oledScreen.dataset.hudOn = String(isOn);
    els.oledStandbyOverlay.hidden = isOn;

    els.hudStateDot.dataset.state = isOn ? 'on' : 'off';
    els.metricHudState.textContent = isOn
      ? `ON · ${state.hudToggleSource}`
      : `OFF · ${state.hudToggleSource}`;

    els.hudPowerBtn.dataset.hudOn = String(isOn);
    els.hudPowerBtn.setAttribute('aria-pressed', String(isOn));
    els.hudPowerBtn.textContent = isOn ? 'Pause HUD' : 'Resume HUD';

    if (!isOn) {
      els.oledStandbyReason.textContent =
        state.hudToggleSource === 'IR Sensor'
          ? 'Toggled OFF by GPIO 4 IR sensor · Wave 2–4 cm to resume'
          : 'Paused manually · Tap Resume HUD or wave past IR sensor';
      els.oledDeltaState.textContent = 'Paused (HUD OFF)';
    }
  }

  function setHudCaptionsState(nextOn, source) {
    const changed = state.hudCaptionsOn !== nextOn || state.hudToggleSource !== source;
    state.hudCaptionsOn = nextOn;
    state.hudToggleSource = source;
    updateHudPowerUi();

    if (!nextOn) {
      transmitter.cancel();
      if (changed) {
        showRuntimeNotice(
          source === 'IR Sensor'
            ? 'EchoSight HUD toggled OFF via glasses IR sensor. BLE caption sending paused.'
            : 'EchoSight HUD captions paused. Transcript History continues recording.',
          'warning',
          4500
        );
      }
      return;
    }

    transmitter.resetDelta();
    if (state.lastRawCaptionText) {
      pushCaptionToGlasses(state.lastRawCaptionText);
    } else {
      els.oledDeltaState.textContent = 'Ready';
    }

    if (changed) {
      showRuntimeNotice(
        source === 'IR Sensor'
          ? 'EchoSight HUD toggled ON via glasses IR sensor. Caption streaming resumed.'
          : 'EchoSight HUD captions resumed.',
        'success',
        3500
      );
    }
  }

  function handleIrStatusNotification(event) {
    const parsed = parseIrStatusNotification(event?.target?.value);
    if (parsed === 'ON') {
      setHudCaptionsState(true, 'IR Sensor');
    } else if (parsed === 'OFF') {
      setHudCaptionsState(false, 'IR Sensor');
    }
  }

  /* ------------------------------------------------------------------------
     OLED HUD Rendering, Formatting & Caption Pipeline
     ------------------------------------------------------------------------ */

  function updateFormatSpecUi() {
    const totalWindow = state.maxLines * state.maxCols;
    els.maxColsValue.textContent = String(state.maxCols);
    els.maxWindowValue.textContent = String(totalWindow);
    els.hudWindowLabel.textContent = `${state.maxLines} ${state.maxLines === 1 ? 'line' : 'lines'} × ${state.maxCols} chars`;

    els.oledLine2.hidden = state.maxLines < 2;
    els.oledLine3.hidden = state.maxLines < 3;

    if (state.lastRawCaptionText) {
      transmitter.resetDelta();
      pushCaptionToGlasses(state.lastRawCaptionText);
    }
  }

  function renderOledLines(lines, byteLength, chunkCount) {
    els.oledLine1.textContent = lines[0] || '';
    els.oledLine2.textContent = state.maxLines >= 2 ? lines[1] || '' : '';
    els.oledLine3.textContent = state.maxLines >= 3 ? lines[2] || '' : '';
    const encodingLabel = state.hinglishEnabled ? 'ASCII' : 'UTF-8';
    els.oledByteCount.textContent = `${byteLength} B ${encodingLabel}`;
    els.oledChunkCount.textContent = `${chunkCount} BLE ${chunkCount === 1 ? 'chunk' : 'chunks'}`;
  }

  function pushCaptionToGlasses(rawText) {
    state.lastRawCaptionText = rawText;
    const sanitized = sanitizeForOledAscii(rawText, { enabled: state.hinglishEnabled });
    updateInterimDisplay(sanitized || rawText);

    if (!state.hudCaptionsOn) {
      els.oledDeltaState.textContent = 'Paused (HUD OFF)';
      return;
    }

    const lines = formatOledWindow(sanitized, state.maxCols, state.maxLines);
    const packet = buildEsp32Packet(lines, state.maxLines);
    const enqueued = transmitter.enqueue(packet);
    if (!enqueued) {
      els.oledDeltaState.textContent = 'Unchanged (delta skipped)';
    }
  }

  function updateInterimDisplay(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      els.liveInterimText.textContent = 'Waiting for voice input or test message…';
      els.liveInterimText.dataset.empty = 'true';
    } else {
      els.liveInterimText.textContent = trimmed;
      els.liveInterimText.dataset.empty = 'false';
    }
  }

  /* ------------------------------------------------------------------------
     Web Bluetooth (BLE) Connection & Status Notification Subscription
     ------------------------------------------------------------------------ */

  function updateBleStatusUi(statusState, label) {
    els.bleStatusDot.dataset.state = statusState;
    els.metricBleStatus.textContent = label;

    const connected = statusState === 'connected';
    els.bleConnectBtn.dataset.connected = String(connected);
    els.bleConnectBtn.setAttribute('aria-pressed', String(connected));
    els.headerBleBtn.dataset.connected = String(connected);

    if (statusState === 'connecting') {
      els.bleBtnLabel.textContent = 'Connecting…';
      els.headerBleBtn.textContent = 'Connecting…';
      els.bleConnectBtn.disabled = true;
      els.headerBleBtn.disabled = true;
    } else if (connected) {
      els.bleBtnLabel.textContent = 'Disconnect EchoSight';
      els.headerBleBtn.textContent = 'Disconnect';
      els.bleConnectBtn.disabled = false;
      els.headerBleBtn.disabled = false;
    } else {
      els.bleBtnLabel.textContent = `Connect ${state.config.deviceName || 'EchoSight-HUD'}`;
      els.headerBleBtn.textContent = 'Connect HUD';
      els.bleConnectBtn.disabled = false;
      els.headerBleBtn.disabled = false;
    }
  }

  async function toggleBleConnection() {
    if (state.bleConnected) {
      disconnectBle();
      return;
    }

    if (!hasWebBluetooth) {
      showRuntimeNotice(
        'Web Bluetooth is not supported in this browser. Open EchoSight in Chrome or Edge on Android/Desktop over HTTPS to pair EchoSight-HUD.',
        'error',
        7000
      );
      return;
    }

    const { deviceName, serviceUuid, txUuid, statusUuid } = state.config;
    if (!isValidBleUuid(serviceUuid) || !isValidBleUuid(txUuid) || !isValidBleUuid(statusUuid)) {
      showRuntimeNotice(
        'Invalid BLE UUID configuration. Open BLE GATT & Streaming Config to fix or reset defaults.',
        'error',
        6000
      );
      return;
    }

    state.bleConnecting = true;
    updateBleStatusUi('connecting', 'Connecting…');

    try {
      const filters = deviceName
        ? [{ name: deviceName }, { services: [serviceUuid] }]
        : [{ services: [serviceUuid] }];

      const device = await navigator.bluetooth.requestDevice({
        filters,
        optionalServices: [serviceUuid],
      });

      device.addEventListener('gattserverdisconnected', onBleDisconnected);
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(serviceUuid);
      const txCharacteristic = await service.getCharacteristic(txUuid);

      let statusCharacteristic = null;
      try {
        statusCharacteristic = await service.getCharacteristic(statusUuid);
        await statusCharacteristic.startNotifications();
        statusCharacteristic.addEventListener(
          'characteristicvaluechanged',
          handleIrStatusNotification
        );
      } catch {
        // Optional fallback if firmware omits the IR status notify characteristic
        statusCharacteristic = null;
      }

      state.bleDevice = device;
      state.bleServer = server;
      state.bleCharacteristic = txCharacteristic;
      state.bleStatusCharacteristic = statusCharacteristic;
      state.bleConnected = true;
      state.bleConnecting = false;

      const labelName = device.name ? `BLE · ${device.name}` : 'BLE Connected';
      updateBleStatusUi('connected', labelName);
      transmitter.resetDelta();

      if (state.hudCaptionsOn) {
        const currentLines = [
          els.oledLine1.textContent,
          els.oledLine2.textContent,
          els.oledLine3.textContent,
        ].slice(0, state.maxLines);
        transmitter.enqueue(buildEsp32Packet(currentLines, state.maxLines));
      }

      const irNote = statusCharacteristic ? ' IR notify active.' : '';
      showRuntimeNotice(
        `Connected to ${device.name || 'EchoSight-HUD'}.${irNote}`,
        'success',
        4500
      );
    } catch (err) {
      state.bleConnecting = false;
      if (err && err.name === 'NotFoundError') {
        updateBleStatusUi('simulator', 'Simulator Mode');
        showRuntimeNotice('Bluetooth pairing cancelled. Continuing in Simulator Mode.', 'info', 4000);
      } else {
        updateBleStatusUi('error', 'BLE Error');
        showRuntimeNotice(
          `Bluetooth connection failed: ${err?.message || 'Check EchoSight-HUD power switch and NUS UUIDs.'}`,
          'error',
          6500
        );
      }
    }
  }

  function disconnectBle() {
    if (state.bleDevice && state.bleDevice.gatt && state.bleDevice.gatt.connected) {
      state.bleDevice.gatt.disconnect();
    } else {
      onBleDisconnected();
    }
  }

  function onBleDisconnected() {
    if (state.bleStatusCharacteristic) {
      try {
        state.bleStatusCharacteristic.removeEventListener(
          'characteristicvaluechanged',
          handleIrStatusNotification
        );
      } catch {
        // Ignore teardown errors
      }
    }
    if (state.bleDevice) {
      state.bleDevice.removeEventListener('gattserverdisconnected', onBleDisconnected);
    }
    state.bleDevice = null;
    state.bleServer = null;
    state.bleCharacteristic = null;
    state.bleStatusCharacteristic = null;
    state.bleConnected = false;
    state.bleConnecting = false;
    updateBleStatusUi('simulator', 'Simulator Mode');
    showRuntimeNotice('EchoSight-HUD disconnected. Switched back to Simulator Mode.', 'info', 4000);
  }

  function handleBleWriteFailure(err) {
    els.oledDeltaState.textContent = 'BLE write error';
    showRuntimeNotice(
      `BLE transmission interrupted: ${err?.message || 'Device disconnected.'}`,
      'error',
      5000
    );
    if (!state.bleDevice?.gatt?.connected) {
      onBleDisconnected();
    }
  }

  /* ------------------------------------------------------------------------
     Continuous Low-Latency Web Speech API Engine (en-IN & hi-IN)
     ------------------------------------------------------------------------ */

  function updateListeningUi(listening) {
    state.isListening = listening;
    els.listenToggleBtn.dataset.listening = String(listening);
    els.listenToggleBtn.setAttribute('aria-pressed', String(listening));
    els.listenBtnLabel.textContent = listening ? 'Stop Listening' : 'Start Listening';
    els.metricSpeechStatus.textContent = listening
      ? `Listening (${els.languageSelect.value})`
      : 'Idle';
  }

  function createSpeechRecognitionInstance() {
    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = els.languageSelect.value;

    recognition.onstart = () => {
      state.consecutiveErrors = 0;
      updateListeningUi(true);
    };

    recognition.onresult = (event) => {
      let interimChunk = '';
      let finalizedBatch = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcriptPiece = result[0]?.transcript || '';
        if (result.isFinal) {
          finalizedBatch += `${transcriptPiece} `;
        } else {
          interimChunk += transcriptPiece;
        }
      }

      const trimmedFinal = finalizedBatch.trim();
      if (trimmedFinal) {
        addTranscriptEntry(trimmedFinal, els.languageSelect.value, 'Speech');
        state.recentFinalContext = trimmedFinal;
      }

      const combinedDisplay = interimChunk.trim()
        ? `${state.recentFinalContext ? `${state.recentFinalContext} ` : ''}${interimChunk.trim()}`
        : state.recentFinalContext;

      if (combinedDisplay) {
        pushCaptionToGlasses(combinedDisplay);
      }
    };

    recognition.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }

      if (code === 'not-allowed' || code === 'service-not-allowed') {
        state.shouldKeepListening = false;
        updateListeningUi(false);
        showRuntimeNotice(
          'Microphone permission was denied. Allow microphone access in browser settings and tap Start Listening again.',
          'error',
          7000
        );
        return;
      }

      state.consecutiveErrors += 1;
      if (code === 'audio-capture') {
        state.shouldKeepListening = false;
        updateListeningUi(false);
        showRuntimeNotice(
          'No microphone detected. Check your audio input device or use Simulate Speech / Test Message.',
          'error',
          6500
        );
      } else if (code === 'network') {
        showRuntimeNotice(
          'Speech recognition network hiccup. Attempting automatic reconnect…',
          'error',
          4000
        );
      }
    };

    recognition.onend = () => {
      if (!state.shouldKeepListening) {
        updateListeningUi(false);
        return;
      }

      const backoffMs = Math.min(2000, 120 + state.consecutiveErrors * 250);
      els.metricSpeechStatus.textContent = 'Reconnecting…';

      if (state.restartTimer) {
        clearTimeout(state.restartTimer);
      }

      state.restartTimer = setTimeout(() => {
        if (!state.shouldKeepListening) return;
        try {
          state.recognition = createSpeechRecognitionInstance();
          state.recognition.start();
        } catch {
          state.consecutiveErrors += 1;
          if (state.consecutiveErrors < 5 && state.shouldKeepListening) {
            state.restartTimer = setTimeout(() => {
              if (state.shouldKeepListening) {
                try {
                  state.recognition = createSpeechRecognitionInstance();
                  state.recognition.start();
                } catch {
                  state.shouldKeepListening = false;
                  updateListeningUi(false);
                }
              }
            }, 500);
          } else {
            state.shouldKeepListening = false;
            updateListeningUi(false);
          }
        }
      }, backoffMs);
    };

    return recognition;
  }

  function startListening() {
    stopDemoStream();

    if (!SpeechRecognitionCtor) {
      showRuntimeNotice(
        'Web Speech API is not supported in this browser. Use Chrome or Edge on Android/Desktop, or click Simulate Speech to test EchoSight HUD.',
        'error',
        7000
      );
      return;
    }

    state.shouldKeepListening = true;
    state.consecutiveErrors = 0;
    state.recentFinalContext = '';
    els.metricSpeechStatus.textContent = 'Starting mic…';

    try {
      state.recognition = createSpeechRecognitionInstance();
      state.recognition.start();
    } catch (err) {
      state.shouldKeepListening = false;
      updateListeningUi(false);
      showRuntimeNotice(
        `Could not start speech recognition: ${err?.message || 'Try again.'}`,
        'error',
        5500
      );
    }
  }

  function stopListening() {
    state.shouldKeepListening = false;
    if (state.restartTimer) {
      clearTimeout(state.restartTimer);
      state.restartTimer = null;
    }
    if (state.recognition) {
      try {
        state.recognition.onend = null;
        state.recognition.stop();
      } catch {
        // Ignore already stopped state
      }
      state.recognition = null;
    }
    updateListeningUi(false);
  }

  /* ------------------------------------------------------------------------
     Simulated Live Speech Stream (English + Hindi Hinglish Demo)
     ------------------------------------------------------------------------ */

  function stopDemoStream() {
    for (const id of state.demoTimers) {
      clearTimeout(id);
    }
    state.demoTimers = [];
    state.demoRunning = false;
    els.demoStreamBtn.textContent = 'Simulate Speech';
    els.demoStreamBtn.dataset.running = 'false';
    els.demoStreamBtn.setAttribute(
      'aria-label',
      'Run simulated live Hinglish and English caption stream'
    );
  }

  function toggleDemoStream() {
    if (state.demoRunning) {
      stopDemoStream();
      els.metricSpeechStatus.textContent = state.isListening
        ? `Listening (${els.languageSelect.value})`
        : 'Idle';
      return;
    }

    if (state.isListening) {
      stopListening();
    }

    state.demoRunning = true;
    els.demoStreamBtn.textContent = 'Stop Simulation';
    els.demoStreamBtn.dataset.running = 'true';
    els.demoStreamBtn.setAttribute('aria-label', 'Stop simulated live caption stream');
    els.metricSpeechStatus.textContent = 'Simulating speech';

    let elapsed = 0;
    let rollingContext = '';

    DEMO_SPEECH_SEGMENTS.forEach((segment, sIdx) => {
      const words = segment.text.split(' ');
      let partial = '';

      words.forEach((word, wIdx) => {
        elapsed += 170;
        const isLastWord = wIdx === words.length - 1;
        partial = partial ? `${partial} ${word}` : word;
        const snapshotCombined = rollingContext ? `${rollingContext} ${partial}` : partial;

        const timerId = setTimeout(() => {
          pushCaptionToGlasses(snapshotCombined);

          if (isLastWord) {
            addTranscriptEntry(segment.text, segment.lang, 'Simulator');
          }

          if (sIdx === DEMO_SPEECH_SEGMENTS.length - 1 && isLastWord) {
            stopDemoStream();
            els.metricSpeechStatus.textContent = 'Idle';
          }
        }, elapsed);

        state.demoTimers.push(timerId);
      });

      rollingContext = segment.text;
      elapsed += 360;
    });
  }

  /* ------------------------------------------------------------------------
     Classroom Transcript History (Copy, Clear, Download .txt)
     ------------------------------------------------------------------------ */

  function addTranscriptEntry(rawText, lang, source) {
    const cleanOriginal = String(rawText || '').trim();
    if (!cleanOriginal) return;

    const sanitized = sanitizeForOledAscii(cleanOriginal, { enabled: state.hinglishEnabled });
    const displayText =
      sanitized && sanitized.toLowerCase() !== cleanOriginal.toLowerCase() && /[\u0900-\u097F]/.test(cleanOriginal)
        ? `${cleanOriginal} (${sanitized})`
        : cleanOriginal;

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatTimestamp(new Date()),
      lang,
      source,
      text: displayText,
    };

    state.transcript.push(entry);
    renderTranscriptEntry(entry);
    updateTranscriptStats();
  }

  function renderTranscriptEntry(entry) {
    els.transcriptEmpty.hidden = true;

    const article = document.createElement('article');
    article.className = 'transcript-entry';

    const meta = document.createElement('div');
    meta.className = 'transcript-entry-meta';

    const timeEl = document.createElement('time');
    timeEl.className = 'transcript-time';
    timeEl.textContent = entry.timestamp;

    const sep1 = document.createElement('span');
    sep1.setAttribute('aria-hidden', 'true');
    sep1.textContent = '·';

    const langEl = document.createElement('span');
    langEl.textContent = entry.lang;

    const sep2 = document.createElement('span');
    sep2.setAttribute('aria-hidden', 'true');
    sep2.textContent = '·';

    const sourceEl = document.createElement('span');
    sourceEl.textContent = entry.source;

    meta.append(timeEl, sep1, langEl, sep2, sourceEl);

    const textEl = document.createElement('p');
    textEl.className = 'transcript-text';
    textEl.textContent = entry.text;

    article.append(meta, textEl);
    els.transcriptList.appendChild(article);
    els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
  }

  function updateTranscriptStats() {
    const count = state.transcript.length;
    const words = countTranscriptWords(state.transcript);
    els.transcriptCount.textContent = `${count} ${count === 1 ? 'entry' : 'entries'}`;
    els.transcriptWordCount.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;

    const isEmpty = count === 0;
    els.copyTranscriptBtn.disabled = isEmpty;
    els.downloadTranscriptBtn.disabled = isEmpty;
    els.clearTranscriptBtn.disabled = isEmpty;
    els.transcriptEmpty.hidden = !isEmpty;
  }

  async function copyTranscript() {
    if (state.transcript.length === 0) return;
    const text = buildTranscriptExport(state.transcript);

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }

      const prev = els.copyTranscriptBtn.textContent;
      els.copyTranscriptBtn.textContent = 'Copied';
      setTimeout(() => {
        els.copyTranscriptBtn.textContent = prev;
      }, 1500);
    } catch {
      showRuntimeNotice('Clipboard access blocked. Use Download .txt to save the transcript.', 'error', 4500);
    }
  }

  function downloadTranscript() {
    if (state.transcript.length === 0) return;
    const text = buildTranscriptExport(state.transcript);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

    const link = document.createElement('a');
    link.href = url;
    link.download = `echosight-transcript-${stamp}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function clearTranscript() {
    state.transcript = [];
    const entries = els.transcriptList.querySelectorAll('.transcript-entry');
    entries.forEach((node) => node.remove());
    updateTranscriptStats();
  }

  /* ------------------------------------------------------------------------
     BLE Configuration Persistence & Validation
     ------------------------------------------------------------------------ */

  function loadBleConfig() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_BLE_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        deviceName:
          typeof parsed.deviceName === 'string'
            ? parsed.deviceName.trim()
            : DEFAULT_BLE_CONFIG.deviceName,
        serviceUuid: isValidBleUuid(parsed.serviceUuid)
          ? parsed.serviceUuid.trim().toLowerCase()
          : DEFAULT_BLE_CONFIG.serviceUuid,
        txUuid: isValidBleUuid(parsed.txUuid)
          ? parsed.txUuid.trim().toLowerCase()
          : DEFAULT_BLE_CONFIG.txUuid,
        statusUuid: isValidBleUuid(parsed.statusUuid)
          ? parsed.statusUuid.trim().toLowerCase()
          : DEFAULT_BLE_CONFIG.statusUuid,
        throttleMs: Math.min(200, Math.max(40, Number(parsed.throttleMs) || DEFAULT_BLE_CONFIG.throttleMs)),
        chunkSize: [20, 64, 128, 180].includes(Number(parsed.chunkSize))
          ? Number(parsed.chunkSize)
          : DEFAULT_BLE_CONFIG.chunkSize,
      };
    } catch {
      return { ...DEFAULT_BLE_CONFIG };
    }
  }

  function persistBleConfig(config) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function applyConfigToSettingsForm() {
    els.deviceNameInput.value = state.config.deviceName;
    els.serviceUuidInput.value = state.config.serviceUuid;
    els.txUuidInput.value = state.config.txUuid;
    els.statusUuidInput.value = state.config.statusUuid;
    els.throttleMsInput.value = String(state.config.throttleMs);
    els.throttleMsValue.textContent = String(state.config.throttleMs);
    els.chunkSizeInput.value = String(state.config.chunkSize);

    const nameTag = state.config.deviceName || 'Any NUS Device';
    const isDefaultNus =
      state.config.serviceUuid === DEFAULT_BLE_CONFIG.serviceUuid &&
      state.config.txUuid === DEFAULT_BLE_CONFIG.txUuid &&
      state.config.statusUuid === DEFAULT_BLE_CONFIG.statusUuid;
    const uuidLabel = isDefaultNus ? 'NUS GATT (0001/0002/0003)' : 'Custom BLE UUIDs';
    els.accordionSummary.textContent = `${nameTag} · ${uuidLabel} · ${state.config.throttleMs} ms · ${state.config.chunkSize} B`;

    if (!state.bleConnected && !state.bleConnecting) {
      els.bleBtnLabel.textContent = `Connect ${state.config.deviceName || 'EchoSight-HUD'}`;
    }
  }

  function showSettingsFeedback(message, tone = 'success') {
    els.settingsFeedback.textContent = message;
    els.settingsFeedback.dataset.tone = tone;
    els.settingsFeedback.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Event Listeners Wiring
     ------------------------------------------------------------------------ */

  els.compatDismissBtn.addEventListener('click', () => {
    els.compatBanner.hidden = true;
  });

  els.runtimeNoticeClose.addEventListener('click', () => {
    els.runtimeNotice.hidden = true;
  });

  // Primary Actions
  els.listenToggleBtn.addEventListener('click', () => {
    if (state.shouldKeepListening || state.isListening) {
      stopListening();
    } else {
      startListening();
    }
  });

  els.bleConnectBtn.addEventListener('click', toggleBleConnection);
  els.headerBleBtn.addEventListener('click', toggleBleConnection);
  els.demoStreamBtn.addEventListener('click', toggleDemoStream);

  // Hands-Free IR Wave Simulator (with 600 ms hardware debounce cooldown) & Manual HUD Power Toggle
  els.irWaveBtn.addEventListener('click', () => {
    const now = Date.now();
    if (now - state.lastIrWaveAt < OLED_SPEC.irDebounceMs) {
      showRuntimeNotice('IR sensor 600 ms debounce cooldown active.', 'info', 2000);
      return;
    }
    state.lastIrWaveAt = now;
    setHudCaptionsState(!state.hudCaptionsOn, 'IR Sensor');
  });

  els.hudPowerBtn.addEventListener('click', () => {
    setHudCaptionsState(!state.hudCaptionsOn, 'Manual');
  });

  // Language change seamlessly restarts live listening if active
  els.languageSelect.addEventListener('change', () => {
    if (state.shouldKeepListening) {
      stopListening();
      startListening();
    }
  });

  // Caption Window & Hinglish Pipeline Controls
  els.maxLinesSelect.addEventListener('change', () => {
    state.maxLines = Math.max(1, Math.min(3, Number(els.maxLinesSelect.value) || 3));
    updateFormatSpecUi();
  });

  els.maxColsInput.addEventListener('input', () => {
    state.maxCols = Math.max(14, Math.min(22, Number(els.maxColsInput.value) || 20));
    updateFormatSpecUi();
  });

  els.hinglishToggle.addEventListener('change', () => {
    state.hinglishEnabled = els.hinglishToggle.checked;
    if (state.lastRawCaptionText) {
      transmitter.resetDelta();
      pushCaptionToGlasses(state.lastRawCaptionText);
    }
  });

  // OLED Simulator Controls: Phosphor Tint & Configurable Horizontal Mirroring
  els.tintGreenBtn.addEventListener('click', () => {
    els.oledScreen.dataset.tint = 'green';
    els.tintGreenBtn.classList.add('is-active');
    els.tintGreenBtn.setAttribute('aria-pressed', 'true');
    els.tintWhiteBtn.classList.remove('is-active');
    els.tintWhiteBtn.setAttribute('aria-pressed', 'false');
  });

  els.tintWhiteBtn.addEventListener('click', () => {
    els.oledScreen.dataset.tint = 'white';
    els.tintWhiteBtn.classList.add('is-active');
    els.tintWhiteBtn.setAttribute('aria-pressed', 'true');
    els.tintGreenBtn.classList.remove('is-active');
    els.tintGreenBtn.setAttribute('aria-pressed', 'false');
  });

  els.mirrorToggle.addEventListener('change', () => {
    const mirrored = els.mirrorToggle.checked;
    els.oledScreen.dataset.mirrored = String(mirrored);
    els.hudOpticalLabel.textContent = mirrored
      ? '1-reflection combiner (mirrored)'
      : '2-reflection temple-parallel';
  });

  // Custom Test Message Form
  els.testMessageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawValue = els.testMessageInput.value.trim();

    if (!rawValue) {
      els.testMessageError.textContent = 'Enter a message before sending to EchoSight HUD.';
      els.testMessageError.hidden = false;
      els.testMessageInput.focus();
      return;
    }

    els.testMessageError.hidden = true;
    stopDemoStream();
    pushCaptionToGlasses(rawValue);
    addTranscriptEntry(rawValue, els.languageSelect.value, 'Manual');
    els.testMessageInput.value = '';
  });

  els.testMessageInput.addEventListener('input', () => {
    if (!els.testMessageError.hidden) {
      els.testMessageError.hidden = true;
    }
  });

  // Collapsible BLE Settings Accordion
  els.settingsToggleBtn.addEventListener('click', () => {
    const expanded = els.settingsToggleBtn.getAttribute('aria-expanded') === 'true';
    const nextState = !expanded;
    els.settingsToggleBtn.setAttribute('aria-expanded', String(nextState));
    els.settingsBody.hidden = !nextState;
  });

  els.throttleMsInput.addEventListener('input', () => {
    els.throttleMsValue.textContent = els.throttleMsInput.value;
  });

  els.bleSettingsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const deviceName = els.deviceNameInput.value.trim();
    const serviceUuid = els.serviceUuidInput.value.trim().toLowerCase();
    const txUuid = els.txUuidInput.value.trim().toLowerCase();
    const statusUuid = els.statusUuidInput.value.trim().toLowerCase();
    const throttleMs = Number(els.throttleMsInput.value);
    const chunkSize = Number(els.chunkSizeInput.value);

    if (!isValidBleUuid(serviceUuid)) {
      showSettingsFeedback(
        'Service UUID must be a valid 128-bit UUID (e.g. 6e400001-b5a3-f393-e0a9-e50e24dcca9e).',
        'error'
      );
      els.serviceUuidInput.focus();
      return;
    }

    if (!isValidBleUuid(txUuid)) {
      showSettingsFeedback(
        'Write Characteristic UUID must be a valid 128-bit UUID (e.g. 6e400002-b5a3-f393-e0a9-e50e24dcca9e).',
        'error'
      );
      els.txUuidInput.focus();
      return;
    }

    if (!isValidBleUuid(statusUuid)) {
      showSettingsFeedback(
        'Status / Notify UUID must be a valid 128-bit UUID (e.g. 6e400003-b5a3-f393-e0a9-e50e24dcca9e).',
        'error'
      );
      els.statusUuidInput.focus();
      return;
    }

    state.config = { deviceName, serviceUuid, txUuid, statusUuid, throttleMs, chunkSize };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback(
      state.bleConnected
        ? 'Configuration saved. Reconnect EchoSight-HUD to apply new GATT UUIDs.'
        : 'EchoSight BLE configuration saved.',
      'success'
    );
  });

  els.resetSettingsBtn.addEventListener('click', () => {
    state.config = { ...DEFAULT_BLE_CONFIG };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback('Restored default EchoSight-HUD NUS GATT settings.', 'success');
  });

  // Transcript History Actions
  els.copyTranscriptBtn.addEventListener('click', copyTranscript);
  els.downloadTranscriptBtn.addEventListener('click', downloadTranscript);
  els.clearTranscriptBtn.addEventListener('click', clearTranscript);

  // Clean up on page unload
  window.addEventListener('beforeunload', () => {
    stopDemoStream();
    stopListening();
    transmitter.cancel();
  });
}
