/**
 * Giao diện: màn hình chờ, thanh điều khiển chạm/desktop, duyệt ảnh FOCUS, hướng dẫn, phím tắt.
 */
import { STATE, setMode, onModeChange } from './config.js';
import { isDemoMode } from './demo.js';
import { photoCount, getPhotoIndex, onPhotoCountChange } from './photos.js';

const SEEN_KEY = 'grand-luxury-tree:onboarded';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let toastEl = null;
let toastTimer = 0;

let modeButtons = [];
let cameraBtn = null;
let photoNavEl = null;
let photoCounterEl = null;

let uiActions = {};

export function initUI(actions = {}) {
    uiActions = actions;

    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    toastEl = document.getElementById('toast');
    cameraBtn = document.getElementById('camera-btn');
    photoNavEl = document.getElementById('photo-nav');
    photoCounterEl = document.getElementById('photo-counter');
    modeButtons = Array.from(document.querySelectorAll('.dock-btn[data-mode]'));

    document.getElementById('mode-tree-btn')?.addEventListener('click', () => setMode('TREE'));
    document.getElementById('mode-scatter-btn')?.addEventListener('click', () => setMode('SCATTER'));
    document.getElementById('mode-focus-btn')?.addEventListener('click', () => {
        if (STATE.mode === 'FOCUS') {
            uiActions.onNextPhoto?.();
        } else {
            uiActions.onOpenPhoto?.();
        }
    });

    document.getElementById('photo-prev')?.addEventListener('click', () => uiActions.onPrevPhoto?.());
    document.getElementById('photo-next')?.addEventListener('click', () => uiActions.onNextPhoto?.());
    document.getElementById('photo-close')?.addEventListener('click', () => closeFocus());

    cameraBtn?.addEventListener('click', () => uiActions.onToggleCamera?.());
    document.getElementById('webcam-close')?.addEventListener('click', () => uiActions.onStopCamera?.());

    document.getElementById('help-btn')?.addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close')?.addEventListener('click', () => toggleOnboarding(false));
    onboardingEl?.addEventListener('click', (e) => {
        if (e.target === onboardingEl) toggleOnboarding(false);
    });

    document.getElementById('hide-ui-btn')?.addEventListener('click', () => toggleHideUI(true));
    document.getElementById('ui-restore-btn')?.addEventListener('click', () => toggleHideUI(false));

    window.addEventListener('keydown', onKeyDown);

    onModeChange(syncModeUI);
    onPhotoCountChange(() => syncPhotoCounter());
    syncModeUI(STATE.mode, STATE.focusTarget);

    if (!isDemoMode() && !hasSeenOnboarding()) toggleOnboarding(true);
}

export function closeFocus() {
    setMode(STATE.lastBaseMode || 'TREE');
}

function toggleHideUI(force) {
    if (typeof force === 'boolean') {
        document.body.classList.toggle('ui-hidden-all', force);
    } else {
        document.body.classList.toggle('ui-hidden-all');
    }
}

function syncModeUI(mode) {
    for (const btn of modeButtons) {
        const isActive = btn.dataset.mode === mode;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    }

    if (photoNavEl) {
        photoNavEl.hidden = mode !== 'FOCUS';
    }
    syncPhotoCounter();
}

function syncPhotoCounter() {
    if (!photoCounterEl) return;
    const total = photoCount();
    const idx = STATE.focusTarget ? getPhotoIndex(STATE.focusTarget) : -1;
    if (total > 0 && idx >= 0) {
        photoCounterEl.textContent = `${idx + 1} / ${total}`;
    } else if (total > 0) {
        photoCounterEl.textContent = `1 / ${total}`;
    } else {
        photoCounterEl.textContent = '0 / 0';
    }
}

export function updateCameraButton({ active = false, loading = false } = {}) {
    if (!cameraBtn) return;
    cameraBtn.classList.toggle('is-active', active);
    cameraBtn.classList.toggle('is-loading', loading);
    cameraBtn.setAttribute('aria-pressed', String(active));
}

export function showToast(text, durationMs = 2600) {
    if (!toastEl || !text || isDemoMode()) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
        if (toastEl) toastEl.hidden = true;
    }, durationMs);
}

/* ---------- Hướng dẫn lần đầu ---------- */

function hasSeenOnboarding() {
    try {
        return localStorage.getItem(SEEN_KEY) === '1';
    } catch {
        return false;
    }
}

function toggleOnboarding(show) {
    if (!onboardingEl) return;
    onboardingEl.hidden = !show;

    if (show) return;
    try {
        localStorage.setItem(SEEN_KEY, '1');
    } catch {
        // Bỏ qua nếu trình duyệt chặn localStorage
    }
}

/* ---------- Phím tắt ---------- */

function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        if (onboardingEl && !onboardingEl.hidden) {
            toggleOnboarding(false);
        } else if (STATE.mode === 'FOCUS') {
            closeFocus();
        }
        return;
    }

    if (STATE.mode === 'FOCUS') {
        if (e.key === 'ArrowRight') {
            uiActions.onNextPhoto?.();
            return;
        }
        if (e.key === 'ArrowLeft') {
            uiActions.onPrevPhoto?.();
            return;
        }
    }

    switch (e.key.toLowerCase()) {
        case 'h':
            toggleHideUI();
            break;
        case 'd':
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            setMode('TREE');
            break;
        case 's':
            setMode('SCATTER');
            break;
    }
}

/* ---------- Trạng thái ---------- */

export function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.pointerEvents = 'none';
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 650);
}
