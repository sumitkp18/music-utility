# SoundForge — Design Document

> **Record · Transform · Play**
>
> A browser-based music utility that turns any microphone recording into a playable virtual piano instrument.

---

## 1. Overview

SoundForge lets users record a short audio sample through their microphone, optionally trim it, then automatically pitch-shift it across two octaves (C3–B4) to create 24 distinct notes. The result is a fully playable on-screen piano keyboard that responds to both mouse clicks and laptop keyboard input.

### Key Goals

- **Zero install** — runs entirely in the browser via the Web Audio API.
- **Simple 4-step flow** — Record → Clip → Generate → Play.
- **Real-time feedback** — live waveform visualization during recording, interactive trim handles, and responsive piano keys.
- **Laptop-friendly** — full keyboard mapping so users can play without a MIDI controller.

---

## 2. Architecture

```
┌──────────────────────────────────────────────────────┐
│                     index.html                       │
│              (Views, Step Indicator, UI)              │
└───────────────────────┬──────────────────────────────┘
                        │  imports
                        ▼
┌──────────────────────────────────────────────────────┐
│                     main.js                          │
│         State Machine · View Transitions             │
│         Waveform Drawing · Event Handlers            │
└──────┬──────────┬──────────────┬─────────────────────┘
       │          │              │
       ▼          ▼              ▼
┌────────────┐ ┌───────────┐ ┌──────────────┐
│audioEngine │ │ clipper.js │ │ keyboard.js  │
│    .js     │ │            │ │              │
│            │ │ Interactive│ │  2-octave    │
│ Recording  │ │ waveform   │ │  piano UI    │
│ Playback   │ │ trimmer w/ │ │  w/ laptop   │
│ Clipping   │ │ draggable  │ │  key mapping │
│ Pitch-shift│ │ handles    │ │              │
│ Waveform   │ │            │ │              │
└────────────┘ └───────────┘ └──────────────┘
       │
       ▼
  Web Audio API
  (AudioContext, MediaRecorder, AnalyserNode)
```

### Module Responsibilities

| Module | Role |
|---|---|
| **`index.html`** | Declarative layout — 4 view sections, step indicator nav, buttons, canvas elements. |
| **`main.js`** | Application controller — manages the state machine (which view is active), wires up event handlers, draws waveforms to `<canvas>`, runs the recording timer. |
| **`audioEngine.js`** | Core audio processing — microphone capture via `MediaRecorder`, decoding to `AudioBuffer`, playback with variable rate/gain, pitch-shifting via playback-rate manipulation, buffer clipping, and waveform downsampling. |
| **`clipper.js`** | Interactive trim UI — renders a full waveform canvas with two draggable handles and a dimmed region overlay. Supports mouse and touch drag to select a sub-range of the recording. |
| **`keyboard.js`** | Piano renderer — builds a 2-octave piano (C3–B4) from the generated note map. Maps laptop keys (Z-row for lower octave, Q-row for upper) to notes. Handles mouse and keyboard events. |
| **`style.css`** | Design system — CSS custom properties for colors, spacing, radii, shadows, and typography. Dark theme with glassmorphism panels, gradient buttons, glow effects, and smooth transitions. |

---

## 3. User Flow

```mermaid
flowchart TD
    A["1 · Record"] -->|Stop| B["Review Waveform"]
    B -->|Re-record| A
    B -->|Trim Sample →| C["2 · Clip"]
    C -->|Preview / Adjust handles| C
    C -->|← Back| B
    C -->|Use This Clip →| D["3 · Generate"]
    D -->|Generate Octaves| E["Pitch-shift 24 notes"]
    E --> F["4 · Play"]
    F -->|New Sample| A
```

### Step Details

| Step | View | What Happens |
|---|---|---|
| **Record** | `view-record` | User clicks the record button → microphone access is requested → a live waveform animates on the canvas in real-time → user clicks stop → static waveform of the full recording is drawn. |
| **Clip** | `view-clip` | The `clipper.js` module renders the waveform with two draggable handles (start/end). User can preview the clipped portion. Alternatively, the full recording can be used without clipping. |
| **Generate** | `view-generate` | A miniature waveform of the selected sample is shown alongside its duration. Clicking "Generate Octaves" iterates through 24 note definitions (C3–B4) and calculates a playback rate for each using equal temperament: `rate = 2^(semitone / 12)`, where `semitone` is relative to C4. |
| **Play** | `view-keyboard` | A 2-octave piano is rendered. Each key triggers `playBuffer()` at the note's computed rate. Laptop keyboard is mapped: lower octave on the Z-row (Z=C3 … M=B3), upper octave on the Q-row (Q=C4 … U=B4), with sharps on adjacent rows. |

---

## 4. Core Technical Details

### 4.1 Audio Pipeline

```mermaid
flowchart LR
    Mic["🎤 Microphone"] -->|getUserMedia| MS["MediaStream"]
    MS -->|MediaRecorder| Chunks["audio/webm chunks"]
    MS -->|createMediaStreamSource| AN["AnalyserNode<br/>(live waveform)"]
    Chunks -->|Blob → ArrayBuffer| Dec["decodeAudioData"]
    Dec --> AB["AudioBuffer"]
    AB -->|clipBuffer| CAB["Clipped AudioBuffer"]
    CAB -->|playBuffer × 24 rates| Notes["24 Note Playback"]
```

