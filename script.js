/**
 * PrismCaption — Pure Vanilla JS Companion Engine for ESP32 SSD1306 Smart Glasses
 *
 * Modules included:
 * 1. Pure formatting, delta-detection, UTF-8 chunking, UUID validation & export helpers
 * 2. Throttled, coalescing Web Bluetooth (NUS) streaming engine
 * 3. Continuous, ultra-low-latency Web Speech API controller with auto-restart
 * 4. 128x64 OLED HUD Simulator, Demo Caption stream & Classroom Transcript manager
 */

export const DEFAULT_BLE_CONFIG = Object.freeze({
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  txUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  throttleMs: 70,
  chunkSize: 20,
});

export const OLED_SPEC = Object.freeze({
  maxCols: 21,
  maxLines: 3,
  frameTerminator: '\r',
});

const STORAGE_KEY = 'prismcaption.ble.config.v1';

const DEMO_SPEECH_SEGMENTS = [
  'Good morning everyone welcome to embedded systems.',
  'Today we are testing our real time caption glasses over Bluetooth.',
  'Notice how the OLED display rolls smoothly across three lines.',
];

/* ==========================================================================
   1. Pure Core Logic (Exported for Deterministic Unit Testing)
   ========================================================================== */

/**
 * Normalizes raw speech/manual text and wraps it into a rolling OLED window
 * of at most `maxLines` lines, each at most `maxCols` characters wide.
 * Only the latest `maxLines` lines are kept so fresh words stay visible.
 *
 * @param {string} rawText
 * @param {number} [maxCols=21]
 * @param {number} [maxLines=3]
 * @returns {string[]}
 */
export function formatOledWindow(
  rawText,
  maxCols = OLED_SPEC.maxCols,
  maxLines = OLED_SPEC.maxLines
) {
  if (typeof rawText !== 'string') {
    return ['', '', ''].slice(0, maxLines);
  }

  const normalized = rawText
    .replace(/\r/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return Array.from({ length: maxLines }, () => '');
  }

  const words = normalized.split(' ');
  const wrappedLines = [];
  let currentLine = '';

  const splitLongToken = (token) => {
    const chars = Array.from(token);
    const parts = [];
    for (let i = 0; i < chars.length; i += maxCols) {
      parts.push(chars.slice(i, i + maxCols).join(''));
    }
    return parts;
  };

  for (const word of words) {
    const wordLen = Array.from(word).length;

    if (wordLen > maxCols) {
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
    } else if (Array.from(currentLine).length + 1 + wordLen <= maxCols) {
      currentLine = `${currentLine} ${word}`;
    } else {
      wrappedLines.push(currentLine);
      currentLine = word;
    }
  }

  if (currentLine) {
    wrappedLines.push(currentLine);
  }

  const visible = wrappedLines.slice(-maxLines);
  while (visible.length < maxLines) {
    visible.push('');
  }
  return visible;
}

/**
 * Serializes formatted OLED lines into the exact ESP32 packet payload:
 *   LINE1\nLINE2\nLINE3\r
 * Trailing blank lines are preserved as empty lines or trimmed cleanly
 * while keeping line order intact.
 *
 * @param {string[]} lines
 * @returns {string}
 */
export function buildEsp32Packet(lines) {
  const safeLines = Array.isArray(lines) ? lines.slice(0, OLED_SPEC.maxLines) : [];
  while (safeLines.length < OLED_SPEC.maxLines) {
    safeLines.push('');
  }
  const clean = safeLines.map((line) => String(line ?? '').replace(/[\r\n]/g, ''));
  return `${clean.join('\n')}${OLED_SPEC.frameTerminator}`;
}

/**
 * Encodes a text packet as UTF-8 and chunks it into Uint8Array slices
 * of at most `chunkSize` bytes for safe BLE GATT transmission.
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
 * Delta check: returns true only if the new serialized OLED frame actually
 * differs from the previously transmitted frame.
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
 * Formats transcript entries into a downloadable plain-text lecture log.
 *
 * @param {Array<{ timestamp: string, lang: string, source: string, text: string }>} entries
 * @param {Date} [exportedAt=new Date()]
 * @returns {string}
 */
