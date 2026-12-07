/**
 * Hiệu ứng 3D nâng cao:
 * - Tán lá ngọc lục bảo (Foliage Shader Cloud) biến hình mượt giữa tinh vân và cây thông
 * - Đèn nháy đa sắc (Fairy Lights) phát sáng HDR kết hợp Bloom
 * - Bầu trời sao sâu thẳm (Cosmic Starfield)
 * - Hạt lấp lánh bạc/vàng bay lơ lửng (Sparkles)
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { scene, mainGroup, clock, getEffectivePixelRatio, onPixelRatioChange } from './scene.js';
import { damp } from './utils.js';

let foliageMat = null;
let fairyMat = null;
let starfieldMat = null;
let sparkleMat = null;
let morphProgress = 1; // 1 = TREE, 0 = SCATTER

/** Tạo toàn bộ hiệu ứng 3D bổ sung. */
export function createEffects() {
    createFoliage();
    createFairyLights();
    createStarfield();
    createSparkles();

    onPixelRatioChange((pr) => {
        if (foliageMat) foliageMat.uniforms.uPixelRatio.value = pr;
        if (fairyMat) fairyMat.uniforms.uPixelRatio.value = pr;
        if (starfieldMat) starfieldMat.uniforms.uPixelRatio.value = pr;
        if (sparkleMat) sparkleMat.uniforms.uPixelRatio.value = pr;
    });
}

/** Cập nhật shader uniforms và độ biến hình mỗi khung hình. */
export function updateEffects(dt, mode) {
    const targetProgress = mode === 'TREE' ? 1 : 0;
    morphProgress = THREE.MathUtils.lerp(morphProgress, targetProgress, damp(2.2, dt));

    const t = clock.elapsedTime;
    if (foliageMat) {
        foliageMat.uniforms.uTime.value = t;
        foliageMat.uniforms.uProgress.value = morphProgress;
    }
    if (fairyMat) {
        fairyMat.uniforms.uTime.value = t;
        fairyMat.uniforms.uProgress.value = morphProgress;
    }
    if (starfieldMat) {
        starfieldMat.uniforms.uTime.value = t;
    }
    if (sparkleMat) {
        sparkleMat.uniforms.uTime.value = t;
    }
}

/* ---------- 1. Tán lá ngọc lục bảo (Emerald Foliage Shader) ---------- */