- **Recording**: `navigator.mediaDevices.getUserMedia({ audio: true })` captures audio. `MediaRecorder` collects chunks every 100 ms as `audio/webm`. An `AnalyserNode` (FFT size 2048) feeds the live waveform canvas.
- **Decoding**: On stop, chunks are assembled into a `Blob`, converted to `ArrayBuffer`, and decoded via `AudioContext.decodeAudioData()`.
- **Clipping**: `clipBuffer(buffer, startTime, endTime)` creates a new `AudioBuffer` by copying the sample-accurate sub-range.
- **Pitch-shifting**: Uses the Web Audio API's `AudioBufferSourceNode.playbackRate` property. Each note's rate is `2^(semitone / 12)` where semitone is relative to C4 (middle C = rate 1.0).
- **Playback**: `playBuffer(buffer, rate, gain)` creates a source → gain node chain and starts immediately. Active sources are tracked for global `stopAll()`.

### 4.2 Waveform Visualization

| Type | Location | Method |
|---|---|---|
| **Live** (during recording) | Record view canvas | `requestAnimationFrame` loop reading `AnalyserNode.getByteTimeDomainData()`, drawing a cyan gradient stroke. |
| **Static** (after recording) | Record view canvas | Downsamples `AudioBuffer` channel data to canvas-width points, draws as a bar chart with gradient fill. |
| **Clipper** | Clip view canvas | Similar downsampling but paired with draggable SVG-like handles and dimming overlays positioned via CSS. |
| **Mini** | Generate view canvas | Small preview of the selected sample's waveform. |

### 4.3 Piano Keyboard

- **Layout**: Two `piano-octave` containers, each with a `white-keys` row and absolutely-positioned `black-keys` overlay.
- **Key mapping**: A `KEY_MAP` object maps characters to note names. A reverse `NOTE_TO_KEY` map renders keycap labels on each key.
- **Interaction**: `mousedown` on a key plays the note and adds an `.active` class. `keydown`/`keyup` global listeners map laptop keys → note names, with repeat suppression and visual feedback.

---

## 5. Styling & Design System

The app uses a custom dark-themed design system defined via CSS custom properties in `style.css`.

| Token Category | Examples |
|---|---|
| **Colors** | `--bg-primary: #0a0a1a`, `--accent-purple: #a855f7`, `--accent-cyan: #22d3ee`, `--accent-pink: #ec4899` |
| **Gradients** | `--gradient-primary` (purple → pink), `--gradient-accent` (pink → purple) |
| **Glass Effects** | `--bg-panel: rgba(20, 20, 50, 0.6)` with `backdrop-filter: blur(20px)` |
| **Shadows** | `--shadow-glow-purple`, `--shadow-glow-pink` for neon glow effects |
| **Typography** | `Inter` for UI text, `JetBrains Mono` for timers and labels |
| **Transitions** | Fast (150ms), Normal (250ms), Slow (400ms cubic-bezier) |

### Responsive Design
- Fluid layout adapts to different screen sizes.
- Piano keys scale proportionally.
- Touch events supported in the clipper for mobile use.

---

## 6. Technology Stack

| Layer | Technology |
|---|---|
| **Build** | [Vite](https://vitejs.dev/) 7.x — fast HMR during development, optimized production builds |
| **Language** | Vanilla JavaScript (ES Modules) |
| **Audio** | Web Audio API (`AudioContext`, `MediaRecorder`, `AnalyserNode`, `AudioBufferSourceNode`) |
| **Rendering** | HTML5 Canvas for waveforms, DOM for piano keyboard |
| **Styling** | Vanilla CSS with custom properties (design tokens) |
| **Typography** | Google Fonts — Inter, JetBrains Mono |
| **Hosting** | Vercel (auto-deploys from GitHub on push) |
| **Source Control** | Git + GitHub ([sumitkp18/music-utility](https://github.com/sumitkp18/music-utility)) |

---

## 7. File Structure

```
music-utility/
├── index.html            # Main HTML — views, step nav, buttons
├── package.json          # Vite dev dependency
├── .gitignore
├── public/               # Static assets (currently empty)
└── src/
    ├── main.js           # App controller, state machine, event wiring
    ├── audioEngine.js    # Recording, playback, pitch-shift, clipping
    ├── clipper.js         # Interactive waveform trimmer UI
    ├── keyboard.js        # Piano keyboard renderer + key mapping
    └── style.css          # Full design system + component styles
```

---

## 8. Future Considerations

- **Export / Download** — Allow users to download their instrument as individual WAV/MP3 files per note.
- **Multi-sample support** — Layer multiple samples for richer instrument sounds.
- **Effects chain** — Add reverb, delay, or filter nodes to the audio graph.
- **MIDI input** — Support external MIDI controllers via the Web MIDI API.
- **Looper / Sequencer** — Record sequences of notes and loop them.
- **PWA / Offline** — Add a service worker for offline use.
- **Mobile optimization** — Dedicated touch-friendly layout for phones and tablets.
