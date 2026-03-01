/**
 * Audio Clipper — interactive waveform trimmer with draggable handles.
 */

import { getWaveformData, playBuffer, clipBuffer } from './audioEngine.js';

let clipStart = 0;   // 0–1 normalised
let clipEnd = 1;     // 0–1 normalised
let dragging = null; // 'start' | 'end' | 'region' | null
let dragStartX = 0;
let dragStartClipStart = 0;
let dragStartClipEnd = 0;
let currentBuffer = null;
let onClipChange = null;

/**
 * Initialize the clipper with a recorded buffer.
 * @param {HTMLElement} container - the #clipper-container element
 * @param {AudioBuffer} buffer
 * @param {function} onChange - callback({ startTime, endTime, clippedDuration })
 */
export function initClipper(container, buffer, onChange) {
    currentBuffer = buffer;
    onClipChange = onChange;
    clipStart = 0;
    clipEnd = 1;

    container.innerHTML = '';

    // Create DOM structure
    const wrapper = document.createElement('div');
    wrapper.className = 'clipper-wrapper';

    // Waveform canvas
    const canvas = document.createElement('canvas');
    canvas.className = 'clipper-canvas';
    canvas.id = 'clipper-canvas';

    // Overlay for selection region
    const overlay = document.createElement('div');
    overlay.className = 'clipper-overlay';

    const regionBefore = document.createElement('div');
    regionBefore.className = 'clipper-region-dim clipper-region-before';

    const regionAfter = document.createElement('div');
    regionAfter.className = 'clipper-region-dim clipper-region-after';

    const regionSelected = document.createElement('div');
    regionSelected.className = 'clipper-region-selected';
    regionSelected.title = 'Drag to move selection';

    // Handles
    const handleStart = document.createElement('div');
    handleStart.className = 'clipper-handle clipper-handle-start';
    handleStart.innerHTML = '<div class="clipper-handle-grip"></div>';
    handleStart.title = 'Drag to set start';

    const handleEnd = document.createElement('div');
    handleEnd.className = 'clipper-handle clipper-handle-end';
    handleEnd.innerHTML = '<div class="clipper-handle-grip"></div>';
    handleEnd.title = 'Drag to set end';

    // Time labels
    const labelStart = document.createElement('span');
    labelStart.className = 'clipper-time-label clipper-time-start';
    labelStart.id = 'clipper-time-start';

    const labelEnd = document.createElement('span');
    labelEnd.className = 'clipper-time-label clipper-time-end';
    labelEnd.id = 'clipper-time-end';

    const labelDuration = document.createElement('span');
    labelDuration.className = 'clipper-duration-label';
    labelDuration.id = 'clipper-duration-label';

    overlay.appendChild(regionBefore);
    overlay.appendChild(handleStart);
    overlay.appendChild(regionSelected);
    overlay.appendChild(handleEnd);
    overlay.appendChild(regionAfter);
    overlay.appendChild(labelStart);
    overlay.appendChild(labelEnd);

    wrapper.appendChild(canvas);
    wrapper.appendChild(overlay);

    container.appendChild(wrapper);
    container.appendChild(labelDuration);

    // Draw waveform
    drawClipperWaveform(canvas, buffer);

    // Update positions
    updateClipperUI(wrapper);

    // Set up interaction
    setupDragHandlers(wrapper, canvas);

    // Handle resize
    const resizeObserver = new ResizeObserver(() => {
        drawClipperWaveform(canvas, buffer);
        updateClipperUI(wrapper);
    });
    resizeObserver.observe(wrapper);
}

/**
 * Draw the full waveform on the clipper canvas.
 */
function drawClipperWaveform(canvas, buffer) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const points = Math.floor(width * 2);
    const waveform = getWaveformData(buffer, points);

    ctx.clearRect(0, 0, width, height);

    const maxVal = Math.max(...waveform) || 1;

    // Draw bars
    const barWidth = width / points;
    for (let i = 0; i < points; i++) {
        const normalised = waveform[i] / maxVal;
        const barHeight = normalised * (height * 0.85);
        const x = i * barWidth;
        const y = (height - barHeight) / 2;

        // Color based on position relative to clip region
        const pos = i / points;
        if (pos >= clipStart && pos <= clipEnd) {
            const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
            gradient.addColorStop(0, '#a855f7');
            gradient.addColorStop(1, '#6366f1');
            ctx.fillStyle = gradient;
        } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        }

        ctx.fillRect(x, y, Math.max(barWidth - 0.5, 0.5), barHeight);
    }
}

/**
 * Update the visual positions of handles and dimming regions.
 */
