/**
 * Lá thư tình 3D phát sáng ở tâm cây thông (0, 1.0, 0).
 * Luôn neo ở giữa cây ở cả chế độ TREE và SCATTER để người dùng chạm hoặc chụm tay mở thư.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { camera, clock, mainGroup } from './scene.js';
import { damp } from './utils.js';

let letterGroup = null;
let hitboxMesh = null;
let waxMat = null;
let haloRing = null;
let haloMat = null;
let letterLight = null;

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

/** Tạo texture giấy da kem/champagne độ phân giải cao cho mặt trước & sau phong bì. */
function createEnvelopeTexture(isFront = true) {
    const w = 1024;
    const h = 700;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    // Nền giấy da kem champagne ấm áp
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, '#f7ebd4');
    bgGrad.addColorStop(0.5, '#f2e0c0');
    bgGrad.addColorStop(1, '#e7cfa6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Ánh sáng dịu ở tâm để nổi bật con dấu trái tim
    const radial = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.6);
    radial.addColorStop(0, 'rgba(255, 250, 238, 0.55)');
    radial.addColorStop(1, 'rgba(210, 175, 125, 0.15)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, w, h);

    // Viền vàng kép cổ điển
    ctx.strokeStyle = '#c89b3c';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    ctx.strokeStyle = 'rgba(200, 155, 60, 0.6)';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    // Nếp gấp phong bì (đậm hơn ở mặt nắp chính, tinh tế ở mặt còn lại)
    ctx.save();
    ctx.strokeStyle = isFront ? 'rgba(176, 132, 54, 0.65)' : 'rgba(176, 132, 54, 0.35)';
    ctx.lineWidth = isFront ? 5 : 3;
    ctx.beginPath();
    // Nếp gấp chữ V từ 2 góc trên xuống tâm
    ctx.moveTo(42, 42);
    ctx.lineTo(w * 0.5, h * 0.54);
    ctx.lineTo(w - 42, 42);
    // Hai đường chéo từ 2 góc dưới lên gặp nếp gấp
    ctx.moveTo(42, h - 42);
    ctx.lineTo(w * 0.37, h * 0.42);
    ctx.moveTo(w - 42, h - 42);
    ctx.lineTo(w * 0.63, h * 0.42);
    ctx.stroke();

    // Bóng đổ nhẹ dưới mép nắp phong bì
    if (isFront) {
        ctx.strokeStyle = 'rgba(120, 80, 30, 0.18)';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(52, 50);
        ctx.lineTo(w * 0.5, h * 0.552);
        ctx.lineTo(w - 52, 50);
        ctx.stroke();
    }
    ctx.restore();

    // Họa tiết góc lãng mạn
    const corners = [
        [62, 62, 1, 1],
        [w - 62, 62, -1, 1],
        [62, h - 62, 1, -1],
        [w - 62, h - 62, -1, -1],
    ];
    ctx.strokeStyle = 'rgba(200, 155, 60, 0.75)';
    ctx.lineWidth = 3;
    for (const [cx, cy, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sy * 28);
        ctx.quadraticCurveTo(cx, cy, cx + sx * 28, cy);
        ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

/** Tạo geometry con dấu sáp hình trái tim 3D. */
function createHeartSealGeometry() {
    const heart = new THREE.Shape();
    heart.moveTo(0, -0.22);
    heart.bezierCurveTo(-0.04, -0.18, -0.26, -0.04, -0.26, 0.12);
    heart.bezierCurveTo(-0.26, 0.24, -0.1, 0.26, 0, 0.14);
    heart.bezierCurveTo(0.1, 0.26, 0.26, 0.24, 0.26, 0.12);
    heart.bezierCurveTo(0.26, -0.04, 0.04, -0.18, 0, -0.22);

    const geo = new THREE.ExtrudeGeometry(heart, {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.016,
        bevelSize: 0.016,
        bevelSegments: 3,
        curveSegments: 20,
    });
    geo.center();
    return geo;
}

/** Khởi tạo lá thư 3D và gắn vào tâm của mainGroup. */
export function initLetter() {
    if (letterGroup) return letterGroup;

    letterGroup = new THREE.Group();
    letterGroup.position.set(0, CONFIG.particles.treeHeight / 2 + 2.85, 0);

    // 1. Thân phong bì giấy da kem/champagne (2.2 W x 1.5 H x 0.12 D)
    const frontTex = createEnvelopeTexture(true);
    const backTex = createEnvelopeTexture(false);

    const sideMat = new THREE.MeshStandardMaterial({
        color: 0xe6cfa8,
        roughness: 0.55,
        metalness: 0.15,
        emissive: 0x3b2814,
        emissiveIntensity: 0.22,
    });
    const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        roughness: 0.5,
        metalness: 0.12,
        emissive: 0x3f2c16,
        emissiveIntensity: 0.24,
    });
    const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        roughness: 0.5,
        metalness: 0.12,
        emissive: 0x3f2c16,
        emissiveIntensity: 0.24,
    });

    const bodyGeo = new THREE.BoxGeometry(2.2, 1.5, 0.12);
    const bodyMesh = new THREE.Mesh(bodyGeo, [
        sideMat,
        sideMat,
        sideMat,
        sideMat,
        frontMat,
        backMat,
    ]);
    letterGroup.add(bodyMesh);

    // 2. Con dấu sáp trái tim 3D ở cả mặt trước (+z) và mặt sau (-z)
    const heartGeo = createHeartSealGeometry();
    waxMat = new THREE.MeshStandardMaterial({
        color: 0xc21e3e,
        roughness: 0.32,
        metalness: 0.18,
        emissive: 0xff2e58,
        emissiveIntensity: 0.45,
    });

    const frontSeal = new THREE.Mesh(heartGeo, waxMat);
    frontSeal.position.set(0, -0.04, 0.072);
    letterGroup.add(frontSeal);

    const backSeal = new THREE.Mesh(heartGeo, waxMat);
    backSeal.position.set(0, -0.04, -0.072);
    backSeal.rotation.y = Math.PI;
    letterGroup.add(backSeal);

    // 3. Vòng hào quang vàng dịu và đèn ấm ở tâm lá thư
    const haloGeo = new THREE.TorusGeometry(1.48, 0.02, 12, 64);
    haloMat = new THREE.MeshBasicMaterial({
        color: 0xffd97d,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });
    haloRing = new THREE.Mesh(haloGeo, haloMat);
    letterGroup.add(haloRing);

    letterLight = new THREE.PointLight(0xffc2d1, 2.2, 10);
    letterLight.position.set(0, 0, 0);
    letterGroup.add(letterLight);

    // 4. Hitbox vô hình cho Raycaster (không dùng visible: false vì Raycaster sẽ bỏ qua)
    const hitboxGeo = new THREE.BoxGeometry(3.0, 3.6, 1.2);
    const hitboxMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
    });
    hitboxMesh = new THREE.Mesh(hitboxGeo, hitboxMat);
    hitboxMesh.name = 'letter-hitbox';
    hitboxMesh.position.set(0, -0.8, 0);
    letterGroup.add(hitboxMesh);

    if (mainGroup) {
        mainGroup.add(letterGroup);
    }

    return letterGroup;
}

