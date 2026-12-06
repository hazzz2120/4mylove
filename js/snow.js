/**
 * Tuyết rơi bằng GPU Shader — không lặp CPU mỗi khung hình nên giữ 60 FPS mượt mà.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { scene, clock, getEffectivePixelRatio, onPixelRatioChange } from './scene.js';
import { createSnowflakeTexture } from './utils.js';

const AREA = { x: 100, y: 60, z: 60 };
let snowMat = null;

export function createSnow() {
    const count = CONFIG.particles.snowCount;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const sways = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = THREE.MathUtils.randFloatSpread(AREA.x);
        positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(AREA.y);
        positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(AREA.z);

        speeds[i] = 5 + Math.random() * 9;
        sways[i] = 0.4 + Math.random() * 0.9;
        phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aSway', new THREE.BufferAttribute(sways, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    snowMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: getEffectivePixelRatio() },
            uHeight: { value: AREA.y },
            uMap: { value: createSnowflakeTexture() },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uPixelRatio;
            uniform float uHeight;
            attribute float aSpeed;
            attribute float aSway;
            attribute float aPhase;

            void main() {
                vec3 p = position;
                float halfH = uHeight * 0.5;
                p.y = mod(p.y - uTime * aSpeed + halfH, uHeight) - halfH;
                p.x += sin(uTime * 1.4 + aPhase) * aSway;
                p.z += cos(uTime * 1.1 + aPhase) * aSway * 0.6;

                vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
                float rawSize = (28.0 * uPixelRatio) / max(-mvPosition.z, 1.0);
                gl_PointSize = min(rawSize, 20.0 * uPixelRatio);
                gl_Position = projectionMatrix * mvPosition;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform sampler2D uMap;
            void main() {
                vec4 tex = texture2D(uMap, gl_PointCoord);
                if (tex.a < 0.05) discard;
                gl_FragColor = vec4(tex.rgb, tex.a * 0.85);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    const snowSystem = new THREE.Points(geometry, snowMat);
    snowSystem.frustumCulled = false;
    scene.add(snowSystem);

    onPixelRatioChange((pr) => {
        if (snowMat) snowMat.uniforms.uPixelRatio.value = pr;
    });
}

export function updateSnow() {
    if (snowMat) {
        snowMat.uniforms.uTime.value = clock.elapsedTime;
    }
}
