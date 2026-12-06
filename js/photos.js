/**
 * 照片：加载、做成金框拍立得、沿树身螺旋排布。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { camera, mainGroup, renderer } from './scene.js';
import { Particle, particleSystem } from './particle.js';
import { createPlaceholderTexture } from './utils.js';

/**
 * 黄金角。照片沿螺旋排布时只按高度算角度会退化：
 * 当照片数正好是 loops 的倍数（例如 3 张 / 3 圈），每张相差整圈，
 * 结果所有照片叠在同一条竖线上。叠加黄金角可以保证任意数量都均匀散开。
 */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const photoMeshGroup = new THREE.Group();
const textureLoader = new THREE.TextureLoader();

const _nearestWorldPos = new THREE.Vector3();
const _nearestCamPos = new THREE.Vector3();
const _nearestNdcPos = new THREE.Vector3();

// Khung ảnh Polaroid hai mặt với viền cổ điển nhiều sắc độ
const FRAME_GEO = new THREE.BoxGeometry(1.38, 1.62, 0.04);
const BORDER_MATS = CONFIG.colors.polaroidBorders.map(
    (hex) =>
        new THREE.MeshBasicMaterial({
            color: new THREE.Color(hex).multiplyScalar(0.65),
            fog: false,
            toneMapped: false,
        })
);

let layoutQueued = false;
const photoCountListeners = new Set();

export function onPhotoCountChange(listener) {
    photoCountListeners.add(listener);
    return () => photoCountListeners.delete(listener);
}

export function initPhotos() {
    mainGroup.add(photoMeshGroup);
}

export function photoCount() {
    return photoMeshGroup.children.length;
}

export function getPhotoGroup() {
    return photoMeshGroup;
}

export function getPhotoMeshes() {
    return photoMeshGroup.children;
}

export function getPhotoIndex(mesh) {
    return photoMeshGroup.children.indexOf(mesh);
}

export function findPhotoRoot(object3D) {
    let cur = object3D;
    while (cur && cur.parent) {
        if (cur.parent === photoMeshGroup) return cur;
        cur = cur.parent;
    }
    return null;
}

export function pickRandomPhoto(excludeMesh = null) {
    const meshes = photoMeshGroup.children;
    if (!meshes.length) return null;
    if (meshes.length === 1) return meshes[0];
    let candidate = meshes[Math.floor(Math.random() * meshes.length)];
    if (candidate === excludeMesh) {
        const idx = (meshes.indexOf(candidate) + 1) % meshes.length;
        candidate = meshes[idx];
    }
    return candidate;
}

/**
 * Chọn bức ảnh gần camera nhất (ưu tiên ảnh đang hiển thị trong khung hình và ở phía trước camera).
 */
export function pickNearestPhoto() {
    const meshes = photoMeshGroup.children;
    if (!meshes.length) return null;
    if (meshes.length === 1 || !camera) return meshes[0];

    camera.updateMatrixWorld();
    if (mainGroup) {
        mainGroup.updateMatrixWorld(true);
    } else {
        photoMeshGroup.updateMatrixWorld(true);
    }

    let bestVisible = null;
    let bestVisibleDistSq = Infinity;
    let bestInFront = null;
    let bestInFrontDistSq = Infinity;
    let bestAny = null;
    let bestAnyDistSq = Infinity;

    for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i];
        mesh.getWorldPosition(_nearestWorldPos);

        const distSq = _nearestWorldPos.distanceToSquared(camera.position);
        if (distSq < bestAnyDistSq) {
            bestAnyDistSq = distSq;
            bestAny = mesh;
        }

        _nearestCamPos.copy(_nearestWorldPos).applyMatrix4(camera.matrixWorldInverse);
        if (_nearestCamPos.z < 0) {
            if (distSq < bestInFrontDistSq) {
                bestInFrontDistSq = distSq;
                bestInFront = mesh;
            }

            _nearestNdcPos.copy(_nearestWorldPos).project(camera);
            if (
                Math.abs(_nearestNdcPos.x) <= 1.05 &&
                Math.abs(_nearestNdcPos.y) <= 1.05 &&
                _nearestNdcPos.z >= -1 &&
                _nearestNdcPos.z <= 1
            ) {
                if (distSq < bestVisibleDistSq) {
                    bestVisibleDistSq = distSq;
                    bestVisible = mesh;
                }
            }
        }
    }

    return bestVisible || bestInFront || bestAny || meshes[0];
}

