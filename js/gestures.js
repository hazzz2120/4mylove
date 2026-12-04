/**
 * Nhận diện cử chỉ tay bằng MediaPipe.
 *
 * Thiết kế theo hướng bổ trợ: nếu không có camera, người dùng từ chối quyền,
 * hoặc CDN lỗi, cảnh 3D vẫn chạy mượt với thao tác kéo/vuốt và phím tắt.
 */
import * as THREE from 'three';
import { FilesetResolver, HandLandmarker, DrawingUtils } from '@mediapipe/tasks-vision';
import { CONFIG, STATE } from './config.js';
import { particleSystem } from './particle.js';
import { setStatus, setDebug } from './ui.js';

const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm';
const MODEL_PATH =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MODE_LABEL = {
    TREE: 'Nắm tay · Tụ thành cây',
    SCATTER: 'Xòe tay · Bung tinh vân',
    FOCUS: 'Chụm ngón · Xem ảnh',
};

const ERROR_LIMIT = 30;
const DETECT_INTERVAL_MS = 42; // ~24 FPS nhận diện tay để giữ khung hình 3D 60 FPS mượt mà

let handLandmarker = null;
let video = null;
let overlayCanvas = null;
let lastVideoTime = -1;
let lastDetectTime = 0;
let consecutiveErrors = 0;
let prevHand = null;
let smoothHand = { x: 0, y: 0 };

/** @returns {Promise<boolean>} Khởi tạo nhận diện cử chỉ thành công hay không */
export async function initGestures() {
    video = document.getElementById('webcam');
    overlayCanvas = document.getElementById('webcam-overlay');

    try {
        const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numHands: 1,
        });
    } catch (err) {
        console.warn('[tree] Không tải được mô hình cử chỉ, chuyển sang điều khiển chuột', err);
        disableWebcamUI('Không tải được AI · Kéo hoặc vuốt để xoay');
        return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        disableWebcamUI('Trình duyệt không hỗ trợ camera · Kéo hoặc vuốt để xoay');
        return false;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        });
        video.srcObject = stream;
        video.addEventListener('loadeddata', predictWebcam, { once: true });
        setStatus('Camera đã bật · Đưa tay lên để xoay cây');
        return true;
    } catch (err) {
        console.warn('[tree] Không thể truy cập camera', err);
        disableWebcamUI('Không có camera · Kéo hoặc vuốt để xoay');
        return false;
    }
}

function disableWebcamUI(message) {
    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.style.display = 'none';
    setStatus(message);
}

function predictWebcam() {
    requestAnimationFrame(predictWebcam);

    const now = performance.now();
    if (!handLandmarker || video.currentTime === lastVideoTime || now - lastDetectTime < DETECT_INTERVAL_MS) {
        return;
    }
    lastVideoTime = video.currentTime;
    lastDetectTime = now;

    try {
        processGestures(handLandmarker.detectForVideo(video, now));
    } catch (err) {
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn(`[tree] Nhận diện cử chỉ lỗi liên tiếp ${ERROR_LIMIT} khung hình`, err);
            setStatus('Lỗi nhận diện cử chỉ · Kéo hoặc vuốt để xoay');
        }
        return;
    }

    consecutiveErrors = 0;
}

function drawHandDebug(landmarks) {
    if (!overlayCanvas || !video?.videoWidth) return;
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    const showDebug = document.body.classList.contains('debug-visible');
    if (!showDebug || !landmarks?.length) {
        ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
        return;
    }

    if (overlayCanvas.width !== video.videoWidth || overlayCanvas.height !== video.videoHeight) {
        overlayCanvas.width = video.videoWidth;
        overlayCanvas.height = video.videoHeight;
    }
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const drawingUtils = new DrawingUtils(ctx);
    for (const lm of landmarks) {
        drawingUtils.drawConnectors(lm, HandLandmarker.HAND_CONNECTIONS, { color: '#FFD700', lineWidth: 2 });
        drawingUtils.drawLandmarks(lm, { color: '#FF3333', lineWidth: 1, radius: 2 });
    }
}

function processGestures(result) {
    drawHandDebug(result.landmarks);

    if (!result.landmarks?.length) {
        STATE.hand.detected = false;
        prevHand = null;
        setStatus('Chưa thấy bàn tay');
        setDebug('—');
        return;
    }

    const lm = result.landmarks[0];
    const wrist = lm[0];
    const middleMCP = lm[9];

    const handSize = Math.hypot(middleMCP.x - wrist.x, middleMCP.y - wrist.y);
    if (handSize < CONFIG.gestures.minHandSize) {
        STATE.hand.detected = false;
        prevHand = null;
        return;
    }

    STATE.hand.detected = true;

    // Tọa độ gương: sang phải -> +x, sang trái -> -x, xuống dưới -> +y, lên trên -> -y
    const rawX = -(middleMCP.x - 0.5) * 2;
    const rawY = (middleMCP.y - 0.5) * 2;

    if (!prevHand) {
        smoothHand.x = rawX;
        smoothHand.y = rawY;
        prevHand = { x: rawX, y: rawY };
    } else {
        const alpha = 0.35;
        smoothHand.x += (rawX - smoothHand.x) * alpha;
        smoothHand.y += (rawY - smoothHand.y) * alpha;

        if (STATE.mode !== 'FOCUS') {
            const dx = smoothHand.x - prevHand.x;
            const dy = smoothHand.y - prevHand.y;

            if (Math.abs(dx) > 0.002) {
                STATE.targetRotation.y += dx * 4.2;
            }
            if (Math.abs(dy) > 0.002) {
                STATE.targetRotation.x = THREE.MathUtils.clamp(
                    STATE.targetRotation.x + dy * 2.4,
                    -0.75,
                    0.75
                );
            }

            // Đưa tay sát mép trái/phải để xoay liên tục theo hướng đó
            if (Math.abs(smoothHand.x) > 0.58) {
                STATE.targetRotation.y += Math.sign(smoothHand.x) * (Math.abs(smoothHand.x) - 0.58) * 0.08;
            }
        }

        prevHand.x = smoothHand.x;
        prevHand.y = smoothHand.y;
    }

    STATE.hand.x = smoothHand.x;
    STATE.hand.y = smoothHand.y;

    const tips = [lm[8], lm[12], lm[16], lm[20]];
    const avgTipDist =
        tips.reduce((sum, t) => sum + Math.hypot(t.x - wrist.x, t.y - wrist.y), 0) / tips.length;

    const extensionRatio = avgTipDist / handSize;
    const pinchRatio = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;

    setDebug(
        `size ${handSize.toFixed(3)} · ext ${extensionRatio.toFixed(2)} · pinch ${pinchRatio.toFixed(2)}`
    );

    const g = CONFIG.gestures;

    if (extensionRatio < g.fistExtensionRatio) {
        STATE.mode = 'TREE';
        STATE.focusTarget = null;
    } else if (pinchRatio < g.pinchRatio) {
        if (STATE.mode !== 'FOCUS') {
            STATE.mode = 'FOCUS';
            const photos = particleSystem.filter((p) => p.type === 'PHOTO');
            STATE.focusTarget = photos.length
                ? photos[Math.floor(Math.random() * photos.length)].mesh
                : null;
        }
    } else if (extensionRatio > g.openExtensionRatio) {
        STATE.mode = 'SCATTER';
        STATE.focusTarget = null;
    }

    setStatus(MODE_LABEL[STATE.mode] ?? STATE.mode);
}
