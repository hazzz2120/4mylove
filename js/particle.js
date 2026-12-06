/**
 * 单个粒子的行为：在「树形」「散开」「聚焦」三种目标位置之间插值。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { camera, mainGroup, clock } from './scene.js';
import { damp } from './utils.js';

/**
 * 复用的临时对象。
 * 原来的实现每个粒子每帧都 `new THREE.Vector3(s,s,s)`，FOCUS 模式下还要再
 * `new THREE.Matrix4().invert()` —— 3500 个粒子 × 60fps 就是每秒二十多万个
 * 一次性对象，GC 压力全浪费在这上面了。
 */
const _tmpScale = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _invParentMatrix = new THREE.Matrix4();
const _invParentQuat = new THREE.Quaternion();
const _identityQuat = new THREE.Quaternion();
const _targetFocusCamPos = new THREE.Vector3();

const DEFAULT_FOCUS_DISTANCE = 14;

const _safeBandCache = {
    width: 0,
    height: 0,
    uiHidden: false,
    focusTarget: null,
    safeTop: 64,
    safeBottom: 560,
    hPad: 24,
};

function getFocusSafeBand(focusTargetMesh) {
    const W = Math.max(window.innerWidth || 1, 1);
    const H = Math.max(window.innerHeight || 1, 1);
    const uiHidden = document.body?.classList?.contains('ui-hidden-all') ?? false;

    if (
        _safeBandCache.width === W &&
        _safeBandCache.height === H &&
        _safeBandCache.uiHidden === uiHidden &&
        _safeBandCache.focusTarget === focusTargetMesh
    ) {
        return _safeBandCache;
    }

    const vPad = Math.max(10, Math.min(22, H * 0.025));
    const hPad = Math.max(16, Math.min(48, W * (W < H ? 0.065 : 0.08)));

    let topLimit = H * 0.06;
    let bottomLimit = H * 0.94;

    if (!uiHidden) {
        const h1 = document.querySelector('h1');
        const nav = document.getElementById('photo-nav');
        const dock = document.querySelector('.control-dock');
        const h1Rect = h1?.getBoundingClientRect();
        const navRect = nav && !nav.hidden ? nav.getBoundingClientRect() : null;
        const dockRect = dock?.getBoundingClientRect();

        if (h1Rect && h1Rect.height > 0) {
            topLimit = h1Rect.bottom;
        }
        if (navRect && navRect.height > 0) {
            bottomLimit = navRect.top;
        } else if (dockRect && dockRect.height > 0) {
            bottomLimit = dockRect.top;
        }
    }

    const safeTop = Math.min(topLimit + vPad, H * 0.38);
    const safeBottom = Math.max(bottomLimit - vPad, safeTop + Math.max(120, H * 0.28));

    _safeBandCache.width = W;
    _safeBandCache.height = H;
    _safeBandCache.uiHidden = uiHidden;
    _safeBandCache.focusTarget = focusTargetMesh;
    _safeBandCache.safeTop = safeTop;
    _safeBandCache.safeBottom = safeBottom;
    _safeBandCache.hPad = hPad;
    return _safeBandCache;
}

export const particleSystem = [];

/** 所有 InstancedMesh，每帧统一置一次 needsUpdate。 */
export const instancedMeshes = [];
const instancedEntries = [];

export function registerInstancedMesh(mesh, options = {}) {
    instancedMeshes.push(mesh);
    instancedEntries.push({
        mesh,
        isDust: Boolean(options.isDust),
        dirty: false,
    });
    if (options.isDust) {
        mesh.visible = false;
    }
    return mesh;
}

function computeFocusLayout(focusTargetMesh) {
    const camDist = camera.position.length();
    const focusDist = Math.min(DEFAULT_FOCUS_DISTANCE, Math.max(8, camDist * 0.55));

    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const visH = 2 * focusDist * Math.tan(vFovRad * 0.5);
    const visW = visH * camera.aspect;

    const band = getFocusSafeBand(focusTargetMesh);
    const W = band.width;
    const H = band.height;

    const safeCenterPx = (band.safeTop + band.safeBottom) * 0.5;
    const safeCenterCamY = (0.5 - safeCenterPx / H) * visH;

    const availH = Math.min(((band.safeBottom - band.safeTop) / H) * visH, visH * 0.72);
    const availW = Math.min(((W - band.hPad * 2) / W) * visW, visW * 0.88);

    const frameSize = focusTargetMesh?.userData?.frameSize || { width: 1.38, height: 1.62, centerY: -0.1 };
    const fitScale = THREE.MathUtils.clamp(
        Math.min(availW / frameSize.width, availH / frameSize.height) * 0.97,
        0.55,
        4.6
    );

    const centerY = frameSize.centerY ?? -0.1;
    const targetOriginCamY = safeCenterCamY - centerY * fitScale;
    _targetFocusCamPos.set(0, targetOriginCamY, -focusDist);

    const parentGroup = focusTargetMesh?.parent || mainGroup;
    _invParentMatrix.copy(parentGroup.matrixWorld).invert();
    parentGroup.getWorldQuaternion(_invParentQuat).invert();

    return fitScale;
}

