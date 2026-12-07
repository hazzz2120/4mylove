/**
 * Điểm vào ứng dụng: dựng cảnh 3D, điều khiển bằng cử chỉ tay (và dự phòng chạm/chuột),
 * vòng lặp render tiết kiệm pin với theo dõi FPS thích ứng.
 */
import * as THREE from 'three';
import { CONFIG, STATE, applyQuality, setMode } from './config.js';
import {
    initScene,
    camera,
    renderer,
    composer,
    controls,
    mainGroup,
    clock,
    updateBloom,
    lowerRenderResolution,
} from './scene.js';
import { createTree, createDust, updateStar } from './tree.js';
import { createSnow, updateSnow } from './snow.js';
import { createEffects, updateEffects } from './effects.js';
import {
    initPhotos,
    loadInitialPhotos,
    getPhotoGroup,
    findPhotoRoot,
    pickRandomPhoto,
} from './photos.js';
import {
    initLetter,
    updateLetter,
    getLetterGroup,
    isLetterObject,
} from './letter.js';
import { updateParticles } from './particle.js';
import {
    startGestures,
    isGesturesActive,
    isGesturesLoading,
    onGestureStateChange,
} from './gestures.js';
import {
    initUI,
    closeFocus,
    hideLoader,
    showToast,
    openLetterModal,
    closeLetterModal,
    isLetterModalOpen,
} from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { damp } from './utils.js';

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

let animRafId = 0;
let initialPhotosLoaded = false;
let cameraErrorToastShown = false;

// Theo dõi hiệu năng thích ứng để giữ khung hình mượt trên máy yếu
const perfMonitor = {
    warmup: 0,
    frames: 0,
    elapsed: 0,
    stepsDone: 0,
};

function boot() {
    const tier = applyQuality();
    console.info(
        `[tree] Cấu hình: ${tier} (trang trí ${CONFIG.particles.count} / lá thông ${CONFIG.particles.foliageCount} / đèn ${CONFIG.particles.fairyCount} / tuyết ${CONFIG.particles.snowCount})` +
        ' · Có thể thêm ?quality=high|medium|low'
    );

    initDemo(pickRandomPhoto);

    initScene();
    createTree();
    createDust();
    createEffects();
    createSnow();
    initPhotos();
    initLetter();

    initUI({
        onOnboardingClose: ensureGesturesStarted,
        onLetterOpen: () => {
            STATE.userControllingCamera = false;
        },
        onLetterClose: () => {
            STATE.userControllingCamera = false;
        },
    });

    setupCanvasTap();
    setupVisibilityPause();

    onGestureStateChange(({ status, message }) => {
        if (status === 'active') {
            cameraErrorToastShown = false;
            return;
        }
        if (status === 'error') {
            if (!cameraErrorToastShown && message) {
                cameraErrorToastShown = true;
                showToast(message, 3600);
            }
            return;
        }
        if (status === 'idle' && message) {
            showToast(message, 3000);
        }
    });

    startLoop();
    hideLoader();

    loadInitialPhotos().finally(() => {
        initialPhotosLoaded = true;
    });
}

/**
 * Kích hoạt camera cử chỉ ngay trong sự kiện bấm "Bắt Đầu" / đóng hướng dẫn
 * để trình duyệt di động (iOS Safari, Android Chrome) nhận đúng user gesture.
 */
function ensureGesturesStarted() {
    if (isDemoMode() || isGesturesActive() || isGesturesLoading()) return;
    startGestures();
}

/** Dự phòng khi không có camera: chạm / click trực tiếp vào ảnh trên cây để phóng to, chạm vùng trống để đóng. */
function setupCanvasTap() {
    const dom = renderer.domElement;
    const activePointers = new Set();
    let downInfo = null;
    let multiTouch = false;

    dom.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        activePointers.add(e.pointerId);
        if (activePointers.size > 1) {
            multiTouch = true;
            downInfo = null;
            return;
        }
        if (!e.isPrimary) return;
        multiTouch = false;
        downInfo = {
            id: e.pointerId,
            pointerType: e.pointerType,
            x: e.clientX,
            y: e.clientY,
            time: performance.now(),
        };
    });

    const clearPointer = (e) => {
        activePointers.delete(e.pointerId);
        if (activePointers.size === 0) {
            multiTouch = false;
        }
    };

    const resetPointers = () => {
        activePointers.clear();
        downInfo = null;
        multiTouch = false;
        STATE.userControllingCamera = false;
    };

    window.addEventListener('blur', resetPointers);
    window.addEventListener('pointercancel', (e) => {
        if (downInfo && downInfo.id === e.pointerId) downInfo = null;
        clearPointer(e);
    });

    window.addEventListener('pointerup', (e) => {
        const info = downInfo;
        const wasMulti = multiTouch;
        if (info && info.id === e.pointerId) downInfo = null;
        clearPointer(e);

        if (isDemoMode() || wasMulti || !info || info.id !== e.pointerId) return;

        const dx = e.clientX - info.x;
        const dy = e.clientY - info.y;
        const dist = Math.hypot(dx, dy);
        const elapsed = performance.now() - info.time;
        const tapSlop = info.pointerType === 'touch' ? 16 : 10;

        if (dist > tapSlop || elapsed > 380) return;
        if (e.target !== dom) return;

        handleCanvasTap(e.clientX, e.clientY);
    });
}

