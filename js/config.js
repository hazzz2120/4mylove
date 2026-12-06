/**
 * 全局配置与运行时状态。
 * 想调效果基本只改这一个文件就够了。
 */

export const CONFIG = {
    colors: {
        bg: 0x030811,            // Đêm đông sâu thẳm
        fog: 0x030811,
        champagneGold: 0xffd966,
        deepGreen: 0x03180a,
        emerald: 0x004225,
        accentRed: 0x990000,
        polaroidBorders: [
            0xfffaf0,
            0xf5e6ca,
            0xe6e6fa,
            0xffd6e0,
            0xd8f3dc,
            0xd0ebff,
            0xffe5c8,
        ],
        fairyLights: [0xff2a4b, 0x22ff66, 0x38a3ff, 0xffe033, 0xffd54f],
    },

    /**
     * Phân cấp số lượng hạt và tham số đồ họa theo cấu hình thiết bị.
     */
    quality: {
        high: {
            count: 1050,
            dustCount: 1000,
            snowCount: 650,
            foliageCount: 10500,
            fairyCount: 340,
            starCount: 3600,
            sparkleCount: 440,
            pixelRatio: 1.5,
            bloomScale: 0.85,
            maxTextureSize: 1024,
            sphereSegments: 16,
            caneSegments: 12,
            usePhysicalRed: true,
            foliagePointScale: 1.0,
        },
        medium: {
            count: 720,
            dustCount: 650,
            snowCount: 400,
            foliageCount: 7500,
            fairyCount: 220,
            starCount: 2200,
            sparkleCount: 260,
            pixelRatio: 1.25,
            bloomScale: 0.75,
            maxTextureSize: 896,
            sphereSegments: 12,
            caneSegments: 10,
            usePhysicalRed: false,
            foliagePointScale: 1.35,
        },
        low: {
            count: 420,
            dustCount: 320,
            snowCount: 220,
            foliageCount: 5400,
            fairyCount: 150,
            starCount: 1100,
            sparkleCount: 140,
            pixelRatio: 1.15,
            bloomScale: 0.7,
            maxTextureSize: 768,
            sphereSegments: 10,
            caneSegments: 8,
            usePhysicalRed: false,
            foliagePointScale: 1.65,
        },
    },

    particles: {
        // count / dustCount / snowCount / foliageCount / fairyCount / starCount / sparkleCount được điền bởi applyQuality()
        treeHeight: 24,
        treeRadius: 8,
    },

    render: {
        // pixelRatio / bloomScale / maxTextureSize / ... được điền bởi applyQuality()
    },

    camera: {
        z: 50,
        minDistance: 15,
        maxDistance: 120,
    },

    photos: {
        maxCount: 120,           // 上限，防止选中一个上千张的文件夹后显存爆掉
        loops: 3,                // 照片沿树身螺旋绕几圈
        placeholderCount: 5,     // 一张照片都加载不到时挂几张占位图
    },

    preload: {
        /**
         * 把照片放进 ./images/，再建一个 images/manifest.json 列出文件名即可自动加载。
         * 参考 images/manifest.example.json。没有这个文件就静默跳过 —— 不会产生 404 刷屏。
         */
        manifest: './images/manifest.json',

        // 没有任何本地照片时的兜底示例图（来自 Unsplash）
        fallbackImages: [
            'https://images.unsplash.com/photo-1543589077-47d81606c1bf?q=80&w=600',
            'https://images.unsplash.com/photo-1576919228236-a097c32a5cd4?q=80&w=600',
            'https://images.unsplash.com/photo-1512389142860-9c449e58a543?q=80&w=600',
        ],
    },

    gestures: {
        fistExtensionRatio: 1.5,   // 低于此值判定为握拳
        openExtensionRatio: 1.7,   // 高于此值判定为张开
        pinchRatio: 0.35,          // 低于此值判定为捏合
        minHandSize: 0.02,         // 手太小（太远）时忽略，避免抖动
    },
};

/** 运行时状态，模块之间共享读写。 */
export const STATE = {
    mode: 'TREE',                  // TREE | SCATTER | FOCUS
    lastBaseMode: 'TREE',          // Nhớ chế độ trước khi mở ảnh (TREE hoặc SCATTER)
    focusTarget: null,
    hand: { detected: false, x: 0, y: 0 },
    rotation: { x: 0, y: 0 },
    targetRotation: { x: 0, y: 0 },
    userControllingCamera: false,  // Tạm dừng tự xoay khi người dùng kéo chuột/vuốt
};

const modeListeners = new Set();

export function onModeChange(listener) {
    modeListeners.add(listener);
    return () => modeListeners.delete(listener);
}

export function setMode(mode, focusTarget = null) {
    if (mode === 'TREE' || mode === 'SCATTER') {
        STATE.lastBaseMode = mode;
    }
    const nextTarget = mode === 'FOCUS' ? focusTarget : null;
    const changed = STATE.mode !== mode || STATE.focusTarget !== nextTarget;
    STATE.mode = mode;
    STATE.focusTarget = nextTarget;
    if (changed) {
        for (const fn of modeListeners) fn(STATE.mode, STATE.focusTarget);
    }
}

export function isTouchDevice() {
    if (typeof window === 'undefined') return false;
    return Boolean(
        window.matchMedia?.('(pointer: coarse)').matches ||
        (navigator.maxTouchPoints && navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024)
    );
}

/**
 * 按设备能力挑一档画质，并把结果写回 CONFIG.particles。
 *
 * 判断依据有意保守：手机上跑满 1500 个装饰物 + 2000 粒金尘 + Bloom 会直接掉到
 * 十几帧，宁可少一点也要保证顺滑 —— 卡顿比粒子少更劝退。
 * 想强制某一档可以加 URL 参数：?quality=high|medium|low
 */
export function applyQuality() {
    const forced = new URLSearchParams(location.search).get('quality');
    // 必须用 hasOwnProperty：CONFIG.quality 是普通对象字面量，?quality=toString
    // 之类会顺着原型链取到函数，通过真值判断后解构出一堆 undefined，
    // 最终 setPixelRatio(NaN) 把画布尺寸变成 0，用户看到的是一片空白。
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();

    const {
        count,
        dustCount,
        snowCount,
        foliageCount,
        fairyCount,
        starCount,
        sparkleCount,
        pixelRatio,
        bloomScale,
        maxTextureSize,
        sphereSegments,
        caneSegments,
        usePhysicalRed,
        foliagePointScale,
    } = CONFIG.quality[tier];
    Object.assign(CONFIG.particles, {
        count,
        dustCount,
        snowCount,
        foliageCount,
        fairyCount,
        starCount,
        sparkleCount,
    });
    Object.assign(CONFIG.render, {
        pixelRatio,
        bloomScale,
        maxTextureSize,
        sphereSegments,
        caneSegments,
        usePhysicalRed,
        foliagePointScale,
    });
    CONFIG.activeQuality = tier;

    return tier;
}

function detectTier() {
    const isTouch = isTouchDevice();
    const cores = navigator.hardwareConcurrency || 4;
    const memory = navigator.deviceMemory || 8;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 540;

    if (isTouch && (narrow || cores <= 4 || memory <= 4)) return 'low';
    if (isTouch || cores <= 4 || memory <= 4) return 'medium';
    return 'high';
}
