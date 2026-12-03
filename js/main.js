/**
 * 入口：按顺序搭好场景，先跑起渲染循环，再去后台加载手势模型。
 */
import { CONFIG, STATE, applyQuality } from './config.js';
import { initScene, composer, controls, mainGroup, clock } from './scene.js';
import { createTree, createDust, updateStar } from './tree.js';
import { createSnow, updateSnow } from './snow.js';
import { createEffects, updateEffects } from './effects.js';
import { initPhotos, loadInitialPhotos } from './photos.js';
import { updateParticles, particleSystem } from './particle.js';
import { initGestures } from './gestures.js';
import { initUI, hideLoader, setStatus, updateStatsUI } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';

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
    updateStatsUI(0, CONFIG.particles.foliageCount);

    animate();
    hideLoader();

    loadInitialPhotos();

    if (isDemoMode()) return;

    setStatus('Đang tải mô hình cử chỉ…');
    initGestures().then((ok) => {
        if (ok) return;
        console.info('[tree] Cử chỉ không khả dụng, dùng chuột kéo để xoay, cuộn để thu phóng, T / S để đổi hiệu ứng');
    });
}

/** 随机挑一张照片作为 FOCUS 目标。 */
function pickRandomPhoto() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    return photos.length ? photos[Math.floor(Math.random() * photos.length)].mesh : null;
}

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1); // 切回标签页时 dt 会很大，钳一下防止粒子瞬移

    updateDemo(dt, pickRandomPhoto);
    updateRotation(dt);

    // 必须在 updateParticles 之前刷新：FOCUS 模式要把世界坐标换算回 mainGroup
    // 的局部坐标，而 matrixWorld 默认要等到 render() 才更新 —— 那样用的就是上一帧
    // 的朝向，被选中的照片在树旋转时会跟着飘而不是钉在镜头前。
    mainGroup.updateMatrixWorld(true);

    updateParticles(dt, STATE.mode, STATE.focusTarget);
    updateEffects(dt, STATE.mode);
    updateSnow(dt);
    updateStar(dt, STATE.mode);

    controls.update();
    composer.render();
}

/** 手势散开时由手的位置驱动旋转，否则缓慢自转。 */
function updateRotation(dt) {
    if (STATE.mode === 'SCATTER' && STATE.hand.detected) {
        const targetY = STATE.hand.x * Math.PI * 0.9;
        const targetX = STATE.hand.y * Math.PI * 0.25;
        STATE.rotation.y += (targetY - STATE.rotation.y) * 3.0 * dt;
        STATE.rotation.x += (targetX - STATE.rotation.x) * 3.0 * dt;
    } else if (!STATE.userControllingCamera) {
        const spin = STATE.mode === 'TREE' ? 0.3 : 0.1;
        STATE.rotation.y += spin * dt;
        if (STATE.mode === 'TREE') {
            STATE.rotation.x += (0 - STATE.rotation.x) * 2.0 * dt;
        }
    }

    mainGroup.rotation.y = STATE.rotation.y;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();
