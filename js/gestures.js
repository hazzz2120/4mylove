/**
 * Nhận diện cử chỉ tay bằng MediaPipe.
 *
 * Thiết kế theo hướng bổ trợ & tối ưu di động:
 * - Chỉ tải MediaPipe khi bật tính năng cử chỉ (tránh tốn băng thông & GPU trên điện thoại).
 * - Có thể bật/tắt camera bất kỳ lúc nào; khi tắt sẽ dừng hẳn MediaStream và vòng lặp rAF.
 * - Tự động dùng camera trước (facingMode: 'user') và độ phân giải gọn nhẹ trên điện thoại.
 */
import * as THREE from 'three';
import { CONFIG, STATE, isTouchDevice, setMode } from './config.js';
import { pickNearestPhoto, getPhotoMeshes } from './photos.js';
import { pickPinchTarget } from './letter.js';
import {
    setStatus,
    setDebug,
    openLetterModal,
    isLetterModalOpen,
    updateHandCursor,
    hideHandCursor,
} from './ui.js';

const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm';
const MODEL_PATH =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MODE_LABEL = {
    TREE: '✊ Nắm tay · Cây thông',
    SCATTER: '🖐️ Xòe tay · Tinh vân',
    FOCUS: '🤏 Chụm ngón · Xem ảnh',
};

const ERROR_LIMIT = 30;

let visionModule = null;
let handLandmarker = null;
let landmarkerPromise = null;
let video = null;
let overlayCanvas = null;
let overlayCtx = null;
let drawingUtils = null;
let mediaStream = null;
let rafId = 0;

let active = false;
let loading = false;
let gestureSessionId = 0;
let lastVideoTime = -1;
let lastDetectTime = 0;
let consecutiveErrors = 0;
let prevHand = null;
let smoothHand = { x: 0, y: 0 };
let smoothPinch = { x: 0.5, y: 0.5 };

const stateListeners = new Set();

export function onGestureStateChange(listener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
}

function emitState(status, message = '') {
    for (const fn of stateListeners) fn({ status, active, loading, message });
}

export function isGesturesActive() {
    return active;
}

export function isGesturesLoading() {
    return loading;
}

async function ensureLandmarker() {
    if (handLandmarker) return handLandmarker;
    if (landmarkerPromise) return landmarkerPromise;

    landmarkerPromise = (async () => {
        try {
            if (!visionModule) {
                visionModule = await import('@mediapipe/tasks-vision');
            }
            const { FilesetResolver, HandLandmarker } = visionModule;
            const vision = await FilesetResolver.forVisionTasks(WASM_PATH);

            try {
                handLandmarker = await HandLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
                    runningMode: 'VIDEO',
                    numHands: 1,
                });
            } catch (gpuErr) {
                console.warn('[tree] GPU delegate không khả dụng, chuyển sang CPU delegate', gpuErr);
                handLandmarker = await HandLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' },
                    runningMode: 'VIDEO',
                    numHands: 1,
                });
            }

            return handLandmarker;
        } catch (err) {
            landmarkerPromise = null;
            throw err;
        }
    })();

    return landmarkerPromise;
}

