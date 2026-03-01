/**
 * Main Application — manages state machine and view transitions.
 */

import './style.css';
import {
  startRecording,
  stopRecording,
  playBuffer,
  stopAll,
  generateOctaves,
  getWaveformData,
} from './audioEngine.js';
import { renderKeyboard, destroyKeyboard } from './keyboard.js';
import { initClipper, getClippedBuffer, playClippedPreview, destroyClipper } from './clipper.js';

// ─── State ──────────────────────────────────────────────────────────

let currentView = 'record';
let recordedBuffer = null;
let clippedBuffer = null;
let noteMap = null;
let isRecording = false;
let isPlaying = false;
let currentPlayback = null;
let recordingStartTime = null;
let timerInterval = null;
let animationFrameId = null;

// ─── DOM References ─────────────────────────────────────────────────

const views = {
  record: document.getElementById('view-record'),
  clip: document.getElementById('view-clip'),
  generate: document.getElementById('view-generate'),
  keyboard: document.getElementById('view-keyboard'),
};

const steps = document.querySelectorAll('.step');

const btnRecord = document.getElementById('btn-record');
const btnStop = document.getElementById('btn-stop');
const btnPlay = document.getElementById('btn-play');
const btnReRecord = document.getElementById('btn-re-record');
const btnNextClip = document.getElementById('btn-next-clip');

// Clip view buttons
const btnClipPlay = document.getElementById('btn-clip-play');
const btnClipReset = document.getElementById('btn-clip-reset');
const btnClipBack = document.getElementById('btn-clip-back');
const btnClipNext = document.getElementById('btn-clip-next');
const clipperContainer = document.getElementById('clipper-container');

const btnGenerate = document.getElementById('btn-generate');
const btnBackRecord = document.getElementById('btn-back-record');

const waveformCanvas = document.getElementById('waveform-canvas');
const waveformCtx = waveformCanvas.getContext('2d');

const waveformMiniCanvas = document.getElementById('waveform-mini-canvas');
const waveformMiniCtx = waveformMiniCanvas.getContext('2d');

const recordingTimer = document.getElementById('recording-timer');
const sampleDuration = document.getElementById('sample-duration');
const generateProgress = document.getElementById('generate-progress');
const progressFill = document.querySelector('.progress-fill');
const pianoContainer = document.getElementById('piano-container');

// ─── View Management ────────────────────────────────────────────────

function showView(viewName) {
  currentView = viewName;

  // Update views
  Object.entries(views).forEach(([name, el]) => {
    el.classList.toggle('active', name === viewName);
  });

  // Update step indicators (4 steps now)
  const stepMap = { record: 1, clip: 2, generate: 3, keyboard: 4 };
  const stepNum = stepMap[viewName] || 1;
  steps.forEach((step) => {
    const s = parseInt(step.dataset.step);
    step.classList.toggle('active', s === stepNum);
    step.classList.toggle('completed', s < stepNum);
  });

  // Animate the connectors
  document.querySelectorAll('.step-connector').forEach((conn, i) => {
    conn.classList.toggle('active', i + 1 < stepNum);
  });
}

// ─── Waveform Drawing ───────────────────────────────────────────────

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { width: rect.width, height: rect.height };
}

function drawLiveWaveform(analyser) {
  const { width, height } = setupCanvas(waveformCanvas);
  const bufferLength = analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);

  function draw() {
    if (!isRecording) return;
    animationFrameId = requestAnimationFrame(draw);

    analyser.getByteTimeDomainData(dataArray);

    waveformCtx.clearRect(0, 0, width, height);

    // Draw grid lines
    waveformCtx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    waveformCtx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const y = (height / 5) * i;
      waveformCtx.beginPath();
      waveformCtx.moveTo(0, y);
      waveformCtx.lineTo(width, y);
      waveformCtx.stroke();
    }

    // Draw waveform
    const gradient = waveformCtx.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, '#a855f7');
    gradient.addColorStop(0.5, '#6366f1');
    gradient.addColorStop(1, '#ec4899');

    waveformCtx.lineWidth = 2;
    waveformCtx.strokeStyle = gradient;
    waveformCtx.beginPath();

    const sliceWidth = width / bufferLength;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
      const v = dataArray[i] / 128.0;
      const y = (v * height) / 2;

      if (i === 0) {
        waveformCtx.moveTo(x, y);
      } else {
        waveformCtx.lineTo(x, y);
      }
      x += sliceWidth;
    }

    waveformCtx.stroke();

    // Glow effect
    waveformCtx.shadowColor = '#a855f7';
    waveformCtx.shadowBlur = 10;
    waveformCtx.stroke();
    waveformCtx.shadowBlur = 0;
  }

  draw();
}

