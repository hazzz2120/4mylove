/**
 * Điểm vào ứng dụng: dựng cảnh 3D, chạy vòng lặp render ngay lập tức rồi tải mô hình cử chỉ ở nền.
 */
import * as THREE from 'three';
import { CONFIG, STATE, applyQuality } from './config.js';
import { initScene, composer, controls, mainGroup, clock, updateBloom } from './scene.js';
import { createTree, createDust, updateStar } from './tree.js';
import { createSnow, updateSnow } from './snow.js';
import { createEffects, updateEffects } from './effects.js';
import { initPhotos, loadInitialPhotos } from './photos.js';
import { updateParticles, particleSystem } from './particle.js';
import { initGestures } from './gestures.js';
import { initUI, hideLoader, setStatus } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { damp } from './utils.js';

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
    initUI();

    animate();
    hideLoader();

    loadInitialPhotos();

    if (isDemoMode()) return;

    setStatus('Đang tải mô hình cử chỉ…');
    initGestures().then((ok) => {
        if (ok) return;
        console.info('[tree] Cử chỉ không khả dụng, dùng chuột/vuốt để xoay, cuộn để thu phóng, T / S để đổi hiệu ứng');
    });
}

function pickRandomPhoto() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    return photos.length ? photos[Math.floor(Math.random() * photos.length)].mesh : null;
}

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1);

    updateDemo(dt, pickRandomPhoto);
    updateRotation(dt);

    mainGroup.updateMatrixWorld(true);

    updateParticles(dt, STATE.mode, STATE.focusTarget);
    updateEffects(dt, STATE.mode);
    updateSnow();
    updateStar(dt, STATE.mode);
    updateBloom(dt, STATE.mode);

    controls.update();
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