/** @returns {Promise<boolean>} Khởi tạo & bật nhận diện cử chỉ thành công hay không */
export async function startGestures({ silent = false } = {}) {
    if (active) return true;
    if (loading) return false;

    video = document.getElementById('webcam');
    overlayCanvas = document.getElementById('webcam-overlay');

    if (!navigator.mediaDevices?.getUserMedia) {
        hideWebcamUI('Trình duyệt không hỗ trợ camera');
        emitState('error', 'Trình duyệt không hỗ trợ camera · Kéo/vuốt để xoay và chạm ảnh');
        return false;
    }

    const session = ++gestureSessionId;
    loading = true;
    setStatus('Đang mở camera…');
    emitState('loading', 'Đang mở camera…');

    // Gọi getUserMedia ngay lập tức trong user gesture (bấm "Bắt Đầu") để iOS Safari / Android Chrome cho phép camera & video.play()
    const touch = isTouchDevice();
    const constraints = {
        video: touch
            ? { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 20, max: 24 } }
            : { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: false,
    };

    let stream = null;
    try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
        if (session !== gestureSessionId) return false;
        console.warn('[tree] Không thể truy cập camera', err);
        loading = false;
        hideWebcamUI('Không có quyền camera');
        emitState('error', 'Không thể mở camera · Kéo/vuốt để xoay và chạm ảnh');
        return false;
    }

    if (session !== gestureSessionId) {
        stopStreamTracks(stream);
        return false;
    }

    releaseStream();
    mediaStream = stream;
    for (const track of mediaStream.getTracks()) {
        track.addEventListener('ended', handleExternalTrackEnded);
    }

    if (!silent) setWebcamVisible(true);
    setStatus('Đang tải mô hình cử chỉ…');

    video.srcObject = mediaStream;
    try {
        await video.play();
    } catch {
        // Một số trình duyệt tự play nhờ autoplay + muted
    }

    if (session !== gestureSessionId) {
        releaseStream();
        if (video) {
            video.pause();
            video.srcObject = null;
        }
        return false;
    }

    try {
        await ensureLandmarker();
    } catch (err) {
        if (session !== gestureSessionId) return false;
        console.warn('[tree] Không tải được mô hình cử chỉ, chuyển sang điều khiển chạm/chuột', err);
        releaseStream();
        if (video) {
            video.pause();
            video.srcObject = null;
        }
        loading = false;
        hideWebcamUI('Không tải được AI');
        emitState('error', 'Không tải được AI · Kéo/vuốt để xoay và chạm ảnh');
        return false;
    }

    if (session !== gestureSessionId) {
        releaseStream();
        if (video) {
            video.pause();
            video.srcObject = null;
        }
        return false;
    }

    loading = false;
    active = true;
    lastVideoTime = -1;
    lastDetectTime = 0;
    consecutiveErrors = 0;
    prevHand = null;

    setWebcamVisible(true);
    setStatus('Camera đã bật · Đưa tay lên');
    emitState('active', 'Camera cử chỉ đã bật');

    scheduleDetect();
    return true;
}

export function stopGestures({ silent = false } = {}) {
    if (!active && !loading && !mediaStream) return;

    gestureSessionId += 1;
    loading = false;
    active = false;
    cancelAnimationFrame(rafId);
    rafId = 0;

    releaseStream();

    if (video) {
        video.pause();
        video.srcObject = null;
    }
    if (overlayCtx && overlayCanvas) {
        overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    }

    STATE.hand.detected = false;
    prevHand = null;
    smoothPinch = { x: 0.5, y: 0.5 };
    hideHandCursor();
    hideWebcamUI('');
    setDebug('—');
    emitState('idle', silent ? '' : 'Đã tắt camera cử chỉ');
}

export function toggleGestures() {
    if (active || loading) {
        stopGestures();
        return Promise.resolve(false);
    }
    return startGestures();
}

/** Giữ tương thích với hàm khởi tạo cũ. */
export const initGestures = startGestures;

function handleExternalTrackEnded() {
    if (!active && !loading) return;
    stopGestures({ silent: true });
    emitState('idle', 'Camera đã ngừng hoạt động');
}

function stopStreamTracks(stream) {
    if (!stream) return;
    for (const track of stream.getTracks()) {
        track.removeEventListener('ended', handleExternalTrackEnded);
        track.stop();
    }
}

function releaseStream() {
    if (!mediaStream) return;
    stopStreamTracks(mediaStream);
    mediaStream = null;
}

function setWebcamVisible(visible) {
    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.hidden = !visible;
    document.body?.classList?.toggle('camera-active', visible);
}

function hideWebcamUI(message) {
    setWebcamVisible(false);
    if (message) setStatus(message);
}

function scheduleDetect() {
    cancelAnimationFrame(rafId);
    if (!active) return;
    rafId = requestAnimationFrame(predictWebcam);
}

document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) {
        cancelAnimationFrame(rafId);
        rafId = 0;
    } else {
        lastDetectTime = 0;
        scheduleDetect();
    }
});

function predictWebcam() {
    if (!active || document.hidden) return;
    rafId = requestAnimationFrame(predictWebcam);

    const intervalMs = isTouchDevice() ? 66 : 42;
    const now = performance.now();
    if (
        !handLandmarker ||
        !video ||
        video.readyState < 2 ||
        video.currentTime === lastVideoTime ||
        now - lastDetectTime < intervalMs
    ) {
        return;
    }
    lastVideoTime = video.currentTime;
    lastDetectTime = now;

    try {
        processGestures(handLandmarker.detectForVideo(video, now));
    } catch (err) {
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn(`[tree] Nhận diện cử chỉ lỗi liên tiếp ${ERROR_LIMIT} khung hình`, err);
            setStatus('Lỗi nhận diện · Dùng chạm/vuốt');
        }
        return;
    }

    consecutiveErrors = 0;
}