export class Particle {
    /**
     * @param {THREE.Object3D} mesh
     *   照片是真正在场景图里的 Group；装饰物和金尘则是**游离的 Object3D**
     *   —— 它不进场景图，只当一个持久的变换容器（位置 / 旋转 / 缩放），
     *   每帧把合成好的矩阵写进对应 InstancedMesh 的第 index 个实例。
     *   这样 3500 个粒子从 3500 次 draw call 压缩到 6 次。
     * @param {{mesh: THREE.InstancedMesh, index: number} | null} instanced
     */
    constructor(mesh, type, isDust = false, instanced = null) {
        this.mesh = mesh;
        this.type = type;
        this.isDust = isDust;
        this.instanced = instanced;

        this.posTree = new THREE.Vector3();
        this.posScatter = new THREE.Vector3();
        this.baseScale = mesh.scale.x;

        const speedMult = type === 'PHOTO' ? 0.3 : 2.0;
        this.spinSpeed = new THREE.Vector3(
            (Math.random() - 0.5) * speedMult,
            (Math.random() - 0.5) * speedMult,
            (Math.random() - 0.5) * speedMult
        );
        this.wobbleOffset = Math.random() * 10;
        this.wobbleSpeed = 0.5 + Math.random() * 0.6;
        this._wasFocused = false;
        this._focusCamPos = type === 'PHOTO' ? new THREE.Vector3() : null;
        this._focusCamQuat = type === 'PHOTO' ? new THREE.Quaternion() : null;

        this.calculatePositions();

        if (isDust) {
            // Bắt đầu từ trạng thái thu nhỏ trong chế độ TREE để tránh vẽ thừa khung hình đầu
            this.mesh.position.copy(this.posTree);
            this.mesh.scale.setScalar(0);
            if (this.instanced) {
                this.mesh.updateMatrix();
                this.instanced.mesh.setMatrixAt(this.instanced.index, this.mesh.matrix);
            }
        }
    }

    calculatePositions() {
        this.randomizeScatterPosition(this.isDust ? 12 : 8, this.isDust ? 20 : 12);

        if (this.type === 'PHOTO') {
            // 照片的树形位置由 photos.js 的 updatePhotoLayout() 统一排布
            this.posTree.set(0, 0, 0);
            return;
        }

        const h = CONFIG.particles.treeHeight;
        const t = Math.pow(Math.random(), 0.8);
        const y = t * h - h / 2;

        const rMax = Math.max(CONFIG.particles.treeRadius * (1.0 - t), 0.5);
        const angle = t * 50 * Math.PI + Math.random() * Math.PI;
        const r = rMax * (0.8 + Math.random() * 0.4);

        this.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    }

    /** 在一个球壳里均匀取点，作为散开时的位置。 */
    randomizeScatterPosition(minR, spread) {
        const r = minR + Math.random() * spread;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        this.posScatter.set(
            r * Math.sin(phi) * Math.cos(theta),
            r * Math.sin(phi) * Math.sin(theta),
            r * Math.cos(phi)
        );
    }

