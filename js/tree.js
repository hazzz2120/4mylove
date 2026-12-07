/**
 * Thân cây thông: đồ trang trí (khối vàng/xanh, quả châu vàng/đỏ, kẹo gậy),
 * ngôi sao vàng phát sáng đỉnh cây và bụi vàng.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup, clock } from './scene.js';
import { Particle, particleSystem, registerInstancedMesh } from './particle.js';
import { damp, createCaneTexture } from './utils.js';

let star = null;

export function createTree() {
    const caneCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.3, 0),
        new THREE.Vector3(0.1, 0.5, 0),
        new THREE.Vector3(0.3, 0.4, 0),
    ]);

    const sphereSegs = CONFIG.render.sphereSegments || 16;
    const caneSegs = CONFIG.render.caneSegments || 12;

    const geo = {
        sphere: new THREE.SphereGeometry(0.48, sphereSegs, sphereSegs),
        box: new THREE.BoxGeometry(0.55, 0.55, 0.55),
        cane: new THREE.TubeGeometry(caneCurve, caneSegs, 0.08, Math.max(6, Math.floor(caneSegs * 0.6)), false),
    };

    const redMat = CONFIG.render.usePhysicalRed
        ? new THREE.MeshPhysicalMaterial({
              color: CONFIG.colors.accentRed,
              metalness: 0.3,
              roughness: 0.2,
              clearcoat: 1.0,
              emissive: 0x330000,
          })
        : new THREE.MeshStandardMaterial({
              color: CONFIG.colors.accentRed,
              metalness: 0.35,
              roughness: 0.22,
              emissive: 0x330000,
          });

    const mat = {
        gold: new THREE.MeshStandardMaterial({
            color: CONFIG.colors.champagneGold,
            metalness: 1.0,
            roughness: 0.1,
            envMapIntensity: 2.0,
            emissive: 0x443300,
            emissiveIntensity: 0.3,
        }),
        green: new THREE.MeshStandardMaterial({
            color: CONFIG.colors.deepGreen,
            metalness: 0.2,
            roughness: 0.8,
            emissive: 0x002200,
            emissiveIntensity: 0.2,
        }),
        red: redMat,
        cane: new THREE.MeshStandardMaterial({
            map: createCaneTexture(),
            roughness: 0.4,
        }),
    };

    const kinds = [
        { type: 'BOX',         geo: geo.box,    mat: mat.green, weight: 0.40 },
        { type: 'GOLD_BOX',    geo: geo.box,    mat: mat.gold,  weight: 0.30 },
        { type: 'GOLD_SPHERE', geo: geo.sphere, mat: mat.gold,  weight: 0.22 },
        { type: 'RED',         geo: geo.sphere, mat: mat.red,   weight: 0.05 },
        { type: 'CANE',        geo: geo.cane,   mat: mat.cane,  weight: 0.03 },
    ];

    const assignments = rollKinds(kinds, CONFIG.particles.count);

    kinds.forEach((kind, k) => {
        const total = assignments[k];
        if (!total) return;

        const instanced = makeInstancedMesh(kind.geo, kind.mat, total);

        for (let i = 0; i < total; i++) {
            const holder = new THREE.Object3D();
            holder.scale.setScalar(0.4 + Math.random() * 0.5);
            holder.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            particleSystem.push(new Particle(holder, kind.type, false, { mesh: instanced, index: i }));
        }
    });

    star = createStar();
    mainGroup.add(star);
}

function rollKinds(kinds, total) {
    const counts = new Array(kinds.length).fill(0);

    for (let i = 0; i < total; i++) {
        let r = Math.random();
        let k = 0;
        while (k < kinds.length - 1 && (r -= kinds[k].weight) >= 0) k++;
        counts[k]++;
    }

    return counts;
}

function makeInstancedMesh(geometry, material, count, options = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mainGroup.add(mesh);
    return registerInstancedMesh(mesh, options);
}

export function updateStar(dt = 0.016, mode = 'TREE') {
    if (!star) return;

    const baseY = CONFIG.particles.treeHeight / 2 + 1.1;
    star.position.y = baseY + Math.sin(clock.elapsedTime * 1.8) * 0.25;
    star.rotation.y += dt * 0.7;
    star.rotation.z = Math.sin(clock.elapsedTime * 1.1) * 0.08;

    const targetScale = mode === 'TREE' ? 1 : 0.72;
    const nextScale = THREE.MathUtils.lerp(star.scale.x, targetScale, damp(3.5, dt));
    star.scale.setScalar(nextScale);

    star.material.emissiveIntensity = 1.2 + 0.45 * Math.sin(clock.elapsedTime * 1.8);
}

function createStar() {
    const shape = new THREE.Shape();
    const points = 5;
    const outerRadius = 1.35;
    const innerRadius = 0.63;

    for (let i = 0; i < points * 2; i++) {
        const angle = (i * Math.PI) / points + Math.PI / 2;
        const r = i % 2 === 0 ? outerRadius : innerRadius;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
    }
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: 0.4,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.1,
        bevelSegments: 2,
    });
    geometry.center();

    const material = new THREE.MeshStandardMaterial({
        color: 0xffdd88,
        emissive: 0xffaa00,
        emissiveIntensity: 1.2,
        metalness: 1.0,
        roughness: 0,
    });

    const starMesh = new THREE.Mesh(geometry, material);
    starMesh.position.set(0, CONFIG.particles.treeHeight / 2 + 1.1, 0);

    const starLight = new THREE.PointLight(0xffe082, 3.5, 16);
    starMesh.add(starLight);

    return starMesh;
}

/** Bụi vàng lơ lửng khi bung tinh vân. */
export function createDust() {
    const count = CONFIG.particles.dustCount;
    if (!count) return;

    const geometry = new THREE.TetrahedronGeometry(0.08, 0);
    const material = new THREE.MeshBasicMaterial({ color: 0xffeebb, transparent: true, opacity: 0.8 });
    const instanced = makeInstancedMesh(geometry, material, count, { isDust: true });

    for (let i = 0; i < count; i++) {
        const holder = new THREE.Object3D();
        holder.scale.setScalar(0.5 + Math.random());
        particleSystem.push(new Particle(holder, 'DUST', true, { mesh: instanced, index: i }));
    }
}
