/**
 * detector.js
 * ===========
 * TensorFlow.js COCO-SSD 기반 실시간 객체 탐지기.
 * 원본 main.py의 YOLOv5 탐지 루프 역할을 담당.
 *
 * COCO-SSD는 YOLOv5와 동일한 COCO 80클래스를 지원하므로
 * LABEL_TO_MOTION 매핑을 그대로 사용 가능.
 */

class ObjectDetector {
  static COCO_CLASSES = [
    'person','bicycle','car','motorcycle','airplane','bus','train','truck',
    'boat','traffic light','fire hydrant','stop sign','parking meter','bench',
    'bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe',
    'backpack','umbrella','handbag','tie','suitcase','frisbee','skis','snowboard',
    'sports ball','kite','baseball bat','baseball glove','skateboard','surfboard',
    'tennis racket','bottle','wine glass','cup','fork','knife','spoon','bowl',
    'banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza',
    'donut','cake','chair','couch','potted plant','bed','dining table','toilet',
    'tv','laptop','mouse','remote','keyboard','cell phone','microwave','oven',
    'toaster','sink','refrigerator','book','clock','vase','scissors','teddy bear',
    'hair drier','toothbrush'
  ];

  // 클래스별 색상 (HSL 기반)
  static _classColors = new Map();

  constructor() {
    this._model    = null;
    this._video    = null;
    this._canvas   = null;
    this._ctx      = null;
    this._running  = false;
    this._rafId    = null;
    this._stream   = null;

    this.confThreshold = 0.60;

    /** 탐지 결과 콜백: (detections: Array<{class, score, bbox}>) => void */
    this.onDetections = null;
    /** 모델 로드 상태 콜백: (loaded: boolean, error?: string) => void */
    this.onModelStatus = null;
    /** 로그 콜백 */
    this.onLog = null;
  }

  // ── 초기화 ──────────────────────────────────────────────
  async loadModel() {
    this._log('COCO-SSD 모델 로드 중...', 'info');
    try {
      this._model = await cocoSsd.load({ base: 'mobilenet_v2' });
      this._log('✅ COCO-SSD 모델 로드 완료!', 'action');
      this.onModelStatus?.(true);
      return true;
    } catch (err) {
      this._log(`❌ 모델 로드 실패: ${err.message}`, 'error');
      this.onModelStatus?.(false, err.message);
      return false;
    }
  }

  /**
   * 카메라 스트림 시작
   * @param {HTMLVideoElement} videoEl
   * @param {HTMLCanvasElement} canvasEl
   * @param {number} deviceId  선택적 카메라 deviceId
   */
  async startCamera(videoEl, canvasEl, deviceId = null) {
    if (this._running) await this.stopCamera();

    this._video  = videoEl;
    this._canvas = canvasEl;
    this._ctx    = canvasEl.getContext('2d');

    const constraints = {
      video: {
        facingMode: 'environment',
        width:  { ideal: 1280 },
        height: { ideal: 720  },
      }
    };
    if (deviceId) {
      constraints.video = { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } };
    }