function drawStaticWaveform(ctx, canvas, buffer) {
  const { width, height } = setupCanvas(canvas);
  const waveform = getWaveformData(buffer, Math.floor(width));

  ctx.clearRect(0, 0, width, height);

  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, '#a855f7');
  gradient.addColorStop(0.5, '#6366f1');
  gradient.addColorStop(1, '#ec4899');

  const maxVal = Math.max(...waveform) || 1;

  for (let i = 0; i < waveform.length; i++) {
    const normalised = waveform[i] / maxVal;
    const barHeight = normalised * (height * 0.8);
    const x = i;
    const y = (height - barHeight) / 2;

    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, 1, barHeight);
  }
}

// ─── Timer ──────────────────────────────────────────────────────────

function startTimer() {
  recordingStartTime = Date.now();
  timerInterval = setInterval(() => {
    const elapsed = Date.now() - recordingStartTime;
    const mins = Math.floor(elapsed / 60000)
      .toString()
      .padStart(2, '0');
    const secs = Math.floor((elapsed % 60000) / 1000)
      .toString()
      .padStart(2, '0');
    recordingTimer.textContent = `${mins}:${secs}`;
  }, 200);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

// ─── Event Handlers ─────────────────────────────────────────────────

// Record button
btnRecord.addEventListener('click', async () => {
  try {
    const { analyser } = await startRecording();
    isRecording = true;

    btnRecord.classList.add('hidden');
    btnStop.classList.remove('hidden');
    btnPlay.classList.add('hidden');
    btnReRecord.classList.add('hidden');
    btnNextClip.classList.add('hidden');

    waveformCanvas.parentElement.classList.add('recording');
    startTimer();
    drawLiveWaveform(analyser);
  } catch (err) {
    console.error('Failed to start recording:', err);
    alert('Could not access microphone. Please grant permission and try again.');
  }
});

// Stop button
btnStop.addEventListener('click', async () => {
  try {
    isRecording = false;
    stopTimer();
    cancelAnimationFrame(animationFrameId);

    recordedBuffer = await stopRecording();

    btnStop.classList.add('hidden');
    btnPlay.classList.remove('hidden');
    btnReRecord.classList.remove('hidden');
    btnNextClip.classList.remove('hidden');

    waveformCanvas.parentElement.classList.remove('recording');

    // Draw the static waveform
    drawStaticWaveform(waveformCtx, waveformCanvas, recordedBuffer);
  } catch (err) {
    console.error('Failed to stop recording:', err);
  }
});

// Play button (full recording)
btnPlay.addEventListener('click', () => {
  if (!recordedBuffer) return;

  if (isPlaying && currentPlayback) {
    currentPlayback.stop();
    isPlaying = false;
    btnPlay.classList.remove('playing');
    return;
  }

  isPlaying = true;
  btnPlay.classList.add('playing');
  currentPlayback = playBuffer(recordedBuffer, 1, 1);
  currentPlayback.source.onended = () => {
    isPlaying = false;
    btnPlay.classList.remove('playing');
  };
});

// Re-record button
btnReRecord.addEventListener('click', () => {
  recordedBuffer = null;
  clippedBuffer = null;
  noteMap = null;
  isPlaying = false;

  btnPlay.classList.add('hidden');
  btnReRecord.classList.add('hidden');
  btnNextClip.classList.add('hidden');
  btnRecord.classList.remove('hidden');

  recordingTimer.textContent = '00:00';

  // Clear canvas
  const { width, height } = setupCanvas(waveformCanvas);
  waveformCtx.clearRect(0, 0, width, height);
});

// ─── Navigate to Clip view ──────────────────────────────────────────

btnNextClip.addEventListener('click', () => {
  if (!recordedBuffer) return;
  showView('clip');

  // Initialize clipper after view is visible
  setTimeout(() => {
    initClipper(clipperContainer, recordedBuffer, (info) => {
      // info has { startTime, endTime, clippedDuration }
    });
  }, 100);
});

// Clip: Play preview of clipped region
let clipPreviewPlayback = null;
let isClipPlaying = false;

btnClipPlay.addEventListener('click', () => {
  if (isClipPlaying && clipPreviewPlayback) {
    clipPreviewPlayback.stop();
    isClipPlaying = false;
    btnClipPlay.classList.remove('playing');
    return;
  }

  isClipPlaying = true;
  btnClipPlay.classList.add('playing');
  clipPreviewPlayback = playClippedPreview();
  clipPreviewPlayback.source.onended = () => {
    isClipPlaying = false;
    btnClipPlay.classList.remove('playing');
  };
});

// Clip: Reset selection
btnClipReset.addEventListener('click', () => {
  if (!recordedBuffer) return;
  initClipper(clipperContainer, recordedBuffer, () => { });
});

// Clip: Back to record
btnClipBack.addEventListener('click', () => {
  stopAll();
  destroyClipper();
  isClipPlaying = false;
  btnClipPlay.classList.remove('playing');
  showView('record');
});

// Clip: Next → Generate
btnClipNext.addEventListener('click', () => {
  if (!recordedBuffer) return;

  // Get the clipped buffer
  clippedBuffer = getClippedBuffer();
  destroyClipper();
  isClipPlaying = false;
  btnClipPlay.classList.remove('playing');

  showView('generate');

  // Draw mini waveform of the CLIPPED buffer
  const bufferToUse = clippedBuffer || recordedBuffer;
  setTimeout(() => {
    drawStaticWaveform(waveformMiniCtx, waveformMiniCanvas, bufferToUse);
  }, 100);

  // Show sample duration
  const dur = bufferToUse.duration.toFixed(1);
  sampleDuration.textContent = `${dur}s clipped sample`;
});

// Generate octaves
btnGenerate.addEventListener('click', async () => {
  const bufferToUse = clippedBuffer || recordedBuffer;
  if (!bufferToUse) return;

  btnGenerate.classList.add('hidden');
  generateProgress.classList.remove('hidden');

  noteMap = await generateOctaves(bufferToUse, (progress) => {
    progressFill.style.width = `${Math.round(progress * 100)}%`;
  });

  // Small delay for the animation to complete
  await new Promise((r) => setTimeout(r, 300));

  // Switch to keyboard view
  showView('keyboard');
  renderKeyboard(pianoContainer, noteMap);
});

// Back to record
btnBackRecord.addEventListener('click', () => {
  stopAll();
  destroyKeyboard();
  destroyClipper();
  recordedBuffer = null;
  clippedBuffer = null;
  noteMap = null;
  isPlaying = false;

  btnPlay.classList.add('hidden');
  btnReRecord.classList.add('hidden');
  btnNextClip.classList.add('hidden');
  btnRecord.classList.remove('hidden');

  recordingTimer.textContent = '00:00';

  generateProgress.classList.add('hidden');
  btnGenerate.classList.remove('hidden');
  progressFill.style.width = '0%';

  const { width, height } = setupCanvas(waveformCanvas);
  waveformCtx.clearRect(0, 0, width, height);

  showView('record');
});

// ─── Window Resize ──────────────────────────────────────────────────

window.addEventListener('resize', () => {
  if (recordedBuffer && currentView === 'record') {
    drawStaticWaveform(waveformCtx, waveformCanvas, recordedBuffer);
  }
  if (currentView === 'generate') {
    const buf = clippedBuffer || recordedBuffer;
    if (buf) drawStaticWaveform(waveformMiniCtx, waveformMiniCanvas, buf);
  }
});

// ─── Init ───────────────────────────────────────────────────────────

showView('record');