export function pickAdjacentPhoto(currentMesh, delta = 1) {
    const meshes = photoMeshGroup.children;
    if (!meshes.length) return null;
    const idx = meshes.indexOf(currentMesh);
    if (idx === -1) return meshes[0];
    return meshes[(idx + delta + meshes.length) % meshes.length];
}

function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
}

/**
 * Giảm kích thước ảnh quá lớn (VD 1920x2560) trước khi đưa lên GPU,
 * giúp tiết kiệm ~8-10 lần VRAM và tránh khựng khung hình trên điện thoại.
 */
function optimizeTexture(texture) {
    const img = texture.image;
    const maxDim = CONFIG.render.maxTextureSize || 1024;
    const w = img?.naturalWidth || img?.width || 0;
    const h = img?.naturalHeight || img?.height || 0;

    let result = texture;
    if (w && h && Math.max(w, h) > maxDim) {
        try {
            const scale = maxDim / Math.max(w, h);
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, targetW, targetH);
                const resized = new THREE.CanvasTexture(canvas);
                texture.dispose();
                result = resized;
            }
        } catch {
            // Bỏ qua nếu ảnh ngoài miền bị giới hạn CORS, giữ nguyên texture gốc
        }
    }

    result.colorSpace = THREE.NoColorSpace;
    result.generateMipmaps = true;
    result.minFilter = THREE.LinearMipmapLinearFilter;
    result.magFilter = THREE.LinearFilter;
    const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 1;
    result.anisotropy = Math.min(4, maxAniso);
    return result;
}

/**
 * Tải danh sách ảnh tuần tự theo từng nhóm nhỏ để cảnh 3D luôn giữ 60 FPS ngay từ giây đầu.
 */
async function loadPhotosBatched(urls, concurrency = 3) {
    let cursor = 0;
    const worker = async () => {
        while (cursor < urls.length) {
            const url = urls[cursor++];
            await loadPhoto(url);
            await nextFrame();
        }
    };
    const count = Math.min(concurrency, urls.length);
    await Promise.all(Array.from({ length: count }, worker));
}

/**
 * 启动时加载照片。
 *
 * 旧版本会盲扫 `./images/(1..200).jpg`，失败再试 `.png` —— 每次打开页面最多
 * 400 个 404，控制台和 Network 面板直接被刷满。现在改成读一个可选的
 * manifest.json：文件不存在就静默回退到示例图。
 */
export async function loadInitialPhotos() {
    const local = await readManifest();

    if (local.length) {
        await loadPhotosBatched(local.map((name) => `./images/${name}`), 3);
    } else {
        await loadPhotosBatched(CONFIG.preload.fallbackImages, 3);
    }

    // 一张都没加载成功（离线、或者外链图床挂了）就用本地生成的占位图兜底
    if (photoCount() === 0) {
        console.info('[tree] 未加载到任何照片，已挂上占位图。把照片放进 ./images/ 并列进 manifest.json 即可替换。');
        for (let i = 0; i < CONFIG.photos.placeholderCount; i++) {
            addPhotoToScene(createPlaceholderTexture(i));
        }
    }
}

async function readManifest() {
    try {
        const res = await fetch(CONFIG.preload.manifest, { cache: 'no-cache' });
        if (!res.ok) return [];
        const list = await res.json();
        return Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
    } catch {
        // 没有 manifest 是完全正常的情况，不值得打扰用户
        return [];
    }
}

/** 加载一张图；无论成功失败都 resolve，这样调用方可以等「全部尝试完毕」。 */
function loadPhoto(url) {
    return new Promise((resolve) => {
        textureLoader.load(
            url,
            (texture) => {
                addPhotoToScene(optimizeTexture(texture));
                resolve(true);
            },
            undefined,
            () => {
                console.warn(`[tree] 照片加载失败：${url}`);
                resolve(false);
            }
        );
    });
}