/** Cập nhật vị trí neo trên ngôi sao đỉnh cây, xoay tại chỗ, tỉ lệ và nhịp sáng của con dấu. */
export function updateLetter(dt, mode) {
    if (!letterGroup) return;

    const t = clock.elapsedTime;
    const baseY = CONFIG.particles.treeHeight / 2 + 2.85;

    // Neo phía trên ngôi sao đỉnh cây kèm nhấp nhô nhẹ ở cả TREE và SCATTER
    letterGroup.position.set(0, baseY + Math.sin(t * 1.6) * 0.22, 0);

    // Xoay tại chỗ quanh trục Y kèm nghiêng nhẹ X/Z
    letterGroup.rotation.y += dt * 0.85;
    letterGroup.rotation.x = Math.sin(t * 1.1) * 0.08;
    letterGroup.rotation.z = Math.cos(t * 0.9) * 0.06;

    // Chuyển tỉ lệ mượt (0.86 ở TREE, 1.12 ở SCATTER)
    const targetScale = mode === 'SCATTER' ? 1.12 : 0.86;
    const nextScale = THREE.MathUtils.lerp(letterGroup.scale.x, targetScale, damp(5.0, dt));
    letterGroup.scale.setScalar(nextScale);

    // Nhịp sáng dịu cho con dấu trái tim và vòng hào quang (cân bằng cho Bloom 0.85)
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    if (waxMat) {
        waxMat.emissiveIntensity = 0.38 + pulse * 0.2;
    }
    if (haloMat) {
        haloMat.opacity = 0.32 + pulse * 0.18;
    }
    if (haloRing) {
        haloRing.rotation.z = -t * 0.25;
        haloRing.rotation.x = Math.sin(t * 0.8) * 0.15;
    }
    if (letterLight) {
        letterLight.intensity = 2.0 + pulse * 0.45;
    }
}

export function getLetterGroup() {
    return letterGroup;
}

/** Kiểm tra object3D có thuộc về letterGroup không (duyệt ngược chuỗi parent). */
export function isLetterObject(obj) {
    if (!letterGroup || !obj) return false;
    let cur = obj;
    while (cur) {
        if (cur === letterGroup) return true;
        cur = cur.parent;
    }
    return false;
}

/**
 * Raycast từ tọa độ NDC của con trỏ tay để xác định mục tiêu pinch (lá thư ở tâm hay ảnh).
 */
export function pickPinchTarget(ndcX, ndcY, photoMeshes) {
    if (!camera) return { type: 'NONE', target: null };

    camera.updateMatrixWorld();
    if (mainGroup) {
        mainGroup.updateMatrixWorld(true);
    } else if (letterGroup) {
        letterGroup.updateMatrixWorld(true);
    }

    const photos = photoMeshes || [];
    const targets = [];
    if (hitboxMesh) targets.push(hitboxMesh);
    for (let i = 0; i < photos.length; i++) {
        if (photos[i]) targets.push(photos[i]);
    }
    if (!targets.length) return { type: 'NONE', target: null };

    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, camera);
    const hits = _raycaster.intersectObjects(targets, true);
    if (!hits.length) return { type: 'NONE', target: null };

    const hitObj = hits[0].object;
    if (isLetterObject(hitObj)) {
        return { type: 'LETTER', target: letterGroup };
    }

    const photoParent = photos[0]?.parent ?? null;
    let cur = hitObj;
    while (cur) {
        if (photos.includes(cur) || (photoParent && cur.parent === photoParent)) {
            return { type: 'PHOTO', target: cur };
        }
        cur = cur.parent;
    }

    return { type: 'NONE', target: null };
}
