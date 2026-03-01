/**
 * Piano Keyboard UI — renders a 2-octave piano with laptop key mappings
 * and handles keyboard/mouse interaction.
 */

import { playBuffer, getNoteDefinitions } from './audioEngine.js';

// ─── Key Mapping ────────────────────────────────────────────────────

/**
 * Maps laptop keys to piano notes.
 * Lower octave (C3–B3): Z row + S/D/G/H/J row for sharps
 * Upper octave (C4–B4): Q row + number row for sharps
 */
const KEY_MAP = {
    // Lower octave (C3–B3)
    z: 'C3',
    s: 'C#3',
    x: 'D3',
    d: 'D#3',
    c: 'E3',
    v: 'F3',
    g: 'F#3',
    b: 'G3',
    h: 'G#3',
    n: 'A3',
    j: 'A#3',
    m: 'B3',
    // Upper octave (C4–B4)
    q: 'C4',
    2: 'C#4',
    w: 'D4',
    3: 'D#4',
    e: 'E4',
    r: 'F4',
    5: 'F#4',
    t: 'G4',
    6: 'G#4',
    y: 'A4',
    7: 'A#4',
    u: 'B4',
};

// Reverse map: note → key label
const NOTE_TO_KEY = {};
for (const [key, note] of Object.entries(KEY_MAP)) {
    NOTE_TO_KEY[note] = key.toUpperCase();
}

// ─── Keyboard Renderer ──────────────────────────────────────────────

const WHITE_NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const BLACK_NOTE_OFFSETS = {
    'C#': 0,
    'D#': 1,
    'F#': 3,
    'G#': 4,
    'A#': 5,
};

/**
 * Render the piano keyboard into the given container.
 * @param {HTMLElement} container
 * @param {Map<string, { rate: number, buffer: AudioBuffer }>} noteMap
 */
export function renderKeyboard(container, noteMap) {
    container.innerHTML = '';

    const keyboard = document.createElement('div');
    keyboard.className = 'piano-keyboard';

    const notes = getNoteDefinitions();

    // Group by octave
    const octaves = [3, 4];
    for (const oct of octaves) {
        const octaveDiv = document.createElement('div');
        octaveDiv.className = 'piano-octave';

        const whiteKeysDiv = document.createElement('div');
        whiteKeysDiv.className = 'white-keys';

        const blackKeysDiv = document.createElement('div');
        blackKeysDiv.className = 'black-keys';

        // White keys
        for (const wn of WHITE_NOTES) {
            const noteName = `${wn}${oct}`;
            const key = createKeyElement(noteName, false, noteMap);
            whiteKeysDiv.appendChild(key);
        }

        // Black keys
        for (const [bn, offset] of Object.entries(BLACK_NOTE_OFFSETS)) {
            const noteName = `${bn}${oct}`;
            const key = createKeyElement(noteName, true, noteMap);
            // Position based on offset
            key.style.setProperty('--black-offset', offset);
            blackKeysDiv.appendChild(key);
        }

        octaveDiv.appendChild(whiteKeysDiv);
        octaveDiv.appendChild(blackKeysDiv);
        keyboard.appendChild(octaveDiv);
    }

    container.appendChild(keyboard);

    // Set up keyboard events
    setupKeyboardEvents(noteMap);
}

/**
 * Create a single key DOM element.
 */
function createKeyElement(noteName, isBlack, noteMap) {
    const key = document.createElement('div');
    key.className = `piano-key ${isBlack ? 'black' : 'white'}`;
    key.dataset.note = noteName;
    key.id = `key-${noteName.replace('#', 's')}`;

    const noteLabel = document.createElement('span');
    noteLabel.className = 'note-label';
    noteLabel.textContent = noteName;

    const keyLabel = document.createElement('span');
    keyLabel.className = 'key-label';
    keyLabel.textContent = NOTE_TO_KEY[noteName] || '';

    key.appendChild(noteLabel);
    key.appendChild(keyLabel);

    // Mouse events
    key.addEventListener('mousedown', (e) => {
        e.preventDefault();
        playNote(noteName, noteMap);
        key.classList.add('active');
    });

    key.addEventListener('mouseup', () => {
        key.classList.remove('active');
    });

    key.addEventListener('mouseleave', () => {
        key.classList.remove('active');
    });

    return key;
}

// ─── Keyboard Events ────────────────────────────────────────────────

let currentNoteMap = null;
let pressedKeys = new Set();

function setupKeyboardEvents(noteMap) {
    currentNoteMap = noteMap;
}

function handleKeyDown(e) {
    if (!currentNoteMap) return;
    if (e.repeat) return;

    const key = e.key.toLowerCase();
    const noteName = KEY_MAP[key];

    if (noteName && !pressedKeys.has(key)) {
        pressedKeys.add(key);
        playNote(noteName, currentNoteMap);

        const keyEl = document.querySelector(`[data-note="${noteName}"]`);
        if (keyEl) keyEl.classList.add('active');
    }
}

function handleKeyUp(e) {
    const key = e.key.toLowerCase();
    const noteName = KEY_MAP[key];

    if (noteName) {
        pressedKeys.delete(key);
        const keyEl = document.querySelector(`[data-note="${noteName}"]`);
        if (keyEl) keyEl.classList.remove('active');
    }
}

// Global listeners
document.addEventListener('keydown', handleKeyDown);
document.addEventListener('keyup', handleKeyUp);

// ─── Play Note ──────────────────────────────────────────────────────

/**
 * Play a single note from the note map.
 */
function playNote(noteName, noteMap) {
    const noteData = noteMap.get(noteName);
    if (!noteData) return;

    playBuffer(noteData.buffer, noteData.rate, 0.8);
}

/**
 * Clean up keyboard (call when switching views).
 */
export function destroyKeyboard() {
    currentNoteMap = null;
    pressedKeys.clear();
}