function createFoliage() {
    const count = CONFIG.particles.foliageCount || 12000;
    const h = CONFIG.particles.treeHeight;
    const rBase = CONFIG.particles.treeRadius * 1.05;

    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const randoms = new Float32Array(count);

    const palette = [
        new THREE.Color(0x004225),
        new THREE.Color(0x0b5d33),
        new THREE.Color(0x1b7a46),
    ];

    for (let i = 0; i < count; i++) {
        // Vị trí hỗn loạn trong hình cầu bán kính ~26
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const radius = 10 + Math.cbrt(Math.random()) * 16;

        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = radius * Math.cos(phi);

        // Vị trí hình nón cây thông
        const y = Math.random() * h - h / 2;
        const normalizedY = (y + h / 2) / h;
        const maxR = Math.max(rBase * (1 - normalizedY), 0.35);
        const treeTheta = Math.random() * Math.PI * 2;
        let treeR = Math.pow(Math.random(), 0.55) * maxR;
        if (Math.abs(y - 1.0) < 2.2 && treeR < 1.9) {
            treeR = Math.min(maxR, Math.max(treeR, 1.9 + Math.random() * 0.6));
        }

        targetPositions[i * 3] = treeR * Math.cos(treeTheta);
        targetPositions[i * 3 + 1] = y;
        targetPositions[i * 3 + 2] = treeR * Math.sin(treeTheta);

        const c = palette[Math.floor(Math.random() * palette.length)];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;

        randoms[i] = Math.random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aTargetPos', new THREE.BufferAttribute(targetPositions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1));

    const pointScale = CONFIG.render.foliagePointScale || 1.0;

    foliageMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 1 },
            uPixelRatio: { value: getEffectivePixelRatio() },
            uPointScale: { value: pointScale },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uProgress;
            uniform float uPixelRatio;
            uniform float uPointScale;
            attribute vec3 aTargetPos;
            attribute vec3 aColor;
            attribute float aRandom;
            varying vec3 vColor;
            varying float vMix;

            float cubicInOut(float t) {
                return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0;
            }

            void main() {
                float t = cubicInOut(clamp(uProgress, 0.0, 1.0));
                vec3 shimmer = vec3(
                    sin(uTime * 1.5 + aTargetPos.x * 0.7 + aRandom * 6.28),
                    cos(uTime * 1.2 + aTargetPos.y * 0.7 + aRandom * 6.28),
                    sin(uTime * 1.5 + aTargetPos.z * 0.7 + aRandom * 6.28)
                ) * 0.14;

                vec3 finalPos = mix(position, aTargetPos + shimmer, t);
                vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
                float rawSize = (42.0 * uPointScale * (0.7 + aRandom * 0.9) * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_PointSize = min(rawSize, 26.0 * uPixelRatio);
                gl_Position = projectionMatrix * mvPosition;

                vColor = aColor;
                vMix = t;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vMix;

            void main() {
                float d = distance(gl_PointCoord, vec2(0.5));
                if (d > 0.5) discard;
                float alpha = smoothstep(0.5, 0.08, d) * mix(0.45, 0.9, vMix);
                vec3 finalColor = mix(vColor * 0.55, vColor * 1.45, vMix);
                gl_FragColor = vec4(finalColor, alpha);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, foliageMat);
    points.frustumCulled = false;
    mainGroup.add(points);
}

/* ---------- 2. Đèn nháy đa sắc (Twinkling HDR Fairy Lights) ---------- */

function createFairyLights() {
    const count = CONFIG.particles.fairyCount || 360;
    const h = CONFIG.particles.treeHeight;
    const rBase = CONFIG.particles.treeRadius;

    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    const palette = CONFIG.colors.fairyLights.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 56;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 56;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 56;

        const y = Math.random() * h - h / 2;
        const normalizedY = (y + h / 2) / h;
        const radius = Math.max(rBase * (1 - normalizedY), 0.4) + 0.35;
        const theta = Math.random() * Math.PI * 2;

        targetPositions[i * 3] = radius * Math.cos(theta);
        targetPositions[i * 3 + 1] = y;
        targetPositions[i * 3 + 2] = radius * Math.sin(theta);

        const c = palette[Math.floor(Math.random() * palette.length)];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;

        phases[i] = Math.random() * 100;
        speeds[i] = 2.0 + Math.random() * 3.0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aTargetPos', new THREE.BufferAttribute(targetPositions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

    fairyMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 1 },
            uPixelRatio: { value: getEffectivePixelRatio() },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uProgress;
            uniform float uPixelRatio;
            attribute vec3 aTargetPos;
            attribute vec3 aColor;
            attribute float aPhase;
            attribute float aSpeed;
            varying vec3 vColor;
            varying float vTwinkle;
            varying float vMix;

            float cubicInOut(float t) {
                return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0;
            }

            void main() {
                float t = cubicInOut(clamp(uProgress, 0.0, 1.0));
                vec3 finalPos = mix(position, aTargetPos, t);
                vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
                float twinkle = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
                float rawSize = ((62.0 + 32.0 * twinkle) * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_PointSize = min(rawSize, 34.0 * uPixelRatio);
                gl_Position = projectionMatrix * mvPosition;

                vColor = aColor;
                vTwinkle = twinkle;
                vMix = t;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vTwinkle;
            varying float vMix;

            void main() {
                float d = distance(gl_PointCoord, vec2(0.5));
                if (d > 0.5) discard;

                float core = smoothstep(0.24, 0.0, d);
                float halo = smoothstep(0.5, 0.08, d) * 0.7;
                float intensity = mix(0.35, 1.35 + vTwinkle * 1.4, vMix);
                vec3 col = vColor * intensity + vec3(1.0) * core * (0.4 + 0.6 * vTwinkle);

                gl_FragColor = vec4(col, (core + halo) * mix(0.4, 1.0, vMix));
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, fairyMat);
    points.frustumCulled = false;
    mainGroup.add(points);
}

/* ---------- 3. Bầu trời sao sâu thẳm (Cosmic Starfield) ---------- */

function createStarfield() {
    const count = CONFIG.particles.starCount || 4000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0xcce6ff),
        new THREE.Color(0xffe9b3),
    ];

    for (let i = 0; i < count; i++) {
        const r = 75 + Math.random() * 80;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);

        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = r * Math.cos(phi);

        const c = palette[Math.floor(Math.random() * palette.length)];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;

        sizes[i] = 0.6 + Math.random() * 1.8;
        phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    starfieldMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: getEffectivePixelRatio() },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uPixelRatio;
            attribute vec3 aColor;
            attribute float aSize;
            attribute float aPhase;
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                float rawSize = (aSize * 85.0 * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_PointSize = min(rawSize, 14.0 * uPixelRatio);
                gl_Position = projectionMatrix * mvPosition;
                vColor = aColor;
                vAlpha = 0.45 + 0.55 * sin(uTime * 1.1 + aPhase);
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                float d = distance(gl_PointCoord, vec2(0.5));
                if (d > 0.5) discard;
                float a = smoothstep(0.5, 0.05, d) * vAlpha;
                gl_FragColor = vec4(vColor, a);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const stars = new THREE.Points(geometry, starfieldMat);
    stars.frustumCulled = false;
    scene.add(stars);
}

/* ---------- 4. Hạt lấp lánh bay lơ lửng (Sparkles) ---------- */

function createSparkles() {
    const count = CONFIG.particles.sparkleCount || 480;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);

    const silver = new THREE.Color(0xeceff1);
    const gold = new THREE.Color(0xffd700);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 46;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 42;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 46;

        const c = Math.random() > 0.35 ? silver : gold;
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;

        phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    sparkleMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: getEffectivePixelRatio() },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uPixelRatio;
            attribute vec3 aColor;
            attribute float aPhase;
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                vec3 drift = vec3(
                    sin(uTime * 0.4 + aPhase) * 0.6,
                    cos(uTime * 0.55 + aPhase * 1.3) * 0.8,
                    sin(uTime * 0.35 + aPhase * 0.7) * 0.6
                );
                vec4 mvPosition = modelViewMatrix * vec4(position + drift, 1.0);
                float pulse = 0.5 + 0.5 * sin(uTime * 2.2 + aPhase * 2.0);
                float rawSize = ((34.0 + 24.0 * pulse) * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_PointSize = min(rawSize, 22.0 * uPixelRatio);
                gl_Position = projectionMatrix * mvPosition;
                vColor = aColor;
                vAlpha = 0.25 + 0.55 * pulse;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                float d = distance(gl_PointCoord, vec2(0.5));
                if (d > 0.5) discard;
                float a = smoothstep(0.5, 0.0, d) * vAlpha;
                gl_FragColor = vec4(vColor * 1.2, a);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const sparkles = new THREE.Points(geometry, sparkleMat);
    sparkles.frustumCulled = false;
    mainGroup.add(sparkles);
}