function drawHandDebug(landmarks) {
    if (!overlayCanvas || !video?.videoWidth || !visionModule) return;
    if (!overlayCtx) {
        overlayCtx = overlayCanvas.getContext('2d');
        if (!overlayCtx) return;
    }

    const showDebug = document.body.classList.contains('debug-visible');
    if (!showDebug || !landmarks?.length) {
        if (overlayCanvas.width && overlayCanvas.height) {
            overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
        }
        return;
    }

    if (overlayCanvas.width !== video.videoWidth || overlayCanvas.height !== video.videoHeight) {
        overlayCanvas.width = video.videoWidth;
        overlayCanvas.height = video.videoHeight;
        drawingUtils = null;
    }
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const { DrawingUtils, HandLandmarker } = visionModule;
    if (!drawingUtils) drawingUtils = new DrawingUtils(overlayCtx);

    for (const lm of landmarks) {
        drawingUtils.drawConnectors(lm, HandLandmarker.HAND_CONNECTIONS, { color: '#FFD700', lineWidth: 2 });
        drawingUtils.drawLandmarks(lm, { color: '#FF3333', lineWidth: 1, radius: 2 });
    }
}

function processGestures(result) {
    drawHandDebug(result.landmarks);

    if (isLetterModalOpen()) {
        hideHandCursor();
        setStatus('💌 Đang mở bức thư');
        return;
    }

    if (!result.landmarks?.length) {
        STATE.hand.detected = false;
        prevHand = null;
        smoothPinch = { x: 0.5, y: 0.5 };
        hideHandCursor();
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
        smoothPinch = { x: 0.5, y: 0.5 };
        hideHandCursor();
        return;
    }

    STATE.hand.detected = true;

    // Camera trước phản chiếu: tay sang trái -> rawX giảm, tay sang phải -> rawX tăng
    const rawX = (0.5 - middleMCP.x) * 2;
    const rawY = (middleMCP.y - 0.5) * 2;
    const pinchX = (lm[4].x + lm[8].x) * 0.5;
    const pinchY = (lm[4].y + lm[8].y) * 0.5;

    if (!prevHand) {
        smoothHand.x = rawX;
        smoothHand.y = rawY;
        smoothPinch.x = pinchX;
        smoothPinch.y = pinchY;
        prevHand = { x: rawX, y: rawY };
    } else {
        const alpha = 0.35;
        smoothHand.x += (rawX - smoothHand.x) * alpha;
        smoothHand.y += (rawY - smoothHand.y) * alpha;
        smoothPinch.x += (pinchX - smoothPinch.x) * alpha;
        smoothPinch.y += (pinchY - smoothPinch.y) * alpha;

        if (STATE.mode !== 'FOCUS') {
            const dx = smoothHand.x - prevHand.x;
            const dy = smoothHand.y - prevHand.y;

            if (Math.abs(dx) > 0.002) {
                STATE.targetRotation.y += dx * 4.2;
            }
            if (Math.abs(dy) > 0.002) {
                // MediaPipe y increases downward, so subtract dy to move the tree up when hand moves up
                STATE.targetRotation.x = THREE.MathUtils.clamp(
                    STATE.targetRotation.x - dy * 2.4,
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
    const isPinching = pinchRatio < g.pinchRatio;

    const screenX = THREE.MathUtils.clamp(1 - smoothPinch.x, 0, 1);
    const screenY = THREE.MathUtils.clamp(smoothPinch.y, 0, 1);
    const ndcX = screenX * 2 - 1;
    const ndcY = 1 - screenY * 2;

    let hit = null;
    if (STATE.mode !== 'FOCUS') {
        hit = pickPinchTarget(ndcX, ndcY, getPhotoMeshes());
        updateHandCursor({
            visible: true,
            x: screenX,
            y: screenY,
            targetType: hit.type,
            pinching: isPinching,
        });
    } else {
        hideHandCursor();
    }

    if (extensionRatio < g.fistExtensionRatio) {
        setMode('TREE');
    } else if (isPinching) {
        if (STATE.mode !== 'FOCUS') {
            if (hit?.type === 'LETTER') {
                hideHandCursor();
                openLetterModal();
                setStatus('💌 Chụm ngón · Mở bức thư');
                return;
            }
            const target = hit?.type === 'PHOTO' && hit.target ? hit.target : pickNearestPhoto();
            if (target) {
                hideHandCursor();
                setMode('FOCUS', target);
            }
        }
    } else if (extensionRatio > g.openExtensionRatio) {
        setMode('SCATTER');
    }

    if (STATE.mode === 'FOCUS') {
        hideHandCursor();
    }

    if (!isPinching && STATE.mode !== 'FOCUS' && hit?.type === 'LETTER') {
        setStatus('💌 Đang chỉ vào bức thư · Chụm tay để mở');
    } else {
        setStatus(MODE_LABEL[STATE.mode] ?? STATE.mode);
    }
}
