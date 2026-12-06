/**
 * Three.js 场景搭建：渲染器、相机、灯光、环境贴图、Bloom 后期、鼠标轨道控制。
 *
 * 这里导出的 scene / camera / mainGroup 等是 ES Module 的 live binding，
 * 其他模块 import 后拿到的始终是 initScene() 赋值之后的实例。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CONFIG, STATE, isTouchDevice } from './config.js';
import { damp } from './utils.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
/** 整棵树（装饰物 + 金尘 + 照片）都挂在这个 group 上，方便整体旋转。 */
export let mainGroup;

let bloomPass;
let pixelRatioCap = 1;
let wasPortrait = false;
let lastWidth = 0;
let lastHeight = 0;
let lastPixelRatio = 0;
let resizeRafId = 0;
const pixelRatioListeners = new Set();

export const clock = new THREE.Clock();

export function onPixelRatioChange(listener) {
    pixelRatioListeners.add(listener);
    return () => pixelRatioListeners.delete(listener);
}

export function getEffectivePixelRatio() {
    return renderer ? renderer.getPixelRatio() : Math.min(window.devicePixelRatio || 1, CONFIG.render.pixelRatio || 1);
}

function getIdealCameraZ(aspect) {
    const baseZ = CONFIG.camera.z;
    if (aspect >= 0.85) return baseZ;
    // Màn hình dọc (điện thoại): kéo camera ra vừa đủ để cả cây thông và ảnh nổi bật, không bị cắt mép
    return THREE.MathUtils.clamp(baseZ * (0.78 / Math.max(aspect, 0.42)), baseZ, 64);
}

function applyRendererResolution(width, height, force = false) {
    const pr = Math.min(window.devicePixelRatio || 1, pixelRatioCap);
    if (!force && width === lastWidth && height === lastHeight && Math.abs(pr - lastPixelRatio) < 0.001) {
        return;
    }
    lastWidth = width;
    lastHeight = height;
    lastPixelRatio = pr;

    renderer.setPixelRatio(pr);
    renderer.setSize(width, height);
    composer.setPixelRatio(pr);
    composer.setSize(width, height);

    if (bloomPass) {
        const effW = Math.max(2, Math.floor(width * pr));
        const effH = Math.max(2, Math.floor(height * pr));
        const scale = CONFIG.render.bloomScale ?? 0.75;
        let bw = Math.floor(effW * scale);
        let bh = Math.floor(effH * scale);
        // Giữ cạnh ngắn >= 320px (nhưng không vượt quá độ phân giải thực) để 5 tầng mip của
        // UnrealBloomPass không bị vỡ thành ô vuông trên màn hình điện thoại hẹp.
        const minSide = Math.min(bw, bh);
        const targetMinSide = Math.min(320, Math.min(effW, effH));
        if (minSide > 0 && minSide < targetMinSide) {
            const boost = targetMinSide / minSide;
            bw = Math.min(effW, Math.round(bw * boost));
            bh = Math.min(effH, Math.round(bh * boost));
        }
        bloomPass.setSize(Math.max(2, bw), Math.max(2, bh));
    }

    for (const fn of pixelRatioListeners) fn(pr);
}

export function lowerRenderResolution(minCap = 0.75) {
    const effectivePr = Math.min(window.devicePixelRatio || 1, pixelRatioCap);
    const nextCap = Math.max(minCap, Number((effectivePr - 0.15).toFixed(2)));
    if (nextCap >= effectivePr - 0.01) return false;
    pixelRatioCap = nextCap;
    applyRendererResolution(Math.max(window.innerWidth, 1), Math.max(window.innerHeight, 1), true);
    return true;
}

export function initScene() {
    const container = document.getElementById('canvas-container');
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    const aspect = width / height;

    pixelRatioCap = CONFIG.render.pixelRatio || 1;
    wasPortrait = aspect < 0.85;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(CONFIG.colors.bg);
    scene.fog = new THREE.FogExp2(CONFIG.colors.fog, 0.015);

    camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 1000);
    camera.position.set(0, 2, getIdealCameraZ(aspect));

    renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ReinhardToneMapping;
    renderer.toneMappingExposure = 2.2;
    container.appendChild(renderer.domElement);

    mainGroup = new THREE.Group();
    scene.add(mainGroup);

    setupEnvironment();
    setupLights();
    setupControls();
    setupPostProcessing(width, height);
    applyRendererResolution(width, height, true);

    window.addEventListener('resize', scheduleResize, { passive: true });
    window.addEventListener('orientationchange', scheduleResize, { passive: true });
}

function setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    envScene.dispose();
    pmrem.dispose();
}

function setupLights() {
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));

    const innerLight = new THREE.PointLight(0xffaa00, 2, 20);
    innerLight.position.set(0, 5, 0);
    mainGroup.add(innerLight);

    const spotGold = new THREE.SpotLight(0xffcc66, 1200);
    spotGold.position.set(30, 40, 40);
    spotGold.angle = 0.5;
    spotGold.penumbra = 0.5;
    scene.add(spotGold);

    // 蓝色背光，营造月光感
    const spotBlue = new THREE.SpotLight(0x6688ff, 800);
    spotBlue.position.set(-30, 20, -30);
    scene.add(spotBlue);

    const fill = new THREE.DirectionalLight(0xffeebb, 0.8);
    fill.position.set(0, 0, 50);
    scene.add(fill);
}

/**
 * 鼠标 / 触摸控制。
 * 之前的版本 import 了 OrbitControls 却从未实例化，所以没有摄像头时整个项目是不能交互的。
 */
function setupControls() {
    const touch = isTouchDevice();
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = touch ? 0.72 : 0.9;
    controls.zoomSpeed = 0.85;
    controls.enablePan = false;
    controls.minDistance = CONFIG.camera.minDistance;
    controls.maxDistance = CONFIG.camera.maxDistance;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI - 0.25;
    controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    controls.target.set(0, 2, 0);

    // 用户拖拽时暂停树的自转，松手后恢复，避免两种旋转叠加导致晕眩。
    controls.addEventListener('start', () => { STATE.userControllingCamera = true; });
    controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

    controls.update();
}

const VignetteShader = {
    uniforms: {
        tDiffuse: { value: null },
        offset: { value: 0.95 },
        darkness: { value: 1.15 },
    },
    vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float offset;
        uniform float darkness;
        varying vec2 vUv;
        void main() {
            vec4 texel = texture2D(tDiffuse, vUv);
            vec2 uv = (vUv - vec2(0.5)) * vec2(offset);
            float vig = clamp(1.0 - dot(uv, uv) * darkness, 0.0, 1.0);
            gl_FragColor = vec4(texel.rgb * vig, texel.a);
        }
    `,
};

function setupPostProcessing(width, height) {
    const scale = CONFIG.render.bloomScale ?? 0.75;
    bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(2, Math.floor(width * scale)), Math.max(2, Math.floor(height * scale))),
        0.62,
        0.45,
        0.85
    );

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloomPass);
    composer.addPass(new ShaderPass(VignetteShader));
}

export function updateBloom(dt, mode) {
    if (!bloomPass) return;
    const isFocus = mode === 'FOCUS';
    const targetStrength = isFocus ? 0.15 : 0.62;
    const targetThreshold = isFocus ? 0.98 : 0.85;
    const k = damp(6.0, dt);
    bloomPass.strength = THREE.MathUtils.lerp(bloomPass.strength, targetStrength, k);
    bloomPass.threshold = THREE.MathUtils.lerp(bloomPass.threshold, targetThreshold, k);
}

const _resizeDir = new THREE.Vector3();

function scheduleResize() {
    if (resizeRafId) return;
    resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        onResize();
    });
}

function onResize() {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    const aspect = width / height;

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const isPortrait = aspect < 0.85;
    if (isPortrait !== wasPortrait) {
        wasPortrait = isPortrait;
        const targetDist = getIdealCameraZ(aspect);
        _resizeDir.copy(camera.position).sub(controls.target);
        if (_resizeDir.lengthSq() > 0.001) {
            _resizeDir.normalize().multiplyScalar(targetDist);
            camera.position.copy(controls.target).add(_resizeDir);
            controls.update();
        }
    }

    applyRendererResolution(width, height);
}
