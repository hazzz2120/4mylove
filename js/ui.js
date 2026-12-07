/**
 * Giao diện tối giản: hộp thoại hướng dẫn cử chỉ, thông báo ngắn (toast), trạng thái camera và màn hình chờ.
 */
import { STATE, setMode } from './config.js';
import { isDemoMode } from './demo.js';

const LETTER_PASSWORD = '060926';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let toastEl = null;
let toastTimer = 0;
let letterModalEl = null;
let letterLockViewEl = null;
let letterContentViewEl = null;
let letterHeartGateEl = null;
let letterFormEl = null;
let letterPasswordEl = null;
let letterTogglePassEl = null;
let letterErrorEl = null;
let handCursorEl = null;
let uiActions = {};

export function initUI(actions = {}) {
    uiActions = actions;

    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    toastEl = document.getElementById('toast');
    handCursorEl = document.getElementById('hand-cursor');
    letterModalEl = document.getElementById('letter-modal');
    letterLockViewEl = document.getElementById('letter-lock-view');
    letterContentViewEl = document.getElementById('letter-content-view');
    letterHeartGateEl = letterModalEl?.querySelector('.heart-gate') || null;
    letterFormEl = document.getElementById('letter-form');
    letterPasswordEl = document.getElementById('letter-password');
    letterTogglePassEl = document.getElementById('letter-toggle-pass');
    letterErrorEl = document.getElementById('letter-error');

    document.getElementById('help-btn')?.addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close')?.addEventListener('click', () => dismissOnboarding());
    onboardingEl?.addEventListener('click', (e) => {
        if (e.target === onboardingEl) dismissOnboarding();
    });

    letterFormEl?.addEventListener('submit', onLetterSubmit);
    letterTogglePassEl?.addEventListener('click', togglePasswordVisibility);
    letterPasswordEl?.addEventListener('input', () => {
        if (letterErrorEl) letterErrorEl.textContent = '';
    });
    document.getElementById('letter-close-lock')?.addEventListener('click', () => closeLetterModal());
    document.getElementById('letter-close-content')?.addEventListener('click', () => closeLetterModal());
    document.getElementById('letter-close-content-x')?.addEventListener('click', () => closeLetterModal());
    letterModalEl?.addEventListener('click', (e) => {
        if (e.target === letterModalEl || e.target === letterLockViewEl || e.target === letterContentViewEl) {
            closeLetterModal();
        }
    });

    window.addEventListener('keydown', onKeyDown);

    // Luôn hiển thị bảng hướng dẫn chi tiết mỗi khi vào trang (trừ chế độ ?demo=1)
    if (!isDemoMode()) toggleOnboarding(true);
}

export function closeFocus() {
    setMode(STATE.lastBaseMode || 'TREE');
}

export function showToast(text, durationMs = 3000) {
    if (!toastEl || !text || isDemoMode()) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
        if (toastEl) toastEl.hidden = true;
    }, durationMs);
}

/* ---------- Hộp thoại hướng dẫn ---------- */

function toggleOnboarding(show) {
    if (!onboardingEl) return;
    onboardingEl.hidden = !show;
}

function dismissOnboarding() {
    if (!onboardingEl || onboardingEl.hidden) return;
    onboardingEl.hidden = true;
    uiActions.onOnboardingClose?.();
}

/* ---------- Bức thư bí mật ---------- */

export function isLetterModalOpen() {
    return Boolean(letterModalEl && !letterModalEl.hidden);
}

export function openLetterModal() {
    if (!letterModalEl || isLetterModalOpen()) return;
    resetLetterLockState();
    letterModalEl.hidden = false;
    uiActions.onLetterOpen?.();
    requestAnimationFrame(() => letterPasswordEl?.focus());
}

export function closeLetterModal() {
    if (!letterModalEl || letterModalEl.hidden) return;
    resetLetterLockState();
    letterModalEl.hidden = true;
    uiActions.onLetterClose?.();
}

function resetLetterLockState() {
    if (letterPasswordEl) {
        letterPasswordEl.value = '';
        letterPasswordEl.type = 'password';
    }
    syncPasswordToggleIcons(false);
    if (letterErrorEl) letterErrorEl.textContent = '';
    if (letterHeartGateEl) letterHeartGateEl.classList.remove('shake');
    if (letterLockViewEl) letterLockViewEl.hidden = false;
    if (letterContentViewEl) letterContentViewEl.hidden = true;
}

function togglePasswordVisibility() {
    if (!letterPasswordEl) return;
    const show = letterPasswordEl.type === 'password';
    letterPasswordEl.type = show ? 'text' : 'password';
    syncPasswordToggleIcons(show);
    letterPasswordEl.focus();
}

function syncPasswordToggleIcons(isVisible) {
    if (!letterTogglePassEl) return;
    letterTogglePassEl.setAttribute('aria-pressed', String(isVisible));
    letterTogglePassEl.setAttribute('aria-label', isVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    const eyeOpen = letterTogglePassEl.querySelector('.eye-open');
    const eyeClosed = letterTogglePassEl.querySelector('.eye-closed');
    if (eyeOpen) eyeOpen.hidden = isVisible;
    if (eyeClosed) eyeClosed.hidden = !isVisible;
}

function onLetterSubmit(e) {
    e.preventDefault();
    if (!letterPasswordEl) return;
    const normalized = letterPasswordEl.value.trim().replace(/\D/g, '');
    if (normalized === LETTER_PASSWORD) {
        if (letterErrorEl) letterErrorEl.textContent = '';
        if (letterLockViewEl) letterLockViewEl.hidden = true;
        if (letterContentViewEl) letterContentViewEl.hidden = false;
        return;
    }

    if (letterErrorEl) letterErrorEl.textContent = 'Mật khẩu chưa đúng, thử lại nhé!';
    if (letterHeartGateEl) {
        letterHeartGateEl.classList.remove('shake');
        void letterHeartGateEl.offsetWidth;
        letterHeartGateEl.classList.add('shake');
    }
    letterPasswordEl.focus();
    letterPasswordEl.select();
}

/* ---------- Phím tắt ---------- */

function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDemoMode()) return;

    if (e.key === 'Escape' && isLetterModalOpen()) {
        closeLetterModal();
        return;
    }

    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.key === 'Escape') {
        if (onboardingEl && !onboardingEl.hidden) {
            dismissOnboarding();
        } else if (STATE.mode === 'FOCUS') {
            closeFocus();
        }
        return;
    }

    if (e.key.toLowerCase() === 'd') {
        document.body.classList.toggle('debug-visible');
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

/* ---------- Con trỏ tay ảo ---------- */

export function updateHandCursor({ visible, x, y, targetType = 'NONE', pinching = false }) {
    if (!handCursorEl) return;
    handCursorEl.hidden = !visible;
    if (!visible) return;
    handCursorEl.style.setProperty('--hx', `${(x * 100).toFixed(2)}vw`);
    handCursorEl.style.setProperty('--hy', `${(y * 100).toFixed(2)}vh`);
    handCursorEl.classList.toggle('hover-letter', targetType === 'LETTER');
    handCursorEl.classList.toggle('hover-photo', targetType === 'PHOTO');
    handCursorEl.classList.toggle('is-pinching', Boolean(pinching));
}

export function hideHandCursor() {
    if (!handCursorEl) return;
    handCursorEl.hidden = true;
    handCursorEl.classList.remove('hover-letter', 'hover-photo', 'is-pinching');
}
