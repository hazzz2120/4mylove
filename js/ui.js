/**
 * Giao diện tối giản: hộp thoại hướng dẫn cử chỉ, thông báo ngắn (toast), trạng thái camera và màn hình chờ.
 */
import { STATE, setMode } from './config.js';
import { isDemoMode } from './demo.js';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let toastEl = null;
let toastTimer = 0;
let uiActions = {};

export function initUI(actions = {}) {
    uiActions = actions;

    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    toastEl = document.getElementById('toast');

    document.getElementById('help-btn')?.addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close')?.addEventListener('click', () => dismissOnboarding());
    onboardingEl?.addEventListener('click', (e) => {
        if (e.target === onboardingEl) dismissOnboarding();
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

/* ---------- Phím tắt ---------- */

function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isDemoMode()) return;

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