export function buildTranscriptExport(entries, exportedAt = new Date()) {
  const header = [
    'PrismCaption — Live Caption Transcript',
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
   2. Throttled Coalescing BLE Stream Controller
   ========================================================================== */

/**
 * Creates a throttled "latest-frame-wins" transmitter so rapid interim speech
 * updates never flood or crash the ESP32 BLE receive buffer.
 */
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
   3. Browser Application Runtime (Guarded for Node Unit Tests)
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
    metricPacketCount: document.getElementById('metric-packet-count'),
    metricLatency: document.getElementById('metric-latency'),
    metricSpeechStatus: document.getElementById('metric-speech-status'),

    oledScreen: document.getElementById('oled-screen'),
    oledLine1: document.getElementById('oled-line-1'),
    oledLine2: document.getElementById('oled-line-2'),
    oledLine3: document.getElementById('oled-line-3'),
    oledByteCount: document.getElementById('oled-byte-count'),
    oledChunkCount: document.getElementById('oled-chunk-count'),
    oledDeltaState: document.getElementById('oled-delta-state'),
    hudOpticalLabel: document.getElementById('hud-optical-label'),
    tintGreenBtn: document.getElementById('tint-green-btn'),
    tintWhiteBtn: document.getElementById('tint-white-btn'),
    mirrorToggle: document.getElementById('mirror-toggle'),

    listenToggleBtn: document.getElementById('listen-toggle-btn'),
    listenBtnLabel: document.getElementById('listen-btn-label'),
    bleConnectBtn: document.getElementById('ble-connect-btn'),
    bleBtnLabel: document.getElementById('ble-btn-label'),
    languageSelect: document.getElementById('language-select'),
    liveInterimText: document.getElementById('live-interim-text'),
    demoStreamBtn: document.getElementById('demo-stream-btn'),

    testMessageForm: document.getElementById('test-message-form'),
    testMessageInput: document.getElementById('test-message-input'),
    testMessageError: document.getElementById('test-message-error'),

    settingsToggleBtn: document.getElementById('settings-toggle-btn'),
    settingsBody: document.getElementById('settings-body'),
    bleSettingsForm: document.getElementById('ble-settings-form'),
    serviceUuidInput: document.getElementById('service-uuid-input'),
    txUuidInput: document.getElementById('tx-uuid-input'),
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
    bleDevice: null,
    bleServer: null,
    bleCharacteristic: null,
    bleConnected: false,
    bleConnecting: false,

    recognition: null,
    shouldKeepListening: false,
    isListening: false,
    restartTimer: null,
    consecutiveErrors: 0,
    recentFinalContext: '',

    packetCount: 0,
    lastTransmitTimestamp: 0,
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

  // --- Throttled BLE & Simulator Transmitter ---
  const transmitter = createThrottledTransmitter({
    getThrottleMs: () => state.config.throttleMs,
    onFlush: async (packetText, meta) => {
      const chunks = chunkUtf8Payload(packetText, state.config.chunkSize);
      const totalBytes = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const lines = packetText.slice(0, -1).split('\n');

      // Update OLED HUD immediately on flush so preview matches exact wire frame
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
          // Fallback to writeValue if writeValueWithoutResponse is rejected by GATT server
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

    els.compatTitle.textContent = 'Simulator Mode Active';
    els.compatMessage.textContent = `${issues.join(' ')} Use Chrome or Edge over HTTPS for live mic STT & ESP32 BLE. Simulator Mode works here.`;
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
     OLED HUD Rendering & Caption Pipeline
     ------------------------------------------------------------------------ */

  function renderOledLines(lines, byteLength, chunkCount) {
    els.oledLine1.textContent = lines[0] || '';
    els.oledLine2.textContent = lines[1] || '';
    els.oledLine3.textContent = lines[2] || '';
    els.oledByteCount.textContent = `${byteLength} B UTF-8`;
    els.oledChunkCount.textContent = `${chunkCount} BLE ${chunkCount === 1 ? 'chunk' : 'chunks'}`;
  }

  function pushCaptionToGlasses(text) {
    const lines = formatOledWindow(text, OLED_SPEC.maxCols, OLED_SPEC.maxLines);
    const packet = buildEsp32Packet(lines);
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
     Web Bluetooth (BLE) Connection Management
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
      els.bleBtnLabel.textContent = 'Disconnect Glasses';
      els.headerBleBtn.textContent = 'Disconnect';
      els.bleConnectBtn.disabled = false;
      els.headerBleBtn.disabled = false;
    } else {
      els.bleBtnLabel.textContent = 'Connect Glasses (BLE)';
      els.headerBleBtn.textContent = 'Connect Glasses';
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
        'Web Bluetooth is not supported in this browser. Open PrismCaption in Chrome or Edge on Android/Desktop over HTTPS to pair your ESP32.',
        'error',
        7000
      );
      return;
    }

    const { serviceUuid, txUuid } = state.config;
    if (!isValidBleUuid(serviceUuid) || !isValidBleUuid(txUuid)) {
      showRuntimeNotice(
        'Invalid BLE UUID configuration. Open BLE & Hardware Settings to fix or reset defaults.',
        'error',
        6000
      );
      return;
    }

    state.bleConnecting = true;
    updateBleStatusUi('connecting', 'Connecting…');

    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [serviceUuid] }],
        optionalServices: [serviceUuid],
      });

      device.addEventListener('gattserverdisconnected', onBleDisconnected);
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(serviceUuid);
      const characteristic = await service.getCharacteristic(txUuid);

      state.bleDevice = device;
      state.bleServer = server;
      state.bleCharacteristic = characteristic;
      state.bleConnected = true;
      state.bleConnecting = false;

      const deviceName = device.name ? `BLE · ${device.name}` : 'BLE Connected';
      updateBleStatusUi('connected', deviceName);
      transmitter.resetDelta();

      // Send current visible OLED screen right away so glasses sync immediately
      const currentLines = [
        els.oledLine1.textContent,
        els.oledLine2.textContent,
        els.oledLine3.textContent,
      ];
      transmitter.enqueue(buildEsp32Packet(currentLines));
      showRuntimeNotice(`Connected to ${device.name || 'ESP32 Glasses'}.`, 'success', 4000);
    } catch (err) {
      state.bleConnecting = false;
      if (err && err.name === 'NotFoundError') {
        updateBleStatusUi('simulator', 'Simulator Mode');
        showRuntimeNotice('Bluetooth pairing cancelled. Continuing in Simulator Mode.', 'info', 4000);
      } else {
        updateBleStatusUi('error', 'BLE Error');
        showRuntimeNotice(
          `Bluetooth connection failed: ${err?.message || 'Check ESP32 power and NUS UUIDs.'}`,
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
    if (state.bleDevice) {
      state.bleDevice.removeEventListener('gattserverdisconnected', onBleDisconnected);
    }
    state.bleDevice = null;
    state.bleServer = null;
    state.bleCharacteristic = null;
    state.bleConnected = false;
    state.bleConnecting = false;
    updateBleStatusUi('simulator', 'Simulator Mode');
    showRuntimeNotice('Glasses disconnected. Switched back to Simulator Mode.', 'info', 4000);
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
     Continuous Low-Latency Web Speech API Engine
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
        updateInterimDisplay(interimChunk.trim() || trimmedFinal || combinedDisplay);
        pushCaptionToGlasses(combinedDisplay);
      }
    };

    recognition.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') {
        // Normal during conversational silence; onend will restart cleanly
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

      // Automatic restart so listening never silently dies during pauses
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
          // If start throws InvalidStateError, retry once more gracefully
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
        'Web Speech API is not supported in this browser. Use Chrome or Edge on Android/Desktop, or click Simulate Speech to test the HUD.',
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
     Simulated Live Speech Stream (Built-in Simulator Testing Helper)
     ------------------------------------------------------------------------ */

  function stopDemoStream() {
    for (const id of state.demoTimers) {
      clearTimeout(id);
    }
    state.demoTimers = [];
    state.demoRunning = false;
    els.demoStreamBtn.textContent = 'Simulate Speech';
    els.demoStreamBtn.dataset.running = 'false';
    els.demoStreamBtn.setAttribute('aria-label', 'Run simulated live caption stream');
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

    DEMO_SPEECH_SEGMENTS.forEach((sentence, sIdx) => {
      const words = sentence.split(' ');
      let partial = '';

      words.forEach((word, wIdx) => {
        elapsed += 170;
        const isLastWord = wIdx === words.length - 1;
        partial = partial ? `${partial} ${word}` : word;
        const snapshotPartial = partial;
        const snapshotCombined = rollingContext
          ? `${rollingContext} ${snapshotPartial}`
          : snapshotPartial;

        const timerId = setTimeout(() => {
          updateInterimDisplay(snapshotPartial);
          pushCaptionToGlasses(snapshotCombined);

          if (isLastWord) {
            addTranscriptEntry(sentence, els.languageSelect.value, 'Simulator');
          }

          if (sIdx === DEMO_SPEECH_SEGMENTS.length - 1 && isLastWord) {
            stopDemoStream();
            els.metricSpeechStatus.textContent = 'Idle';
          }
        }, elapsed);

        state.demoTimers.push(timerId);
      });

      rollingContext = sentence;
      elapsed += 360;
    });
  }

  /* ------------------------------------------------------------------------
     Classroom Transcript History (Copy, Clear, Download .txt)
     ------------------------------------------------------------------------ */

  function addTranscriptEntry(text, lang, source) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatTimestamp(new Date()),
      lang,
      source,
      text: cleanText,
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
    link.download = `prismcaption-transcript-${stamp}.txt`;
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
        serviceUuid: isValidBleUuid(parsed.serviceUuid)
          ? parsed.serviceUuid.trim().toLowerCase()
          : DEFAULT_BLE_CONFIG.serviceUuid,
        txUuid: isValidBleUuid(parsed.txUuid)
          ? parsed.txUuid.trim().toLowerCase()
          : DEFAULT_BLE_CONFIG.txUuid,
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
    els.serviceUuidInput.value = state.config.serviceUuid;
    els.txUuidInput.value = state.config.txUuid;
    els.throttleMsInput.value = String(state.config.throttleMs);
    els.throttleMsValue.textContent = String(state.config.throttleMs);
    els.chunkSizeInput.value = String(state.config.chunkSize);

    const isDefaultNus =
      state.config.serviceUuid === DEFAULT_BLE_CONFIG.serviceUuid &&
      state.config.txUuid === DEFAULT_BLE_CONFIG.txUuid;
    const uuidLabel = isDefaultNus ? 'Nordic UART Service (NUS)' : 'Custom BLE UUIDs';
    els.accordionSummary.textContent = `${uuidLabel} · ${state.config.throttleMs} ms throttle · ${state.config.chunkSize} B chunks`;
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

  // Language change seamlessly restarts live listening if active
  els.languageSelect.addEventListener('change', () => {
    if (state.shouldKeepListening) {
      stopListening();
      startListening();
    }
  });

  // OLED Simulator Controls: Phosphor Tint & Horizontal Mirroring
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
    els.hudOpticalLabel.textContent = mirrored ? 'Mirrored (45° prism)' : 'Direct view';
  });

  // Custom Test Message Form
  els.testMessageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const rawValue = els.testMessageInput.value.trim();

    if (!rawValue) {
      els.testMessageError.textContent = 'Enter a message before sending to the OLED glasses.';
      els.testMessageError.hidden = false;
      els.testMessageInput.focus();
      return;
    }

    els.testMessageError.hidden = true;
    stopDemoStream();
    updateInterimDisplay(rawValue);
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
    const serviceUuid = els.serviceUuidInput.value.trim().toLowerCase();
    const txUuid = els.txUuidInput.value.trim().toLowerCase();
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
        'TX Characteristic UUID must be a valid 128-bit UUID (e.g. 6e400002-b5a3-f393-e0a9-e50e24dcca9e).',
        'error'
      );
      els.txUuidInput.focus();
      return;
    }

    state.config = { serviceUuid, txUuid, throttleMs, chunkSize };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback(
      state.bleConnected
        ? 'Configuration saved. Reconnect BLE to apply new UUIDs.'
        : 'BLE configuration saved.',
      'success'
    );
  });

  els.resetSettingsBtn.addEventListener('click', () => {
    state.config = { ...DEFAULT_BLE_CONFIG };
    persistBleConfig(state.config);
    applyConfigToSettingsForm();
    showSettingsFeedback('Restored default Nordic UART Service (NUS) settings.', 'success');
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
