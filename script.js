/**
 * Smart Hearing Display Device — Vanilla JS Companion for Camera-Free ESP32 Smart Glasses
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

export const SAMPLE_CAPTIONS = Object.freeze([
  'Welcome to the Smart Hearing Display Device live caption test.',
  'नमस्ते class 👋 आज का topic optics and BLE streaming है',
  'The SSD1306 OLED renders 3 lines with zero camera for privacy.',
  'Great question! Let us check GPIO 4 IR toggle and USB-C power. 👍',
  'Keep your phone nearby for smooth low-latency Bluetooth captions.',
]);

const STORAGE_KEY = 'echosight.ble.config.v1';

/* ==========================================================================
   1. Devanagari-to-Hinglish, Emoji-to-ASCII & Printable ASCII Sanitization
   ========================================================================== */

const DEVANAGARI_VOWELS = Object.freeze({
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri',
  ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ॲ: 'ae', ऍ: 'e',
});

const DEVANAGARI_CONSONANTS = Object.freeze({
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
  क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f', य़: 'y',
});

const DEVANAGARI_NUKTA_MAP = Object.freeze({
  क: 'q', ख: 'kh', ग: 'gh', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y',
});

const DEVANAGARI_MATRAS = Object.freeze({
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
});

const DEVANAGARI_DIGITS = Object.freeze({
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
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

export function transliterateDevanagariToHinglish(input) {
  if (typeof input !== 'string' || !/[\u0900-\u097F]/.test(input)) {
    return String(input ?? '');
  }

  const chars = Array.from(input);
  let out = '';

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];

    if (DEVANAGARI_DIGITS[ch]) { out += DEVANAGARI_DIGITS[ch]; continue; }
    if (ch === '।' || ch === '॥') { out += '.'; continue; }
    if (ch === 'ॐ') { out += 'om'; continue; }
    if (ch === 'ं') { out += LABIAL_CONSONANTS.has(chars[i + 1]) ? 'm' : 'n'; continue; }
    if (ch === 'ँ') { out += 'n'; continue; }
    if (ch === 'ः') { out += 'h'; continue; }
    if (DEVANAGARI_VOWELS[ch]) { out += DEVANAGARI_VOWELS[ch]; continue; }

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

    if (DEVANAGARI_MATRAS[ch]) { out += DEVANAGARI_MATRAS[ch]; continue; }
    if (ch === HALANT || ch === NUKTA) continue;
    out += ch;
  }

  return out;
}

export function replaceEmojisWithAscii(input) {
  if (typeof input !== 'string') return '';
  let result = input;
  for (const [pattern, replacement] of EMOJI_ASCII_REPLACEMENTS) {
    result = result.replace(pattern, ` ${replacement} `);
  }
  return result;
}

export function sanitizeForOledAscii(rawText, options = { enabled: true }) {
  if (typeof rawText !== 'string') return '';
  if (options && options.enabled === false) {
    return rawText.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
  }

  let text = transliterateDevanagariToHinglish(rawText);
  text = replaceEmojisWithAscii(text);
  text = text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');

  return text.replace(/\s+/g, ' ').trim();
}

/* ==========================================================================
   2. Pure OLED Rolling Window, Packet Framing, Chunking & Hardware Helpers
   ========================================================================== */

/**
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

  const normalized = rawText.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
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

  if (currentLine) wrappedLines.push(currentLine);

  const visible = wrappedLines.slice(-safeLines);
  while (visible.length < safeLines) visible.push('');
  return visible;
}

/**
 * @param {string[]} lines
 * @param {number} [maxLines=3]
 * @returns {string}
 */
export function buildEsp32Packet(lines, maxLines = OLED_SPEC.maxLines) {
  const safeCount = Math.max(1, Math.min(3, Math.floor(Number(maxLines) || OLED_SPEC.maxLines)));
  const safeLines = Array.isArray(lines) ? lines.slice(0, safeCount) : [];
  while (safeLines.length < safeCount) safeLines.push('');
  const clean = safeLines.map((line) => String(line ?? '').replace(/[\r\n]/g, ''));
  return `${clean.join('\n')}${OLED_SPEC.frameTerminator}`;
}

