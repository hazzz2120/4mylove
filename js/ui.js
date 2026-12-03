/**
 * 界面：加载遮罩、上传按钮、首次引导、保存图片、快捷键、状态条。
 */
import { STATE } from './config.js';
import { handleImageUpload } from './photos.js';
import { saveImage } from './capture.js';
import { isDemoMode } from './demo.js';

const SEEN_KEY = 'grand-luxury-tree:onboarded';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let modeBtnEl = null;
let statPhotosEl = null;
let statFoliageEl = null;

export function initUI() {
    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    modeBtnEl = document.getElementById('mode-btn');
    statPhotosEl = document.getElementById('stat-photos');
    statFoliageEl = document.getElementById('stat-foliage');

    document.getElementById('file-input').addEventListener('change', handleImageUpload);
    document.getElementById('folder-input').addEventListener('change', handleImageUpload);
    document.getElementById('save-btn').addEventListener('click', onSave);
    document.getElementById('help-btn').addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close').addEventListener('click', () => toggleOnboarding(false));
    if (modeBtnEl) {
        modeBtnEl.addEventListener('click', () => {
            STATE.mode = STATE.mode === 'TREE' ? 'SCATTER' : 'TREE';
            STATE.focusTarget = null;
            syncModeButton();
        });
    }

    syncModeButton();
    window.addEventListener('keydown', onKeyDown);

    if (!isDemoMode() && !hasSeenOnboarding()) toggleOnboarding(true);
}

export function syncModeButton() {
    if (!modeBtnEl) return;
    modeBtnEl.textContent = STATE.mode === 'TREE' ? 'Bung Tinh Vân' : 'Tụ Thành Cây';
}

export function updateStatsUI(photoTotal, foliageTotal) {
    if (statPhotosEl && typeof photoTotal === 'number') {
        statPhotosEl.textContent = photoTotal.toLocaleString('vi-VN');
    }
    if (statFoliageEl && typeof foliageTotal === 'number') {
        statFoliageEl.textContent = `${Math.round(foliageTotal / 1000)}K`;
    }
}

/* ---------- 首次引导 ---------- */

function hasSeenOnboarding() {
    // 隐私模式下 localStorage 会直接抛异常，读不到就当没看过，无伤大雅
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
        // 存不下就算了，下次再弹一遍也不是什么大问题
    }
}

/* ---------- 保存图片 ---------- */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Đang lưu…';

    try {
        const ok = await saveImage();
        btn.textContent = ok ? 'Đã lưu' : 'Thất bại';
    } catch (err) {
        console.error('[tree] Lưu ảnh thất bại', err);
        btn.textContent = 'Thất bại';
    }

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

/* ---------- 快捷键 ---------- */

function onKeyDown(e) {
    // 在输入框里打字时不触发快捷键
    if (e.target instanceof HTMLInputElement) return;
    // 放过一切组合键：Cmd/Ctrl+S 是「保存网页」，不该把树炸开；
    // Cmd+H 是 macOS 的隐藏窗口，Ctrl+D 是加书签，都不该被我们截胡。
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // 演示模式接管了形态切换，按键掺和进来只会打架
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        toggleOnboarding(false);
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'h':
            // 隐藏全部 UI，方便截图 / 录屏当壁纸
            document.body.classList.toggle('ui-hidden-all');
            break;
        case 'd':
            // 手势调试数值默认藏起来，需要调阈值时按 D 打开
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            STATE.mode = 'TREE';
            STATE.focusTarget = null;
            syncModeButton();
            break;
        case 's':
            STATE.mode = 'SCATTER';
            STATE.focusTarget = null;
            syncModeButton();
            break;
    }
}

/* ---------- 状态显示 ---------- */

/** 面向用户的一行提示。 */
export function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

/** 手势原始数值，只有按过 D 才可见。 */
export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 800);
}
