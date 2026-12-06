/**
 * Điểm vào ứng dụng: dựng cảnh 3D, tương tác chạm/click mở ảnh, vòng lặp render tiết kiệm pin
 * và khởi chạy nhận diện cử chỉ thông minh theo thiết bị.
 */
import * as THREE from 'three';
import { CONFIG, STATE, applyQuality, isTouchDevice, setMode } from './config.js';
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
    pickAdjacentPhoto,
} from './photos.js';
import { updateParticles } from './particle.js';
import {
    startGestures,
    stopGestures,
    toggleGestures,
    onGestureStateChange,
} from './gestures.js';
import { initUI, closeFocus, hideLoader, updateCameraButton, showToast } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { damp } from './utils.js';

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

let animRafId = 0;
let autoGestureBoot = false;
let initialPhotosLoaded = false;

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

    initUI({
        onOpenPhoto: openPhoto,
        onNextPhoto: () => stepPhoto(1),
        onPrevPhoto: () => stepPhoto(-1),
        onToggleCamera: handleToggleCamera,
        onStopCamera: () => stopGestures(),
    });

    setupCanvasTap();
    setupVisibilityPause();

    onGestureStateChange(({ status, active, loading, message }) => {
        updateCameraButton({ active, loading });
        if (autoGestureBoot && status === 'error') {
            autoGestureBoot = false;
            return;
        }
        if (status === 'active' || status === 'error') {
            autoGestureBoot = false;
        }
        if (message && (status === 'error' || status === 'idle')) {
            showToast(message);
        }
    });

    startLoop();
    hideLoader();

    loadInitialPhotos().finally(() => {
        initialPhotosLoaded = true;
    });

    if (isDemoMode()) return;

    // Trên điện thoại: ưu tiên 60 FPS mượt mà và thao tác chạm ngay lập tức;
    // người dùng có thể bấm nút "Cử chỉ" bất cứ lúc nào để bật camera trước.
    if (!isTouchDevice()) {
        autoGestureBoot = true;
        startGestures({ silent: true }).then((ok) => {
            if (ok) return;
            console.info('[tree] Cử chỉ không khả dụng, dùng chuột/vuốt để xoay, cuộn để thu phóng, T / S để đổi hiệu ứng');
        });
    }
}

function openPhoto() {
    const target = pickRandomPhoto(STATE.focusTarget);
    if (!target) {
        showToast('Đang tải ảnh kỷ niệm…');
        return;
    }
    setMode('FOCUS', target);
}

function stepPhoto(delta) {
    const target = pickAdjacentPhoto(STATE.focusTarget, delta);
    if (!target) return;
    setMode('FOCUS', target);
}

function handleToggleCamera() {
    autoGestureBoot = false;
    toggleGestures();
}

/** Chạm / click trực tiếp vào bức ảnh trên cây để phóng to, chạm vùng trống để đóng, vuốt ngang để đổi ảnh. */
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

        // Vuốt ngang nhanh bằng ngón tay khi đang xem ảnh để chuyển ảnh trước/sau
        if (
            STATE.mode === 'FOCUS' &&
            info.pointerType === 'touch' &&
            elapsed <= 450 &&
            Math.abs(dx) >= 48 &&
            Math.abs(dx) > Math.abs(dy) * 1.5
        ) {
            stepPhoto(dx < 0 ? 1 : -1);
            return;
        }

        if (dist > tapSlop || elapsed > 380) return;
        if (e.target !== dom) return;

        handleCanvasTap(e.clientX, e.clientY);
    });
}

function handleCanvasTap(clientX, clientY) {
    const photoGroup = getPhotoGroup();
    if (!photoGroup.children.length) return;

    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    camera.updateMatrixWorld();
    mainGroup.updateMatrixWorld(true);
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(photoGroup.children, true);

    if (hits.length > 0) {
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
