/**
 * Hiệu ứng 3D nâng cao:
 * - Tán lá thông phân tầng 8 lớp có độ sâu màu sắc và chóp tuyết nhẹ (NormalBlending)
 * - Đèn nháy đa sắc dịu mắt (Fairy Lights)
 * - Bầu trời sao sâu thẳm (Cosmic Starfield)
 * - Hạt lấp lánh nhẹ nhàng, tự nhiên (Sparkles)
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { scene, mainGroup, clock } from './scene.js';
import { damp } from './utils.js';

let foliageMat = null;
let fairyMat = null;
let starfieldMat = null;
let sparkleMat = null;
let morphProgress = 1; // 1 = TREE, 0 = SCATTER

export function createEffects() {
    createFoliage();
    createFairyLights();
    createStarfield();
    createSparkles();
}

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

/* ---------- 1. Tán lá thông phân tầng chân thực ---------- */

function createFoliage() {
    const count = CONFIG.particles.foliageCount || 9000;
    const h = CONFIG.particles.treeHeight;
    const rBase = CONFIG.particles.treeRadius * 1.04;

    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const randoms = new Float32Array(count);

    const corePine = new THREE.Color(0x072b18);
    const midPine = new THREE.Color(0x11552e);
    const outerFir = new THREE.Color(0x1f7240);
    const frostedTip = new THREE.Color(0x9cc7b0);

    for (let i = 0; i < count; i++) {
        // Vị trí bung tinh vân
        const u = Math.random();
        const v = Math.random();
        const thetaChaos = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const radiusChaos = 10 + Math.cbrt(Math.random()) * 16;

        positions[i * 3] = radiusChaos * Math.sin(phi) * Math.cos(thetaChaos);
        positions[i * 3 + 1] = radiusChaos * Math.sin(phi) * Math.sin(thetaChaos);
        positions[i * 3 + 2] = radiusChaos * Math.cos(phi);

        // Vị trí tán lá thông phân 8 tầng + 6 thùy cành
        const t = Math.pow(Math.random(), 0.78);
        const y = t * h - h / 2;
        const tierWave = 1.0 - ((t * 8.0) % 1.0);
        const treeTheta = Math.random() * Math.PI * 2;
        const lobe = 1.0 + 0.11 * Math.sin(treeTheta * 6.0 + Math.floor(t * 8.0) * 1.3);
        const boughMax = Math.max(rBase * (1.0 - t) * (0.68 + 0.34 * tierWave) * lobe, 0.3);

        const radialFactor = Math.pow(Math.random(), 0.55);
        const treeR = radialFactor * boughMax;

        targetPositions[i * 3] = treeR * Math.cos(treeTheta);
        targetPositions[i * 3 + 1] = y;
        targetPositions[i * 3 + 2] = treeR * Math.sin(treeTheta);

        // Phân màu theo độ sâu cành lá + điểm nhẹ tuyết ở chóp ngoài
        let c;
        if (radialFactor < 0.45) {
            c = corePine;
        } else if (radialFactor < 0.8) {
            c = midPine;
        } else if (Math.random() < 0.1) {
            c = frostedTip;
        } else {
            c = outerFir;
        }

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

    foliageMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 1 },
            uPixelRatio: { value: CONFIG.render.pixelRatio || 1 },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uProgress;
            uniform float uPixelRatio;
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
                vec3 sway = vec3(
                    sin(uTime * 1.1 + aTargetPos.y * 0.4 + aRandom * 6.28),
                    cos(uTime * 0.9 + aTargetPos.x * 0.4 + aRandom * 6.28) * 0.4,
                    sin(uTime * 1.1 + aTargetPos.z * 0.4 + aRandom * 6.28)
                ) * 0.09;

                vec3 finalPos = mix(position, aTargetPos + sway, t);
                vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
                gl_PointSize = (34.0 * (0.7 + aRandom * 0.85) * uPixelRatio) / max(-mvPosition.z, 1.0);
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
                float alpha = smoothstep(0.5, 0.1, d) * mix(0.5, 0.92, vMix);
                float shade = 1.0 - d * 0.55;
                vec3 finalColor = mix(vColor * 0.65, vColor * 1.15 * shade, vMix);
                gl_FragColor = vec4(finalColor, alpha);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
    });

    const points = new THREE.Points(geometry, foliageMat);
    points.frustumCulled = false;
    mainGroup.add(points);
}