export function addPhotoToScene(texture) {
    if (photoCount() >= CONFIG.photos.maxCount) {
        texture.dispose();
        return false;
    }

    // 按原图比例缩放，长边固定 1.2，避免照片被拉变形
    let width = 1.2;
    let height = 1.2;
    const imgW = texture.image?.naturalWidth || texture.image?.width || 0;
    const imgH = texture.image?.naturalHeight || texture.image?.height || 0;
    if (imgW > 0 && imgH > 0) {
        const aspect = imgW / imgH;
        if (aspect > 1) height = width / aspect;
        else width = height * aspect;
    }

    const scaleX = width / 1.2;
    const scaleY = height / 1.2;

    const borderMat = BORDER_MATS[photoCount() % BORDER_MATS.length];
    const frame = new THREE.Mesh(FRAME_GEO, borderMat);
    frame.scale.set(scaleX, scaleY, 1);
    frame.position.y = -0.1 * scaleY;

    const photoGeo = new THREE.PlaneGeometry(width, height);
    const photoMat = new THREE.MeshBasicMaterial({
        map: texture,
        color: new THREE.Color().setRGB(0.8, 0.8, 0.8, THREE.LinearSRGBColorSpace),
        side: THREE.FrontSide,
        fog: false,
        toneMapped: false,
    });
    photoMat.userData.brightness = 0.8;

    const frontPhoto = new THREE.Mesh(photoGeo, photoMat);
    frontPhoto.position.z = 0.025;

    const backPhoto = new THREE.Mesh(photoGeo, photoMat);
    backPhoto.position.z = -0.025;
    backPhoto.rotation.y = Math.PI;

    const group = new THREE.Group();
    group.add(frame, frontPhoto, backPhoto);
    group.scale.setScalar(0.8);
    group.userData.photoMat = photoMat;
    group.userData.frameSize = {
        width: 1.38 * scaleX,
        height: 1.62 * scaleY,
        centerY: -0.1 * scaleY,
    };

    photoMeshGroup.add(group);
    particleSystem.push(new Particle(group, 'PHOTO'));

    queueLayout();
    for (const fn of photoCountListeners) fn(photoMeshGroup.children.length);
    return true;
}

/**
 * 沿树的锥面把照片排成螺旋。
 * 每加一张就重排一次是 O(n²)，所以合并到下一个微任务里只跑一次。
 */
function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    queueMicrotask(() => {
        layoutQueued = false;
        updatePhotoLayout();
    });
}

export function updatePhotoLayout() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    if (!photos.length) return;

    const fullH = CONFIG.particles.treeHeight;
    const h = fullH * 0.9;
    const stepY = h / photos.length;

    photos.forEach((p, i) => {
        const y = -h / 2 + stepY * i + stepY / 2;
        const normalizedH = (y + fullH / 2) / fullH;

        // 比树身半径再外扩 3，让照片浮在装饰物外面
        const r = Math.max(CONFIG.particles.treeRadius * (1.0 - normalizedH), 1.0) + 3.0;
        const angle = normalizedH * Math.PI * 2 * CONFIG.photos.loops + i * GOLDEN_ANGLE;

        p.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    });
}

export function handleImageUpload(event) {
    const files = Array.from(event.target.files || []).filter((f) => f.type.startsWith('image/'));

    // 必须在任何早退之前清空：否则用户选了一个筛完为空的文件夹（比如里面都是
    // 浏览器报不出 MIME 的 .heic），再选同一个文件夹时 change 事件根本不会触发，
    // 按钮看起来就像坏了。
    event.target.value = '';

    if (!files.length) return;

    const room = CONFIG.photos.maxCount - photoCount();
    if (room <= 0) {
        console.warn(`[tree] 已达到 ${CONFIG.photos.maxCount} 张上限，忽略本次选择`);
        return;
    }
    if (files.length > room) {
        console.warn(`[tree] 选中 ${files.length} 张，只加载前 ${room} 张（上限 ${CONFIG.photos.maxCount}）`);
    }

    files.slice(0, room).forEach((file) => {
        // 用 object URL 而不是 FileReader 的 base64：后者会把整张图以字符串
        // 形式多留一份在内存里，选文件夹时很容易把内存吃满。
        const url = URL.createObjectURL(file);
        textureLoader.load(
            url,
            (texture) => {
                addPhotoToScene(optimizeTexture(texture));
                URL.revokeObjectURL(url);
            },
            undefined,
            () => {
                console.warn(`[tree] 无法读取 ${file.name}`);
                URL.revokeObjectURL(url);
            }
        );
    });
}