    try {
      this._stream = await navigator.mediaDevices.getUserMedia(constraints);
      videoEl.srcObject = this._stream;
      await new Promise((res) => { videoEl.onloadedmetadata = res; });
      await videoEl.play();

      this._running = true;
      this._loop();
      this._log('카메라 활성화 완료.', 'info');
      return true;
    } catch (err) {
      this._log(`카메라 오류: ${err.message}`, 'error');
      return false;
    }
  }

  async stopCamera() {
    this._running = false;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._stream) {
      this._stream.getTracks().forEach(t => t.stop());
      this._stream = null;
    }
    if (this._video) {
      this._video.srcObject = null;
    }
    if (this._ctx && this._canvas) {
      this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
    }
    this._log('카메라 중지.', 'info');
  }

  /** 연결된 카메라 목록 조회 */
  static async getDevices() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'videoinput');
  }

  // ── 루프 ──────────────────────────────────────────────
  _loop() {
    if (!this._running) return;

    this._rafId = requestAnimationFrame(async () => {
      await this._processFrame();
      this._loop();
    });
  }

  /**
   * video의 object-fit:contain 기준 실제 렌더 영역을 계산해
   * canvas의 style(left/top/width/height)을 정확히 맞춘다.
   * 이렇게 해야 COCO-SSD가 반환하는 bbox(원본 비율 기준 좌표)와
   * 캔버스 그리기 좌표가 1:1 대응된다.
   */
  _fitCanvasToVideo() {
    const video  = this._video;
    const canvas = this._canvas;
    if (!video || !canvas) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;

    // 컨테이너(부모) 크기
    const cw = video.clientWidth;
    const ch = video.clientHeight;

    // object-fit: contain → 비율 유지하며 컨테이너 안에 맞춤
    const scale  = Math.min(cw / vw, ch / vh);
    const rw     = vw * scale;   // 실제 렌더 너비(px)
    const rh     = vh * scale;   // 실제 렌더 높이(px)
    const left   = (cw - rw) / 2;
    const top    = (ch - rh) / 2;

    canvas.style.left   = `${left}px`;
    canvas.style.top    = `${top}px`;
    canvas.style.width  = `${rw}px`;
    canvas.style.height = `${rh}px`;

    // 내부 해상도 = 원본 video 해상도 (좌표계를 원본과 동일하게)
    if (canvas.width !== vw || canvas.height !== vh) {
      canvas.width  = vw;
      canvas.height = vh;
    }
  }

  async _processFrame() {
    if (!this._model || !this._video || this._video.readyState < 2) return;

    const video  = this._video;
    const canvas = this._canvas;
    const ctx    = this._ctx;

    // ── 캔버스 위치/크기를 video의 실제 렌더 영역에 정확히 맞춤 ──
    this._fitCanvasToVideo();

    // 추론 — video 엘리먼트 직접 전달 (COCO-SSD가 원본 해상도 기준 bbox 반환)
    let detections = [];
    try {
      detections = await this._model.detect(video);
    } catch (_) {
      return;
    }

    // 신뢰도 필터
    const filtered = detections.filter(d => d.score >= this.confThreshold);

    // 캔버스 클리어
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 박스 그리기
    for (const det of filtered) {
      this._drawBox(ctx, det);
    }

    // 콜백
    this.onDetections?.(filtered);
  }

  _drawBox(ctx, det) {
    const [x, y, bw, bh] = det.bbox;
    const label = det.class;
    const score = det.score;
    const { r, g, b } = this._getColorRGB(label);

    ctx.save();

    // ── 반투명 채움 (globalAlpha 사용 → hsl() 뒤에 hex 붙이는 버그 제거) ──
    ctx.globalAlpha = 0.15;
    ctx.fillStyle   = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, bw, bh);
    ctx.globalAlpha = 1.0;

    // ── 테두리 ──
    ctx.strokeStyle = `rgb(${r},${g},${b})`;
    ctx.lineWidth   = 2.5;
    ctx.shadowColor = `rgb(${r},${g},${b})`;
    ctx.shadowBlur  = 10;
    ctx.strokeRect(x, y, bw, bh);
    ctx.shadowBlur  = 0;

    // ── 레이블 텍스트 ──
    const text   = `${label}  ${(score * 100).toFixed(1)}%`;
    ctx.font     = 'bold 13px "Share Tech Mono", monospace';
    const tw     = ctx.measureText(text).width + 12;
    const th     = 20;
    // 박스 위/아래 중 공간 있는 쪽에 배치
    const labelY = y >= th + 4 ? y - th - 2 : y + bh + 2;

    // 레이블 배경
    ctx.globalAlpha = 0.82;
    ctx.fillStyle   = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, labelY, tw, th);
    ctx.globalAlpha = 1.0;

    // 레이블 텍스트
    ctx.fillStyle = '#000000';
    ctx.shadowBlur = 0;
    ctx.fillText(text, x + 6, labelY + th - 5);

    ctx.restore();
  }

  /** label → {r,g,b} 숫자 객체 반환 (hsl → rgb 변환 포함) */
  _getColorRGB(label) {
    if (!ObjectDetector._classColors.has(label)) {
      const idx = ObjectDetector.COCO_CLASSES.indexOf(label);
      const hue = idx >= 0 ? (idx * 137.5) % 360 : (label.charCodeAt(0) * 47) % 360;
      // hsl → rgb (순수 JS 계산)
      const rgb = ObjectDetector._hslToRgb(hue / 360, 0.85, 0.55);
      ObjectDetector._classColors.set(label, rgb);
    }
    return ObjectDetector._classColors.get(label);
  }

  /** hsl(0~1) → {r,g,b 0~255} */
  static _hslToRgb(h, s, l) {
    let r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1/3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1/3);
    }
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
  }

  _log(msg, level = 'info') {
    this.onLog?.(msg, level);
  }
}