/* ---------- 2. Đèn nháy đa sắc dịu mắt (Fairy Lights) ---------- */

function createFairyLights() {
    const count = CONFIG.particles.fairyCount || 240;
    const h = CONFIG.particles.treeHeight;
    const rBase = CONFIG.particles.treeRadius;

    const positions = new Float32Array(count * 3);
    const targetPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    const palette = CONFIG.colors.fairyLights.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 52;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 52;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 52;

        const t = Math.pow(Math.random(), 0.8);
        const y = t * h - h / 2;
        const tierWave = 1.0 - ((t * 8.0) % 1.0);
        const theta = Math.random() * Math.PI * 2;
        const lobe = 1.0 + 0.11 * Math.sin(theta * 6.0 + Math.floor(t * 8.0) * 1.3);
        const radius = Math.max(rBase * (1.0 - t) * (0.68 + 0.34 * tierWave) * lobe, 0.35) + 0.25;

        targetPositions[i * 3] = radius * Math.cos(theta);
        targetPositions[i * 3 + 1] = y;
        targetPositions[i * 3 + 2] = radius * Math.sin(theta);

        const c = palette[Math.floor(Math.random() * palette.length)];
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;

        phases[i] = Math.random() * 100;
        speeds[i] = 1.4 + Math.random() * 2.0;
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
            uPixelRatio: { value: CONFIG.render.pixelRatio || 1 },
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
                gl_PointSize = ((28.0 + 14.0 * twinkle) * uPixelRatio) / max(-mvPosition.z, 1.0);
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

                float core = smoothstep(0.22, 0.0, d);
                float halo = smoothstep(0.5, 0.1, d) * 0.55;
                float intensity = mix(0.3, 0.9 + vTwinkle * 0.85, vMix);
                vec3 col = vColor * intensity + vec3(1.0) * core * (0.25 + 0.35 * vTwinkle);

                gl_FragColor = vec4(col, (core + halo) * mix(0.35, 0.9, vMix));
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
    const count = CONFIG.particles.starCount || 2000;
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

        sizes[i] = 0.5 + Math.random() * 1.4;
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
            uPixelRatio: { value: CONFIG.render.pixelRatio || 1 },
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
                gl_PointSize = (aSize * 48.0 * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_Position = projectionMatrix * mvPosition;
                vColor = aColor;
                vAlpha = 0.25 + 0.45 * sin(uTime * 0.9 + aPhase);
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

/* ---------- 4. Hạt lấp lánh nhẹ nhàng, bình thường (Sparkles) ---------- */

function createSparkles() {
    const count = CONFIG.particles.sparkleCount || 180;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);

    const silver = new THREE.Color(0xeceff1);
    const warmWhite = new THREE.Color(0xfff1c9);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 44;
        positions[i * 3 + 1] = (Math.random() - 0.5) * 40;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 44;

        const c = Math.random() > 0.35 ? silver : warmWhite;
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
            uPixelRatio: { value: CONFIG.render.pixelRatio || 1 },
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
                    sin(uTime * 0.25 + aPhase) * 0.35,
                    cos(uTime * 0.32 + aPhase * 1.3) * 0.45,
                    sin(uTime * 0.22 + aPhase * 0.7) * 0.35
                );
                vec4 mvPosition = modelViewMatrix * vec4(position + drift, 1.0);
                float pulse = 0.5 + 0.5 * sin(uTime * 1.2 + aPhase * 2.0);
                gl_PointSize = ((14.0 + 10.0 * pulse) * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_Position = projectionMatrix * mvPosition;
                vColor = aColor;
                vAlpha = 0.15 + 0.32 * pulse;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                float d = distance(gl_PointCoord, vec2(0.5));
                if (d > 0.5) discard;
                float a = smoothstep(0.5, 0.05, d) * vAlpha;
                gl_FragColor = vec4(vColor * 0.95, a);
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