    update(dt, mode, focusTargetMesh, frame) {
        if (this.isDust && mode === 'TREE' && this.mesh.scale.x < 0.002) {
            return false;
        }

        const isFocused = mode === 'FOCUS' && this.mesh === focusTargetMesh;

        if (isFocused) {
            const parentGroup = this.mesh.parent || mainGroup;
            if (!this._wasFocused) {
                // Chuyển vị trí & góc xoay hiện tại sang hệ tọa độ camera để bay vào giữa màn hình
                // mượt mà và không bị trễ ngang khi cây/tinh vân phía sau vẫn tiếp tục xoay.
                this.mesh.updateMatrix();
                this.mesh.matrixWorld.multiplyMatrices(parentGroup.matrixWorld, this.mesh.matrix);
                this._focusCamPos
                    .setFromMatrixPosition(this.mesh.matrixWorld)
                    .applyMatrix4(camera.matrixWorldInverse);
                this.mesh.getWorldQuaternion(_tmpQuat);
                this._focusCamQuat.copy(camera.quaternion).invert().multiply(_tmpQuat);
                this._wasFocused = true;
            }

            this._focusCamPos.lerp(_targetFocusCamPos, frame.kPosFocus);
            if (this._focusCamPos.distanceToSquared(_targetFocusCamPos) < 1e-6) {
                this._focusCamPos.copy(_targetFocusCamPos);
            }
            this._focusCamQuat.slerp(_identityQuat, frame.kRotFocus);

            _tmpVec.copy(this._focusCamPos).applyMatrix4(camera.matrixWorld).applyMatrix4(_invParentMatrix);
            this.mesh.position.copy(_tmpVec);

            _tmpQuat.copy(camera.quaternion).multiply(this._focusCamQuat);
            this.mesh.quaternion.copy(_invParentQuat).multiply(_tmpQuat);
        } else {
            this._wasFocused = false;
            const target = mode === 'SCATTER' || mode === 'FOCUS' ? this.posScatter : this.posTree;
            this.mesh.position.lerp(target, frame.kPosNormal);

            if (mode === 'SCATTER') {
                this.mesh.rotation.x += this.spinSpeed.x * dt;
                this.mesh.rotation.y += this.spinSpeed.y * dt;
                this.mesh.rotation.z += this.spinSpeed.z * dt;
            } else if (mode === 'TREE') {
                if (this.type === 'PHOTO') {
                    this.mesh.lookAt(0, this.mesh.position.y, 0);
                    this.mesh.rotateY(Math.PI);
                    const t = frame.elapsed;
                    this.mesh.rotation.x += Math.sin(t * this.wobbleSpeed + this.wobbleOffset) * 0.05;
                    this.mesh.rotation.z += Math.cos(t * this.wobbleSpeed * 0.8 + this.wobbleOffset) * 0.05;
                } else {
                    this.mesh.rotation.x = THREE.MathUtils.lerp(this.mesh.rotation.x, 0, frame.kRotTree);
                    this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, frame.kRotTree);
                    this.mesh.rotation.y += 0.5 * dt;
                }
            }
        }

        this.mesh.scale.lerp(
            _tmpScale.setScalar(this.targetScale(mode, isFocused, frame)),
            frame.kScale
        );

        if (this.type === 'PHOTO' && this.mesh.userData.photoMat) {
            const mat = this.mesh.userData.photoMat;
            const targetBrightness = isFocused ? 0.9 : 0.8;
            const currentBrightness = mat.userData.brightness ?? 0.8;
            if (Math.abs(currentBrightness - targetBrightness) > 0.001) {
                const nextBrightness = THREE.MathUtils.lerp(currentBrightness, targetBrightness, frame.kScale);
                mat.userData.brightness = nextBrightness;
                mat.color.setRGB(nextBrightness, nextBrightness, nextBrightness, THREE.LinearSRGBColorSpace);
            }
        }

        if (this.instanced) {
            this.mesh.updateMatrix();
            this.instanced.mesh.setMatrixAt(this.instanced.index, this.mesh.matrix);
        }
        return true;
    }

    targetScale(mode, isFocused, frame) {
        if (this.isDust) {
            // 金尘只在散开时出现，聚成树时缩到 0 藏起来
            if (mode === 'TREE') return 0;
            return this.baseScale * (0.8 + 0.4 * Math.sin(frame.elapsed * 4 + this.mesh.id));
        }
        if (mode === 'SCATTER' && this.type === 'PHOTO') return this.baseScale * 2.5;
        if (mode === 'FOCUS') return isFocused ? frame.focusScale : this.baseScale * 0.8;
        return this.baseScale;
    }
}

const _frameCache = {
    elapsed: 0,
    kPosNormal: 0,
    kPosFocus: 0,
    kRotFocus: 0,
    kRotTree: 0,
    kScale: 0,
    focusScale: 4.0,
};

/** 每帧更新全部粒子，最后统一提交实例矩阵。 */
export function updateParticles(dt, mode, focusTarget) {
    _frameCache.elapsed = clock.elapsedTime;
    _frameCache.kPosNormal = damp(2.0, dt);
    _frameCache.kPosFocus = damp(7.5, dt);
    _frameCache.kRotFocus = damp(8.5, dt);
    _frameCache.kRotTree = damp(1.0, dt);
    _frameCache.kScale = damp(5.2, dt);

    if (mode === 'FOCUS' && focusTarget) {
        _frameCache.focusScale = computeFocusLayout(focusTarget);
    }

    let dustUpdated = false;
    let nonDustUpdated = false;

    for (let i = 0; i < particleSystem.length; i++) {
        const p = particleSystem[i];
        const active = p.update(dt, mode, focusTarget, _frameCache);
        if (active) {
            if (p.isDust) dustUpdated = true;
            else if (p.instanced) nonDustUpdated = true;
        }
    }

    for (let i = 0; i < instancedEntries.length; i++) {
        const entry = instancedEntries[i];
        if (entry.isDust) {
            entry.mesh.visible = dustUpdated;
            if (dustUpdated) entry.mesh.instanceMatrix.needsUpdate = true;
        } else if (nonDustUpdated) {
            entry.mesh.instanceMatrix.needsUpdate = true;
        }
    }
}