/**
 * @param {string} packetText
 * @param {number} [chunkSize=20]
 * @returns {Uint8Array[]}
 */
export function chunkUtf8Payload(packetText, chunkSize = DEFAULT_BLE_CONFIG.chunkSize) {
  const safeChunkSize = Math.max(1, Math.floor(Number(chunkSize) || 20));
  const bytes = new TextEncoder().encode(packetText);
  if (bytes.length === 0) return [];
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += safeChunkSize) {
    chunks.push(bytes.slice(offset, offset + safeChunkSize));
  }
  return chunks;
}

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

export function formatBatteryTelemetry(batteryVolts) {
  const v = Number(batteryVolts);
  if (!Number.isFinite(v)) return '--%';
  if (v >= 4.35) return 'USB';
  const pct = Math.round(((v - 3.3) / (4.2 - 3.3)) * 100);
  return `${Math.max(0, Math.min(100, pct))}%`;
}

export function shouldTransmitDelta(previousFrame, nextFrame) {
  return previousFrame !== nextFrame;
}

export function isValidBleUuid(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(trimmed) ||
    /^0x[0-9a-f]{4}$/.test(trimmed)
  );
}

export function formatTimestamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function countTranscriptWords(entries) {
  if (!Array.isArray(entries)) return 0;
  return entries.reduce((sum, entry) => {
    const cleaned = String(entry?.text ?? '').trim();
    return cleaned ? sum + cleaned.split(/\s+/).length : sum;
  }, 0);
}

