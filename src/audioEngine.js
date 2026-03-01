/**
 * Audio Engine — handles recording, playback, and octave generation
 * using the Web Audio API.
 */

let audioContext = null;

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
  return audioContext;
}

// ─── Recording ──────────────────────────────────────────────────────

let mediaRecorder = null;
let recordedChunks = [];
let recordingStream = null;
let analyserNode = null;

/**
 * Start recording audio from the microphone.
 * @returns {Promise<{ analyser: AnalyserNode }>}
 */
export async function startRecording() {
  const ctx = getAudioContext();
  recordedChunks = [];

  recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  mediaRecorder = new MediaRecorder(recordingStream);

  // Create analyser for live waveform
  const source = ctx.createMediaStreamSource(recordingStream);
  analyserNode = ctx.createAnalyser();
  analyserNode.fftSize = 2048;
  source.connect(analyserNode);

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.start(100); // collect data every 100ms

  return { analyser: analyserNode };
}

/**
 * Stop recording and return the decoded AudioBuffer.
 * @returns {Promise<AudioBuffer>}
 */
export async function stopRecording() {
  return new Promise((resolve, reject) => {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
      reject(new Error('Not recording'));
      return;
    }

    mediaRecorder.onstop = async () => {
      // Stop all tracks
      if (recordingStream) {
        recordingStream.getTracks().forEach((t) => t.stop());
        recordingStream = null;
      }

      const blob = new Blob(recordedChunks, { type: 'audio/webm' });
      const arrayBuffer = await blob.arrayBuffer();
      const ctx = getAudioContext();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      resolve(audioBuffer);
    };

    mediaRecorder.stop();
  });
}

// ─── Playback ───────────────────────────────────────────────────────

let activeSourceNodes = [];

/**
 * Play an AudioBuffer at a given playback rate.
 * @param {AudioBuffer} buffer
 * @param {number} rate - playbackRate (1 = original pitch)
 * @param {number} [gain=1] - volume
 * @returns {{ source: AudioBufferSourceNode, stop: () => void }}
 */
export function playBuffer(buffer, rate = 1, gain = 1) {
  const ctx = getAudioContext();
  const source = ctx.createBufferSource();
  const gainNode = ctx.createGain();

  source.buffer = buffer;
  source.playbackRate.value = rate;
  gainNode.gain.value = gain;

  source.connect(gainNode);
  gainNode.connect(ctx.destination);

  source.start(0);
  activeSourceNodes.push(source);

  source.onended = () => {
    activeSourceNodes = activeSourceNodes.filter((s) => s !== source);
  };

  return {
    source,
    stop: () => {
      try {
        source.stop();
      } catch (_) {
        // already stopped
      }
    },
  };
}

/**
 * Stop all currently playing sources.
 */
export function stopAll() {
  activeSourceNodes.forEach((s) => {
    try {
      s.stop();
    } catch (_) { }
  });
  activeSourceNodes = [];
}

// ─── Octave Generation ──────────────────────────────────────────────

/**
 * Note definitions for 2 octaves (C3–B4).
 * Each note gets a semitone offset from C4 (middle C).
 */
const NOTES = [
  // Octave 3 (lower)
  { name: 'C3', semitone: -12 },
  { name: 'C#3', semitone: -11 },
  { name: 'D3', semitone: -10 },
  { name: 'D#3', semitone: -9 },
  { name: 'E3', semitone: -8 },
  { name: 'F3', semitone: -7 },
  { name: 'F#3', semitone: -6 },
  { name: 'G3', semitone: -5 },
  { name: 'G#3', semitone: -4 },
  { name: 'A3', semitone: -3 },
  { name: 'A#3', semitone: -2 },
  { name: 'B3', semitone: -1 },
  // Octave 4 (upper)
  { name: 'C4', semitone: 0 },
  { name: 'C#4', semitone: 1 },
  { name: 'D4', semitone: 2 },
  { name: 'D#4', semitone: 3 },
  { name: 'E4', semitone: 4 },
  { name: 'F4', semitone: 5 },
  { name: 'F#4', semitone: 6 },
  { name: 'G4', semitone: 7 },
  { name: 'G#4', semitone: 8 },
  { name: 'A4', semitone: 9 },
  { name: 'A#4', semitone: 10 },
  { name: 'B4', semitone: 11 },
];

/**
 * Generate playback rates for all notes based on a base sample.
 * The base sample is mapped to C4 (middle C).
 * @param {AudioBuffer} baseBuffer
 * @param {function} [onProgress] - callback with progress 0→1
 * @returns {Promise<Map<string, { rate: number, buffer: AudioBuffer }>>}
 */
export async function generateOctaves(baseBuffer, onProgress) {
  const noteMap = new Map();

  for (let i = 0; i < NOTES.length; i++) {
    const note = NOTES[i];
    const rate = Math.pow(2, note.semitone / 12);
    noteMap.set(note.name, { rate, buffer: baseBuffer });

    if (onProgress) {
      onProgress((i + 1) / NOTES.length);
    }
    // Small delay for visual progress
    await new Promise((r) => setTimeout(r, 40));
  }

  return noteMap;
}

/**
 * Get the list of note definitions.
 */
export function getNoteDefinitions() {
  return NOTES;
}

// ─── Clipping ───────────────────────────────────────────────────────

/**
 * Clip (trim) an AudioBuffer to a specific time range.
 * @param {AudioBuffer} buffer
 * @param {number} startTime - start time in seconds
 * @param {number} endTime - end time in seconds
 * @returns {AudioBuffer}
 */
export function clipBuffer(buffer, startTime, endTime) {
  const ctx = getAudioContext();
  const sampleRate = buffer.sampleRate;
  const channels = buffer.numberOfChannels;

  const startSample = Math.floor(startTime * sampleRate);
  const endSample = Math.min(Math.floor(endTime * sampleRate), buffer.length);
  const length = endSample - startSample;

  if (length <= 0) return buffer;

  const clipped = ctx.createBuffer(channels, length, sampleRate);

  for (let ch = 0; ch < channels; ch++) {
    const source = buffer.getChannelData(ch);
    const dest = clipped.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      dest[i] = source[startSample + i];
    }
  }

  return clipped;
}

// ─── Waveform Data ──────────────────────────────────────────────────

/**
 * Get waveform data from an AudioBuffer for visualization.
 * Downsamples to the given number of points.
 * @param {AudioBuffer} buffer
 * @param {number} [points=200]
 * @returns {Float32Array}
 */
export function getWaveformData(buffer, points = 200) {
  const rawData = buffer.getChannelData(0);
  const blockSize = Math.floor(rawData.length / points);
  const waveform = new Float32Array(points);

  for (let i = 0; i < points; i++) {
    let sum = 0;
    const start = i * blockSize;
    for (let j = 0; j < blockSize; j++) {
      sum += Math.abs(rawData[start + j]);
    }
    waveform[i] = sum / blockSize;
  }

  return waveform;
}