function updateClipperUI(wrapper) {
    if (!currentBuffer) return;

    const regionBefore = wrapper.querySelector('.clipper-region-before');
    const regionAfter = wrapper.querySelector('.clipper-region-after');
    const regionSelected = wrapper.querySelector('.clipper-region-selected');
    const handleStartEl = wrapper.querySelector('.clipper-handle-start');
    const handleEndEl = wrapper.querySelector('.clipper-handle-end');
    const labelStartEl = document.getElementById('clipper-time-start');
    const labelEndEl = document.getElementById('clipper-time-end');
    const labelDuration = document.getElementById('clipper-duration-label');

    const startPct = clipStart * 100;
    const endPct = clipEnd * 100;

    regionBefore.style.width = `${startPct}%`;
    regionAfter.style.left = `${endPct}%`;
    regionAfter.style.width = `${100 - endPct}%`;
    regionSelected.style.left = `${startPct}%`;
    regionSelected.style.width = `${endPct - startPct}%`;
    handleStartEl.style.left = `${startPct}%`;
    handleEndEl.style.left = `${endPct}%`;

    // Time labels
    const duration = currentBuffer.duration;
    const startTime = clipStart * duration;
    const endTime = clipEnd * duration;
    const clipDuration = endTime - startTime;

    labelStartEl.textContent = formatTime(startTime);
    labelStartEl.style.left = `${startPct}%`;

    labelEndEl.textContent = formatTime(endTime);
    labelEndEl.style.left = `${endPct}%`;

    labelDuration.textContent = `Selected: ${clipDuration.toFixed(2)}s of ${duration.toFixed(1)}s`;

    // Redraw waveform with updated colors
    const canvas = wrapper.querySelector('.clipper-canvas');
    if (canvas && currentBuffer) {
        drawClipperWaveform(canvas, currentBuffer);
    }

    // Notify
    if (onClipChange) {
        onClipChange({ startTime, endTime, clippedDuration: clipDuration });
    }
}

/**
 * Set up mouse/touch drag handlers for the clipper.
 */
function setupDragHandlers(wrapper, canvas) {
    const handleStart = wrapper.querySelector('.clipper-handle-start');
    const handleEnd = wrapper.querySelector('.clipper-handle-end');
    const regionSelected = wrapper.querySelector('.clipper-region-selected');

    function getPosition(e) {
        const rect = wrapper.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    }

    function onPointerDown(e, type) {
        e.preventDefault();
        dragging = type;
        dragStartX = getPosition(e);
        dragStartClipStart = clipStart;
        dragStartClipEnd = clipEnd;
        document.body.style.cursor = type === 'region' ? 'grabbing' : 'ew-resize';
        document.body.style.userSelect = 'none';
    }

    function onPointerMove(e) {
        if (!dragging) return;
        e.preventDefault();

        const pos = getPosition(e);
        const minWidth = 0.02; // minimum 2% selection

        if (dragging === 'start') {
            clipStart = Math.max(0, Math.min(pos, clipEnd - minWidth));
        } else if (dragging === 'end') {
            clipEnd = Math.min(1, Math.max(pos, clipStart + minWidth));
        } else if (dragging === 'region') {
            const delta = pos - dragStartX;
            const width = dragStartClipEnd - dragStartClipStart;
            let newStart = dragStartClipStart + delta;
            let newEnd = dragStartClipEnd + delta;

            if (newStart < 0) {
                newStart = 0;
                newEnd = width;
            }
            if (newEnd > 1) {
                newEnd = 1;
                newStart = 1 - width;
            }

            clipStart = newStart;
            clipEnd = newEnd;
        }

        updateClipperUI(wrapper);
    }

    function onPointerUp() {
        dragging = null;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
    }

    // Mouse events
    handleStart.addEventListener('mousedown', (e) => onPointerDown(e, 'start'));
    handleEnd.addEventListener('mousedown', (e) => onPointerDown(e, 'end'));
    regionSelected.addEventListener('mousedown', (e) => onPointerDown(e, 'region'));
    document.addEventListener('mousemove', onPointerMove);
    document.addEventListener('mouseup', onPointerUp);

    // Touch events
    handleStart.addEventListener('touchstart', (e) => onPointerDown(e, 'start'), { passive: false });
    handleEnd.addEventListener('touchstart', (e) => onPointerDown(e, 'end'), { passive: false });
    regionSelected.addEventListener('touchstart', (e) => onPointerDown(e, 'region'), { passive: false });
    document.addEventListener('touchmove', onPointerMove, { passive: false });
    document.addEventListener('touchend', onPointerUp);
}

/**
 * Get the clipped buffer based on current handle positions.
 * @returns {AudioBuffer}
 */
export function getClippedBuffer() {
    if (!currentBuffer) return null;
    const startTime = clipStart * currentBuffer.duration;
    const endTime = clipEnd * currentBuffer.duration;
    return clipBuffer(currentBuffer, startTime, endTime);
}

/**
 * Play just the clipped portion.
 * @returns {{ stop: () => void }}
 */
export function playClippedPreview() {
    const clipped = getClippedBuffer();
    if (!clipped) return { stop: () => { } };
    return playBuffer(clipped, 1, 1);
}

/**
 * Format seconds to mm:ss.ms
 */
function formatTime(seconds) {
    const s = Math.floor(seconds);
    const ms = Math.floor((seconds % 1) * 10);
    return `${s}.${ms}s`;
}

/**
 * Clean up clipper state.
 */
export function destroyClipper() {
    currentBuffer = null;
    onClipChange = null;
    dragging = null;
}