export function buildTranscriptExport(entries, exportedAt = new Date()) {
  const header = [
    'Smart Hearing Display Device — Live Caption Transcript',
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
    if (!shouldTransmitDelta(lastTransmittedFrame, frameToSend)) return;

    inFlight = true;
    const now = Date.now();
    const intervalMs = lastFlushTime > 0 ? now - lastFlushTime : 0;
    lastFlushTime = now;
    lastTransmittedFrame = frameToSend;

    try {
      await onFlush(frameToSend, { intervalMs, timestamp: now });
    } finally {
      inFlight = false;
      if (pendingFrame !== null && timerId === null) scheduleNext();
    }
  };

  const scheduleNext = () => {
    const throttleMs = Math.max(20, Number(getThrottleMs()) || DEFAULT_BLE_CONFIG.throttleMs);
    const delay = Math.max(0, throttleMs - (Date.now() - lastFlushTime));
    timerId = setTimeout(flush, delay);
  };

  return {
    enqueue(frame) {
      if (!shouldTransmitDelta(lastTransmittedFrame, frame) && pendingFrame === null) return false;
      pendingFrame = frame;
      if (!inFlight && timerId === null) {
        const throttleMs = Math.max(20, Number(getThrottleMs()) || DEFAULT_BLE_CONFIG.throttleMs);
        if (Date.now() - lastFlushTime >= throttleMs) flush();
        else scheduleNext();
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
   4. Browser Runtime
   ========================================================================== */

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  initApp();
}

function initApp() {
  const els = {
    compatBanner: document.getElementById('compat-banner'),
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

    oledBezel: document.getElementById('oled-bezel'),
    oledScreen: document.getElementById('oled-screen'),
    oledContent: document.getElementById('oled-content'),
    oledLine1: document.getElementById('oled-line-1'),
    oledLine2: document.getElementById('oled-line-2'),
    oledLine3: document.getElementById('oled-line-3'),
    oledStandbyOverlay: document.getElementById('oled-standby-overlay'),
    oledStandbyReason: document.getElementById('oled-standby-reason'),
    hudWindowLabel: document.getElementById('hud-window-label'),
    hudOpticalLabel: document.getElementById('hud-optical-label'),
    signalWave: document.getElementById('signal-wave'),
    mirrorToggle: document.getElementById('mirror-toggle'),
    hudPowerBtn: document.getElementById('hud-power-btn'),

    listenToggleBtn: document.getElementById('listen-toggle-btn'),
    listenBtnLabel: document.getElementById('listen-btn-label'),
    bleConnectBtn: document.getElementById('ble-connect-btn'),
    bleBtnLabel: document.getElementById('ble-btn-label'),
    sampleCaptionBtn: document.getElementById('sample-caption-btn'),
    sampleBtnLabel: document.getElementById('sample-btn-label'),
    languageSelect: document.getElementById('language-select'),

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
    settingsSummary: document.getElementById('settings-summary'),
    hardwareToggleBtn: document.getElementById('hardware-toggle-btn'),
    hardwareBody: document.getElementById('hardware-body'),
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

    transcriptList: document.getElementById('transcript-list'),
    transcriptEmpty: document.getElementById('transcript-empty'),
    transcriptCount: document.getElementById('transcript-count'),
    copyTranscriptBtn: document.getElementById('copy-transcript-btn'),
    downloadTranscriptBtn: document.getElementById('download-transcript-btn'),
    clearTranscriptBtn: document.getElementById('clear-transcript-btn'),
  };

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
    hudToggleSource: 'Manual',
    lastRawCaptionText: '',

    recognition: null,
    shouldKeepListening: false,
    isListening: false,
    restartTimer: null,
    consecutiveErrors: 0,
    recentFinalContext: '',

    packetCount: 0,
    transcript: [],
    noticeTimer: null,
    sampleTimer: null,
    samplePlaying: false,
    sampleIndex: 0,
  };

  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const isSecure = window.isSecureContext;

  renderCompatibilityNotice();
  applyConfigToSettingsForm();
  updateFormatSpecUi();
  updateHudPowerUi();

  const transmitter = createThrottledTransmitter({
    getThrottleMs: () => state.config.throttleMs,
    onFlush: async (packetText, meta) => {
      if (!state.hudCaptionsOn) return;

      const chunks = chunkUtf8Payload(packetText, state.config.chunkSize);
      const lines = packetText.slice(0, -1).split('\n');
      renderOledLines(lines);

      const writeStart = performance.now();

      if (state.bleConnected && state.bleCharacteristic) {
        try {
          for (const chunk of chunks) {
            if (typeof state.bleCharacteristic.writeValueWithoutResponse === 'function') {
              await state.bleCharacteristic.writeValueWithoutResponse(chunk);
            } else {
              await state.bleCharacteristic.writeValue(chunk);
            }
          }
        } catch (err) {
          if (typeof state.bleCharacteristic.writeValue === 'function') {
            try {
              for (const chunk of chunks) {
                await state.bleCharacteristic.writeValue(chunk);
              }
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
      els.metricLatency.textContent = String(
        meta.intervalMs > 0 ? Math.min(9999, meta.intervalMs) : writeDuration
      );
    },
  });

  function renderCompatibilityNotice() {
    const missing = [];
    if (!isSecure) missing.push('HTTPS required');
    if (!SpeechRecognitionCtor) missing.push('Web Speech API unavailable');
    if (!hasWebBluetooth) missing.push('Web Bluetooth unavailable');

    if (missing.length === 0) {
      els.compatBanner.hidden = true;
      return;
    }

    els.compatMessage.textContent = `Simulator Mode (${missing.join(' · ')}). Use Chrome or Edge over HTTPS for live mic & BLE.`;
    els.compatBanner.hidden = false;
  }

  function showRuntimeNotice(message, tone = 'info', autoHideMs = 4500) {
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

  function updateHudPowerUi() {
    const isOn = state.hudCaptionsOn;
    els.oledScreen.dataset.hudOn = String(isOn);
    els.oledStandbyOverlay.hidden = isOn;

    els.hudStateDot.dataset.state = isOn ? 'on' : 'off';
    const irSuffix = state.hudToggleSource === 'IR Sensor' ? ' (IR)' : '';
    els.metricHudState.textContent = isOn ? `HUD ON${irSuffix}` : `HUD OFF${irSuffix}`;

    els.hudPowerBtn.dataset.hudOn = String(isOn);
    els.hudPowerBtn.setAttribute('aria-pressed', String(isOn));
    els.hudPowerBtn.textContent = isOn ? 'HUD ON' : 'HUD OFF';

    if (!isOn) {
      els.oledStandbyReason.textContent =
        state.hudToggleSource === 'IR Sensor'
          ? 'Toggled OFF by GPIO 4 IR sensor · Wave 2–4 cm to resume'
          : 'Paused · Wave past IR sensor or tap HUD OFF to resume';
    }
  }

  function setHudCaptionsState(nextOn, source) {
    const changed = state.hudCaptionsOn !== nextOn || state.hudToggleSource !== source;
    state.hudCaptionsOn = nextOn;
    state.hudToggleSource = source;
    updateHudPowerUi();

    if (!nextOn) {
      transmitter.cancel();
      if (changed && source === 'IR Sensor') {
        showRuntimeNotice('HUD toggled OFF by glasses IR sensor.', 'warning', 3500);
      }
      return;
    }

    transmitter.resetDelta();
    if (state.lastRawCaptionText) {
      pushCaptionToGlasses(state.lastRawCaptionText);
    }
    if (changed && source === 'IR Sensor') {
      showRuntimeNotice('HUD resumed by glasses IR sensor.', 'success', 3000);
    }
  }

  function handleIrStatusNotification(event) {
    const parsed = parseIrStatusNotification(event?.target?.value);
    if (parsed === 'ON') setHudCaptionsState(true, 'IR Sensor');
    else if (parsed === 'OFF') setHudCaptionsState(false, 'IR Sensor');
  }

  function updateSettingsSummary() {
    const nameTag = state.config.deviceName || 'Any NUS';
    els.settingsSummary.textContent = `${nameTag} · ${state.maxLines}×${state.maxCols} · ${state.config.throttleMs} ms`;
  }

  function updateFormatSpecUi() {
    els.maxColsValue.textContent = String(state.maxCols);
    els.maxWindowValue.textContent = String(state.maxLines * state.maxCols);
    els.hudWindowLabel.textContent = `${state.maxLines}×${state.maxCols}`;
    els.oledLine2.hidden = state.maxLines < 2;
    els.oledLine3.hidden = state.maxLines < 3;
    updateSettingsSummary();

    if (state.lastRawCaptionText) {
      transmitter.resetDelta();
      pushCaptionToGlasses(state.lastRawCaptionText);
    }
  }

  function syncActivityIndicators() {
    const active = state.isListening || state.samplePlaying;
    if (els.signalWave) els.signalWave.dataset.active = String(active);
    if (els.oledBezel) els.oledBezel.dataset.active = String(active);
  }

  function renderOledLines(lines) {
    els.oledLine1.textContent = lines[0] || '';
    els.oledLine2.textContent = state.maxLines >= 2 ? lines[1] || '' : '';
    els.oledLine3.textContent = state.maxLines >= 3 ? lines[2] || '' : '';
    if (els.oledContent) {
      els.oledContent.classList.remove('frame-pop');
      void els.oledContent.offsetWidth;
      els.oledContent.classList.add('frame-pop');
    }
  }

  function pushCaptionToGlasses(rawText) {
    state.lastRawCaptionText = rawText;
    if (!state.hudCaptionsOn) return;

    const sanitized = sanitizeForOledAscii(rawText, { enabled: state.hinglishEnabled });
    const lines = formatOledWindow(sanitized, state.maxCols, state.maxLines);
    transmitter.enqueue(buildEsp32Packet(lines, state.maxLines));
  }

  function updateBleStatusUi(statusState, label) {
    els.bleStatusDot.dataset.state = statusState;
    els.metricBleStatus.textContent = label;
    const connected = statusState === 'connected';
    els.bleConnectBtn.dataset.connected = String(connected);
    els.bleConnectBtn.setAttribute('aria-pressed', String(connected));

    if (statusState === 'connecting') {
      els.bleBtnLabel.textContent = 'Connecting…';
      els.bleConnectBtn.disabled = true;
    } else if (connected) {
      els.bleBtnLabel.textContent = 'Disconnect';
      els.bleConnectBtn.disabled = false;
    } else {
      els.bleBtnLabel.textContent = 'Connect Glasses (BLE)';
      els.bleConnectBtn.disabled = false;
    }
  }

  async function toggleBleConnection() {
    if (state.bleConnected) {
      disconnectBle();
      return;
    }
    if (!hasWebBluetooth) {
      showRuntimeNotice('Web Bluetooth requires Chrome or Edge over HTTPS.', 'error', 5000);
      return;
    }

    const { deviceName, serviceUuid, txUuid, statusUuid } = state.config;
    if (!isValidBleUuid(serviceUuid) || !isValidBleUuid(txUuid) || !isValidBleUuid(statusUuid)) {
      showRuntimeNotice('Invalid BLE UUID in Settings.', 'error', 5000);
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
        statusCharacteristic.addEventListener('characteristicvaluechanged', handleIrStatusNotification);
      } catch {
        statusCharacteristic = null;
      }

      state.bleDevice = device;
      state.bleServer = server;
      state.bleCharacteristic = txCharacteristic;
      state.bleStatusCharacteristic = statusCharacteristic;
      state.bleConnected = true;
      state.bleConnecting = false;

      updateBleStatusUi('connected', device.name || 'BLE Connected');
      transmitter.resetDelta();

      if (state.hudCaptionsOn) {
        const currentLines = [
          els.oledLine1.textContent,
          els.oledLine2.textContent,
          els.oledLine3.textContent,
        ].slice(0, state.maxLines);
        transmitter.enqueue(buildEsp32Packet(currentLines, state.maxLines));
      }

      showRuntimeNotice(`Connected to ${device.name || 'EchoSight-HUD'}.`, 'success', 3500);
    } catch (err) {
      state.bleConnecting = false;
      if (err && err.name === 'NotFoundError') {
        updateBleStatusUi('simulator', 'Simulator');
      } else {
        updateBleStatusUi('error', 'BLE Error');
        showRuntimeNotice(`BLE failed: ${err?.message || 'Check device power.'}`, 'error', 5500);
      }
    }
  }

  function disconnectBle() {
    if (state.bleDevice?.gatt?.connected) state.bleDevice.gatt.disconnect();
    else onBleDisconnected();
  }

  function onBleDisconnected() {
    if (state.bleStatusCharacteristic) {
      try {
        state.bleStatusCharacteristic.removeEventListener(
          'characteristicvaluechanged',
          handleIrStatusNotification
        );
      } catch {}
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
    updateBleStatusUi('simulator', 'Simulator');
  }

  function handleBleWriteFailure(err) {
    showRuntimeNotice(`BLE write error: ${err?.message || 'Disconnected.'}`, 'error', 4500);
    if (!state.bleDevice?.gatt?.connected) onBleDisconnected();
  }

  function updateListeningUi(listening) {
    state.isListening = listening;
    els.listenToggleBtn.dataset.listening = String(listening);
    els.listenToggleBtn.setAttribute('aria-pressed', String(listening));
    els.listenBtnLabel.textContent = listening ? 'Stop Listening' : 'Start Listening';
    syncActivityIndicators();
  }

  function stopSampleCaption() {
    if (state.sampleTimer !== null) {
      clearTimeout(state.sampleTimer);
      state.sampleTimer = null;
    }
    state.samplePlaying = false;
    if (els.sampleCaptionBtn) {
      els.sampleCaptionBtn.dataset.playing = 'false';
      els.sampleCaptionBtn.setAttribute('aria-pressed', 'false');
    }
    if (els.sampleBtnLabel) els.sampleBtnLabel.textContent = 'Sample Caption';
    syncActivityIndicators();
  }

  function startSampleCaption() {
    if (state.samplePlaying) {
      stopSampleCaption();
      return;
    }

    const phrase = SAMPLE_CAPTIONS[state.sampleIndex % SAMPLE_CAPTIONS.length];
    state.sampleIndex = (state.sampleIndex + 1) % SAMPLE_CAPTIONS.length;
    const words = phrase.split(' ');
    const lang = /[\u0900-\u097F]/.test(phrase) ? 'hi-IN' : els.languageSelect.value;

    state.samplePlaying = true;
    els.sampleCaptionBtn.dataset.playing = 'true';
    els.sampleCaptionBtn.setAttribute('aria-pressed', 'true');
    els.sampleBtnLabel.textContent = 'Stop Sample';
    syncActivityIndicators();

    let cursor = 0;
    const step = () => {
      if (!state.samplePlaying) return;
      cursor += 1;
      const partial = words.slice(0, cursor).join(' ');
      pushCaptionToGlasses(partial);

      if (cursor < words.length) {
        state.sampleTimer = setTimeout(step, 260);
      } else {
        addTranscriptEntry(phrase, lang, 'Sample');
        stopSampleCaption();
      }
    };

    step();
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
        const piece = result[0]?.transcript || '';
        if (result.isFinal) finalizedBatch += `${piece} `;
        else interimChunk += piece;
      }

      const trimmedFinal = finalizedBatch.trim();
      if (trimmedFinal) {
        addTranscriptEntry(trimmedFinal, els.languageSelect.value, 'Speech');
        state.recentFinalContext = trimmedFinal;
      }

      const combinedDisplay = interimChunk.trim()
        ? `${state.recentFinalContext ? `${state.recentFinalContext} ` : ''}${interimChunk.trim()}`
        : state.recentFinalContext;

      if (combinedDisplay) pushCaptionToGlasses(combinedDisplay);
    };

    recognition.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') return;

      if (code === 'not-allowed' || code === 'service-not-allowed') {
        state.shouldKeepListening = false;
        updateListeningUi(false);
        showRuntimeNotice('Microphone permission denied.', 'error', 6000);
        return;
      }

      state.consecutiveErrors += 1;
      if (code === 'audio-capture') {
        state.shouldKeepListening = false;
        updateListeningUi(false);
        showRuntimeNotice('No microphone detected.', 'error', 5500);
      }
    };

    recognition.onend = () => {
      if (!state.shouldKeepListening) {
        updateListeningUi(false);
        return;
      }

      const backoffMs = Math.min(2000, 120 + state.consecutiveErrors * 250);
      if (state.restartTimer) clearTimeout(state.restartTimer);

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
    if (!SpeechRecognitionCtor) {
      showRuntimeNotice('Web Speech API requires Chrome or Edge.', 'error', 5000);
      return;
    }

    state.shouldKeepListening = true;
    state.consecutiveErrors = 0;
    state.recentFinalContext = '';

    try {
      state.recognition = createSpeechRecognitionInstance();
      state.recognition.start();
    } catch (err) {
      state.shouldKeepListening = false;
      updateListeningUi(false);
      showRuntimeNotice(`Speech error: ${err?.message || 'Try again.'}`, 'error', 5000);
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
      } catch {}
      state.recognition = null;
    }
    updateListeningUi(false);
  }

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

    const sep = document.createElement('span');
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';

    const langEl = document.createElement('span');
    langEl.textContent = entry.lang;

    const sep2 = document.createElement('span');
    sep2.setAttribute('aria-hidden', 'true');
    sep2.textContent = '·';

    const sourceEl = document.createElement('span');
    sourceEl.className = 'transcript-source';
    sourceEl.dataset.source = entry.source;
    sourceEl.textContent = entry.source;

    meta.append(timeEl, sep, langEl, sep2, sourceEl);

    const textEl = document.createElement('p');
    textEl.className = 'transcript-text';
    textEl.textContent = entry.text;

    article.append(meta, textEl);
    els.transcriptList.appendChild(article);
    els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
  }

  function updateTranscriptStats() {
    const count = state.transcript.length;
    els.transcriptCount.textContent = `${count} ${count === 1 ? 'entry' : 'entries'}`;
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
      els.copyTranscriptBtn.textContent = 'Copied';
      setTimeout(() => {
        els.copyTranscriptBtn.textContent = 'Copy';
      }, 1400);
    } catch {
      showRuntimeNotice('Clipboard blocked. Use .txt download.', 'error', 4000);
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
    link.download = `smart-hearing-display-transcript-${stamp}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function clearTranscript() {
    state.transcript = [];
    els.transcriptList.querySelectorAll('.transcript-entry').forEach((node) => node.remove());
    updateTranscriptStats();
  }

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
    } catch {}
  }

  function applyConfigToSettingsForm() {
    els.deviceNameInput.value = state.config.deviceName;
    els.serviceUuidInput.value = state.config.serviceUuid;
    els.txUuidInput.value = state.config.txUuid;
    els.statusUuidInput.value = state.config.statusUuid;
    els.throttleMsInput.value = String(state.config.throttleMs);
    els.throttleMsValue.textContent = String(state.config.throttleMs);
    els.chunkSizeInput.value = String(state.config.chunkSize);
    updateSettingsSummary();

    if (!state.bleConnected && !state.bleConnecting) {
      els.bleBtnLabel.textContent = 'Connect Glasses (BLE)';
    }
  }

  function showSettingsFeedback(message, tone = 'success') {
    els.settingsFeedback.textContent = message;
    els.settingsFeedback.dataset.tone = tone;
    els.settingsFeedback.hidden = false;
  }

  // --- Event Listeners ---
  els.compatDismissBtn.addEventListener('click', () => { els.compatBanner.hidden = true; });
  els.runtimeNoticeClose.addEventListener('click', () => { els.runtimeNotice.hidden = true; });

  els.listenToggleBtn.addEventListener('click', () => {
    if (state.shouldKeepListening || state.isListening) stopListening();
    else startListening();
  });

  els.bleConnectBtn.addEventListener('click', toggleBleConnection);

  els.sampleCaptionBtn.addEventListener('click', startSampleCaption);

  els.hudPowerBtn.addEventListener('click', () => {
    setHudCaptionsState(!state.hudCaptionsOn, 'Manual');
  });

  els.languageSelect.addEventListener('change', () => {
    if (state.shouldKeepListening) {
      stopListening();
      startListening();
    }
  });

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

  els.mirrorToggle.addEventListener('change', () => {
    const mirrored = els.mirrorToggle.checked;
    els.oledScreen.dataset.mirrored = String(mirrored);
    els.hudOpticalLabel.textContent = mirrored ? 'Mirrored' : 'Normal';
  });

  els.testMessageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawValue = els.testMessageInput.value.trim();
    if (!rawValue) {
      els.testMessageError.textContent = 'Enter a caption to send.';
      els.testMessageError.hidden = false;
      els.testMessageInput.focus();
      return;
    }
    els.testMessageError.hidden = true;
    pushCaptionToGlasses(rawValue);
    addTranscriptEntry(rawValue, els.languageSelect.value, 'Manual');
    els.testMessageInput.value = '';
  });

  els.testMessageInput.addEventListener('input', () => {
    if (!els.testMessageError.hidden) els.testMessageError.hidden = true;
  });

  els.settingsToggleBtn.addEventListener('click', () => {
    const nextState = els.settingsToggleBtn.getAttribute('aria-expanded') !== 'true';
    els.settingsToggleBtn.setAttribute('aria-expanded', String(nextState));
    els.settingsBody.hidden = !nextState;
  });

  els.hardwareToggleBtn.addEventListener('click', () => {
    const nextState = els.hardwareToggleBtn.getAttribute('aria-expanded') !== 'true';
    els.hardwareToggleBtn.setAttribute('aria-expanded', String(nextState));
    els.hardwareBody.hidden = !nextState;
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
      showSettingsFeedback('Invalid Service UUID.', 'error');
      els.serviceUuidInput.focus();
      return;
    }
    if (!isValidBleUuid(txUuid)) {
      showSettingsFeedback('Invalid Write UUID.', 'error');
      els.txUuidInput.focus();
      return;
    }
    if (!isValidBleUuid(statusUuid)) {
      showSettingsFeedback('Invalid Notify UUID.', 'error');
      els.statusUuidInput.focus();
      return;
    }

    state.config = { deviceName, serviceUuid, txUuid, statusUuid, throttleMs, chunkSize };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback('Saved.', 'success');
  });

  els.resetSettingsBtn.addEventListener('click', () => {
    state.config = { ...DEFAULT_BLE_CONFIG };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback('Defaults restored.', 'success');
  });

  els.copyTranscriptBtn.addEventListener('click', copyTranscript);
  els.downloadTranscriptBtn.addEventListener('click', downloadTranscript);
  els.clearTranscriptBtn.addEventListener('click', clearTranscript);

  window.addEventListener('beforeunload', () => {
    stopListening();
    stopSampleCaption();
    transmitter.cancel();
  });
}
