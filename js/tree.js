/**
 * Thân cây thông: quả châu bóng, hộp quà, kẹo gậy, thân gỗ, dây kim tuyến xoắn,
 * ngôi sao đỉnh cây và bụi vàng.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup, clock } from './scene.js';
import { Particle, particleSystem, registerInstancedMesh } from './particle.js';
import { damp, createCaneTexture } from './utils.js';

let star = null;
let trunk = null;
let garland = null;

export function createTree() {
    const caneCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.5, 0),
        new THREE.Vector3(0, 0.3, 0),
        new THREE.Vector3(0.1, 0.5, 0),
        new THREE.Vector3(0.3, 0.4, 0),
    ]);

    const geo = {
        sphere: new THREE.SphereGeometry(0.45, 16, 16),
        box: new THREE.BoxGeometry(0.52, 0.52, 0.52),
        cane: new THREE.TubeGeometry(caneCurve, 12, 0.075, 8, false),
    };

    const mat = {
        gold: new THREE.MeshStandardMaterial({
            color: CONFIG.colors.champagneGold,
            metalness: 0.92,
            roughness: 0.14,
            envMapIntensity: 1.8,
            emissive: 0x332400,
            emissiveIntensity: 0.2,
        }),
        silver: new THREE.MeshStandardMaterial({
            color: 0xeef2f6,
            metalness: 0.9,
            roughness: 0.16,
            envMapIntensity: 1.7,
            emissive: 0x1a202c,
            emissiveIntensity: 0.15,
        }),
        red: new THREE.MeshPhysicalMaterial({
            color: 0xb81424,
            metalness: 0.35,
            roughness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.1,
            emissive: 0x260004,
        }),
        giftRed: new THREE.MeshStandardMaterial({
            color: 0xa31621,
            metalness: 0.25,
            roughness: 0.35,
            emissive: 0x1c0003,
        }),
        cane: new THREE.MeshStandardMaterial({
            map: createCaneTexture(),
            roughness: 0.35,
        }),
    };

    const kinds = [
        { type: 'GOLD_SPHERE',   geo: geo.sphere, mat: mat.gold,    weight: 0.34 },
        { type: 'RED',           geo: geo.sphere, mat: mat.red,     weight: 0.26 },
        { type: 'SILVER_SPHERE', geo: geo.sphere, mat: mat.silver,  weight: 0.16 },
        { type: 'GOLD_BOX',      geo: geo.box,    mat: mat.gold,    weight: 0.11 },
        { type: 'RED_BOX',       geo: geo.box,    mat: mat.giftRed, weight: 0.08 },
        { type: 'CANE',          geo: geo.cane,   mat: mat.cane,    weight: 0.05 },
    ];

    const assignments = rollKinds(kinds, CONFIG.particles.count);

    kinds.forEach((kind, k) => {
        const total = assignments[k];
        if (!total) return;

        const instanced = makeInstancedMesh(kind.geo, kind.mat, total);

        for (let i = 0; i < total; i++) {
            const holder = new THREE.Object3D();
            holder.scale.setScalar(0.38 + Math.random() * 0.45);
            holder.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            particleSystem.push(new Particle(holder, kind.type, false, { mesh: instanced, index: i }));
        }
    });

    trunk = createTrunk();
    mainGroup.add(trunk);

    garland = createGarland();
    mainGroup.add(garland);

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

function makeInstancedMesh(geometry, material, count) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mainGroup.add(mesh);
    return registerInstancedMesh(mesh);
}

function createTrunk() {
    const h = CONFIG.particles.treeHeight;
    const geometry = new THREE.CylinderGeometry(0.45, 0.95, 4.2, 12);
    const material = new THREE.MeshStandardMaterial({
        color: 0x3b2314,
        roughness: 0.95,
        metalness: 0.05,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, -h / 2 - 1.4, 0);
    return mesh;
}

function createGarland() {
    const h = CONFIG.particles.treeHeight * 0.92;
    const rBase = CONFIG.particles.treeRadius + 0.35;
    const turns = 5.5;
    const steps = 110;
    const points = [];

    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const y = t * h - h / 2;
        const r = Math.max(rBase * (1 - t * 0.94), 0.35);
        const angle = t * Math.PI * 2 * turns;
        const sag = Math.sin(t * Math.PI * turns * 2) * 0.14;
        points.push(new THREE.Vector3(Math.cos(angle) * r, y + sag, Math.sin(angle) * r));
    }

    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = new THREE.TubeGeometry(curve, 120, 0.055, 6, false);
    const material = new THREE.MeshStandardMaterial({
        color: 0xf6d365,
        metalness: 0.95,
        roughness: 0.18,
        emissive: 0x553d00,
        emissiveIntensity: 0.35,
    });
    return new THREE.Mesh(geometry, material);
}

export function updateStar(dt = 0.016, mode = 'TREE') {
    const targetScale = mode === 'TREE' ? 1 : 0.001;
    const k = damp(3.5, dt);

    if (star) {
        const baseY = CONFIG.particles.treeHeight / 2 + 1.3;
        star.position.y = baseY + Math.sin(clock.elapsedTime * 1.8) * 0.22;
        star.rotation.y += dt * 0.7;
        star.rotation.z = Math.sin(clock.elapsedTime * 1.1) * 0.08;

        const nextScale = THREE.MathUtils.lerp(star.scale.x, targetScale, k);
        star.scale.setScalar(nextScale);
        star.material.emissiveIntensity = 1.1 + 0.38 * Math.sin(clock.elapsedTime * 1.8);
    }

    if (trunk) {
        const s = THREE.MathUtils.lerp(trunk.scale.x, targetScale, k);
        trunk.scale.setScalar(s);
    }

    if (garland) {
        const s = THREE.MathUtils.lerp(garland.scale.x, targetScale, k);
        garland.scale.setScalar(s);
    }
}

function createStar() {
    const shape = new THREE.Shape();
    const points = 5;
    const outerRadius = 1.45;
    const innerRadius = 0.65;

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
        depth: 0.38,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.1,
        bevelSegments: 2,
    });
    geometry.center();

    const material = new THREE.MeshStandardMaterial({
        color: 0xffdd88,
        emissive: 0xffaa00,
        emissiveIntensity: 1.1,
        metalness: 1.0,
        roughness: 0.08,
    });

    const starMesh = new THREE.Mesh(geometry, material);
    starMesh.position.set(0, CONFIG.particles.treeHeight / 2 + 1.3, 0);

    const starLight = new THREE.PointLight(0xffe082, 3.5, 16);
    starMesh.add(starLight);

    return starMesh;
}

/** Bụi vàng lơ lửng khi bung tinh vân. */
export function createDust() {
    const count = CONFIG.particles.dustCount;
    if (!count) return;

    const geometry = new THREE.TetrahedronGeometry(0.08, 0);
    const material = new THREE.MeshBasicMaterial({ color: 0xffeebb, transparent: true, opacity: 0.72 });
    const instanced = makeInstancedMesh(geometry, material, count);

    for (let i = 0; i < count; i++) {
        const holder = new THREE.Object3D();
        holder.scale.setScalar(0.5 + Math.random());
        particleSystem.push(new Particle(holder, 'DUST', true, { mesh: instanced, index: i }));
    }
}