function handleCanvasTap(clientX, clientY) {
    if (isLetterModalOpen()) return;

    const photoGroup = getPhotoGroup();
    const letterGroup = getLetterGroup();
    const targets = [...(letterGroup ? [letterGroup] : []), ...photoGroup.children];
    if (!targets.length) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    camera.updateMatrixWorld();
    mainGroup.updateMatrixWorld(true);
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(targets, true);

    if (hits.length > 0) {
        if (isLetterObject(hits[0].object)) {
            openLetterModal();
            return;
        }
        const photoRoot = findPhotoRoot(hits[0].object);
        if (photoRoot) {
            if (STATE.mode !== 'FOCUS' || STATE.focusTarget !== photoRoot) {
                setMode('FOCUS', photoRoot);
            }
            return;
        }
    }

    if (STATE.mode === 'FOCUS') {
        closeFocus();
    }
}

function setupVisibilityPause() {
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            STATE.userControllingCamera = false;
            cancelAnimationFrame(animRafId);
            animRafId = 0;
        } else {
            clock.getDelta();
            startLoop();
        }
    });
}

function startLoop() {
    if (animRafId) return;
    animRafId = requestAnimationFrame(animate);
}

function trackPerformance(rawDt) {
    if (perfMonitor.stepsDone >= 2 || document.hidden) return;
    perfMonitor.warmup += rawDt;
    // Chờ tải xong ảnh ban đầu (hoặc tối đa 6s) để tránh tụt FPS tạm thời lúc giải mã ảnh làm giảm độ nét sớm
    if (perfMonitor.warmup < 3.0 || (!initialPhotosLoaded && perfMonitor.warmup < 6.0)) return;

    perfMonitor.frames += 1;
    perfMonitor.elapsed += rawDt;

    if (perfMonitor.elapsed >= 2.5) {
        const avgFps = perfMonitor.frames / perfMonitor.elapsed;
        perfMonitor.frames = 0;
        perfMonitor.elapsed = 0;
        if (avgFps < 32) {
            if (lowerRenderResolution(0.75)) {
                perfMonitor.stepsDone += 1;
                console.info(`[tree] Tự động giảm tỷ lệ điểm ảnh để giữ mượt (FPS ~${avgFps.toFixed(0)})`);
            } else {
                perfMonitor.stepsDone = 2;
            }
        }
    }
}

function animate() {
    if (document.hidden) {
        animRafId = 0;
        return;
    }
    animRafId = requestAnimationFrame(animate);

    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.1);
    trackPerformance(Math.min(rawDt, 0.25));

    updateDemo(dt, pickRandomPhoto);
    updateRotation(dt);
    controls.update();

    if (STATE.mode === 'FOCUS' && STATE.focusTarget) {
        camera.updateMatrixWorld();
        mainGroup.updateMatrix();
        mainGroup.updateMatrixWorld(false);
        getPhotoGroup().updateMatrixWorld(false);
    }

    updateParticles(dt, STATE.mode, STATE.focusTarget);
    updateLetter(dt, STATE.mode);
    updateEffects(dt, STATE.mode);
    updateSnow();
    updateStar(dt, STATE.mode);
    updateBloom(dt, STATE.mode);

    composer.render();
}

/** Xoay cây theo cử chỉ tay (mọi hướng) hoặc tự xoay nhẹ nhàng. */
function updateRotation(dt) {
    if (STATE.hand.detected && STATE.mode !== 'FOCUS') {
        const k = damp(8.0, dt);
        STATE.rotation.y = THREE.MathUtils.lerp(STATE.rotation.y, STATE.targetRotation.y, k);
        STATE.rotation.x = THREE.MathUtils.lerp(STATE.rotation.x, STATE.targetRotation.x, k);
    } else if (!STATE.userControllingCamera) {
        const spin = STATE.mode === 'TREE' ? 0.22 : 0.08;
        STATE.targetRotation.y += spin * dt;
        if (STATE.mode === 'TREE') {
            STATE.targetRotation.x = THREE.MathUtils.lerp(STATE.targetRotation.x, 0, damp(1.5, dt));
        }
        const k = damp(5.0, dt);
        STATE.rotation.y = THREE.MathUtils.lerp(STATE.rotation.y, STATE.targetRotation.y, k);
        STATE.rotation.x = THREE.MathUtils.lerp(STATE.rotation.x, STATE.targetRotation.x, k);
    }

    mainGroup.rotation.y = STATE.rotation.y;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();
