/**
 * app.js
 * ======
 * 전체 통합 진입점.
 * 원본 main.py 의 setup_all() + main() 루프에 해당.
 *
 * 흐름:
 *   1. 모델 로드 (COCO-SSD)
 *   2. 카메라 열기
 *   3. 매 프레임 탐지 → LABEL_TO_MOTION 매핑 → MotionSequencer.trigger()
 *   4. MotionSequencer.update() → 자동 복귀 패킷
 *   5. 시리얼 포트 연결/해제 처리
 *   6. 수동 컨트롤 버튼 처리
 */

// ═══════════════════════════════════════════════
// DEFAULTS
// ═══════════════════════════════════════════════
const DEFAULT_LABEL_TO_MOTION = {
  'person':     19,
  'bottle':     18,
  'cell phone': 20,
};

const DEFAULT_CONFIG = {
  confThreshold:  0.60,
  returnMotion:   1,
  actionHoldSec:  7,
  returnHoldSec:  3,
  baudrate:       115200,
};

// ═══════════════════════════════════════════════
// MODULE INSTANCES
// ═══════════════════════════════════════════════
const serialCtrl  = new WebSerialController();
const detector    = new ObjectDetector();

let sequencer     = null;   // 설정 로드 후 생성
let cameraRunning = false;
let prevTopLabel  = '';

// ═══════════════════════════════════════════════
// SEND MOTION (패킷 빌드 + 시리얼 전송)
// ═══════════════════════════════════════════════
async function sendMotion(motionIndex) {
  let pkt;
  try {
    pkt = PacketBuilder.build(motionIndex);
  } catch (err) {
    log(`패킷 오류: ${err.message}`, 'error');
    return;
  }

  const hexStr = PacketBuilder.toHexString(pkt);
  log(`📦 패킷 전송 → 모션 ${motionIndex}  [${hexStr}]`, 'packet');

  PacketInspector.update(pkt);

  if (serialCtrl.isConnected) {
    const ok = await serialCtrl.send(pkt);
    if (ok) {
      log(`✅ 모션 ${motionIndex}번 전송 성공`, 'serial');
    }
  } else {
    log(`⚠️ 시리얼 미연결 — 패킷은 로컬 로그에만 기록됨`, 'warn');
  }
}

// ═══════════════════════════════════════════════
// SEQUENCER FACTORY
// ═══════════════════════════════════════════════
function createSequencer() {
  const opts = readSettings();
  const seq = new MotionSequencer(
    (idx) => sendMotion(idx),
    {
      returnMotion:  opts.returnMotion,
      actionHoldSec: opts.actionHoldSec,
      returnHoldSec: opts.returnHoldSec,
    }
  );

  seq.onStateChange = (state) => {
    StateMachineDisplay.update(state, seq.progressRatio, seq.timeLeft, seq.statusMessage);
  };

  seq.onTrigger = (motionIndex) => {
    log(`🎬 모션 트리거: ${motionIndex}번 (${seq.actionHoldSec}초 유지)`, 'action');
    Toast.show(`모션 ${motionIndex}번 실행 중`, 'success');
  };

  seq.onReturn = () => {
    log(`🔄 복귀 모션 ${seq.returnMotion}번 전송`, 'info');
  };

  seq.onIdle = () => {
    log('👁️ IDLE — 재감지 대기 중', 'info');
    prevTopLabel = '';
  };

  return seq;
}

function readSettings() {
  return {
    confThreshold:  parseFloat(document.getElementById('conf-slider')?.value ?? 60) / 100,
    returnMotion:   parseInt(document.getElementById('input-return-motion')?.value) || 1,
    actionHoldSec:  parseFloat(document.getElementById('input-action-hold')?.value) || 7,
    returnHoldSec:  parseFloat(document.getElementById('input-return-hold')?.value) || 3,
    baudrate:       parseInt(document.getElementById('select-baudrate')?.value) || 115200,
  };
}

// ═══════════════════════════════════════════════
// MAIN SEQUENCER UPDATE LOOP (60Hz)
// ═══════════════════════════════════════════════
function startSequencerLoop() {
  function loop() {
    if (sequencer) {
      sequencer.update();
      StateMachineDisplay.update(
        sequencer.state,
        sequencer.progressRatio,
        sequencer.timeLeft,
        sequencer.statusMessage
      );
      HUD.setState(sequencer.statusMessage);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

// ═══════════════════════════════════════════════
// DETECTION CALLBACK (YOLOv5 역할)
// ═══════════════════════════════════════════════
function onDetections(detections) {
  const mapping = MappingEditor.getMapping();
  const confTh  = parseFloat(document.getElementById('conf-slider')?.value ?? 60) / 100;
  detector.confThreshold = confTh;

  // top detection 중 매핑된 것 찾기
  let topLabel = '', topConf = 0;
  for (const det of detections) {
    if (det.class in mapping && det.score > topConf) {
      topLabel = det.class;
      topConf  = det.score;
    }
  }

  // HUD 업데이트
  HUD.setTopLabel(topLabel, topConf);

  // 매핑 하이라이트
  if (topLabel) {
    MappingEditor.highlightLabel(topLabel);
  } else {
    MappingEditor.clearHighlight();
  }

  // 시퀀서 트리거
  if (
    sequencer &&
    !sequencer.isBusy &&
    topLabel &&
    topConf >= confTh &&
    topLabel !== prevTopLabel
  ) {
    const motionId = mapping[topLabel];
    log(`🔍 '${topLabel}' 감지 (${(topConf*100).toFixed(1)}%) → 모션 ${motionId}번`, 'detect');
    sequencer.trigger(motionId);
    prevTopLabel = topLabel;
  }

  // IDLE 복귀 시 재감지 허용
  if (sequencer && !sequencer.isBusy) {
    prevTopLabel = '';
  }
}

// ═══════════════════════════════════════════════
// LOG HELPER
// ═══════════════════════════════════════════════
function log(msg, level = 'info') {
  LogPanel.append(msg, level);
  console.log(`[${level}] ${msg}`);
}

// ═══════════════════════════════════════════════
// CAMERA DEVICE LIST
// ═══════════════════════════════════════════════
async function populateCameraList() {
  const select = document.getElementById('select-camera');
  try {
    const devices = await ObjectDetector.getDevices();
    select.innerHTML = '';
    if (devices.length === 0) {
      select.innerHTML = '<option value="">카메라 없음</option>';
      return;
    }
    devices.forEach((d, i) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `카메라 ${i + 1}`;
      select.appendChild(opt);
    });
  } catch (_) {
    select.innerHTML = '<option value="">목록 없음</option>';
  }
}

// ═══════════════════════════════════════════════
// DOM INIT
// ═══════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {

  // ── UI 요소 초기화 ──
  LogPanel.init(document.getElementById('log-output'));
  HUD.init();
  StateMachineDisplay.init();
  PacketInspector.init();
  Toast.init();
  SerialBadge.init();
  ModelBadge.init();

  // ── 매핑 에디터 초기화 ──
  MappingEditor.init(document.getElementById('mapping-list'), DEFAULT_LABEL_TO_MOTION);
  MappingEditor.onChange = () => {
    HUD.setMapping(MappingEditor.getMapping());
  };
  HUD.setMapping(MappingEditor.getMapping());

  // ── datalist for COCO classes ──
  const dl = document.createElement('datalist');
  dl.id = 'coco-classes-list';
  ObjectDetector.COCO_CLASSES.forEach(cls => {
    const opt = document.createElement('option');
    opt.value = cls;
    dl.appendChild(opt);
  });
  document.body.appendChild(dl);

  // ── 설정값 기본 반영 ──
  document.getElementById('input-return-motion').value = DEFAULT_CONFIG.returnMotion;
  document.getElementById('input-action-hold').value   = DEFAULT_CONFIG.actionHoldSec;
  document.getElementById('input-return-hold').value   = DEFAULT_CONFIG.returnHoldSec;

  // ── Sequencer 생성 ──
  sequencer = createSequencer();

  // 설정 변경 시 sequencer 재생성
  ['input-return-motion', 'input-action-hold', 'input-return-hold'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      if (!sequencer.isBusy) {
        sequencer = createSequencer();
        log('⚙️ 시퀀서 설정 업데이트', 'info');
      }
    });
  });

  // ── 시퀀서 루프 시작 ──
  startSequencerLoop();

  // ── 탐지 콜백 연결 ──
  detector.onDetections = onDetections;
  detector.onLog = (msg, level) => log(msg, level);

  // ── 모델 로드 ──
  ModelBadge.setLoading();
  log('🧠 COCO-SSD 모델 로드 시작...', 'info');
  const loaded = await detector.loadModel();
  if (loaded) {
    ModelBadge.setReady();
    Toast.show('모델 로드 완료!', 'success');
  } else {
    ModelBadge.setError();
    Toast.show('모델 로드 실패 — 콘솔 확인', 'error');
  }

  // ── 카메라 버튼 ──
  const btnCamera = document.getElementById('btn-camera');
  const videoEl   = document.getElementById('video');
  const canvasEl  = document.getElementById('overlay-canvas');
  const idleOvl   = document.getElementById('camera-idle-overlay');

  btnCamera.addEventListener('click', async () => {
    if (!cameraRunning) {
      log('📷 카메라 시작 요청...', 'info');
      await populateCameraList();
      const deviceId = document.getElementById('select-camera').value || null;
      const ok = await detector.startCamera(videoEl, canvasEl, deviceId);
      if (ok) {
        cameraRunning = true;
        btnCamera.innerHTML = '<i class="fas fa-stop"></i> 카메라 중지';
        btnCamera.className = 'btn btn--danger btn--sm';
        idleOvl.classList.add('hidden');
        log('✅ 카메라 활성화', 'action');
      } else {
        Toast.show('카메라를 열 수 없습니다.', 'error');
      }
    } else {
      await detector.stopCamera();
      cameraRunning = false;
      btnCamera.innerHTML = '<i class="fas fa-play"></i> 카메라 시작';
      btnCamera.className = 'btn btn--primary btn--sm';
      idleOvl.classList.remove('hidden');
      HUD.setTopLabel('', 0);
      MappingEditor.clearHighlight();
    }
  });

  // 카메라 선택 변경
  document.getElementById('select-camera').addEventListener('change', async () => {
    if (cameraRunning) {
      await detector.stopCamera();
      const deviceId = document.getElementById('select-camera').value || null;
      await detector.startCamera(videoEl, canvasEl, deviceId);
    }
  });

  // ── 신뢰도 슬라이더 ──
  const confSlider = document.getElementById('conf-slider');
  const confValue  = document.getElementById('conf-value');
  confSlider.addEventListener('input', () => {
    const v = parseFloat(confSlider.value) / 100;
    confValue.textContent = v.toFixed(2);
    detector.confThreshold = v;
  });

  // ── 시리얼 연결 ──
  const btnConnect    = document.getElementById('btn-serial-connect');
  const btnDisconnect = document.getElementById('btn-serial-disconnect');
  const serialInfo    = document.getElementById('serial-info');

  serialCtrl.onLog = (msg, level) => log(msg, level);
  serialCtrl.onStatusChange = (connected) => {
    if (connected) {
      const info = serialCtrl.portInfo;
      const label = info ? `VID:${info.usbVendorId?.toString(16)??'?'} PID:${info.usbProductId?.toString(16)??'?'}` : '연결됨';
      SerialBadge.setConnected(label);
      serialInfo.textContent = `연결됨  @  ${document.getElementById('select-baudrate').value} bps`;
      serialInfo.style.color = 'var(--clr-accent)';
      btnConnect.disabled    = true;
      btnDisconnect.disabled = false;
    } else {
      SerialBadge.setDisconnected();
      serialInfo.textContent = '연결된 포트 없음';
      serialInfo.style.color = '';
      btnConnect.disabled    = false;
      btnDisconnect.disabled = true;
    }
  };

  // Web Serial 미지원 알림
  if (!WebSerialController.isSupported) {
    document.getElementById('modal-no-serial').style.display = 'flex';
    log('⚠️ Web Serial API 미지원 브라우저 — 패킷은 로그에만 출력됩니다.', 'warn');
  }

  btnConnect.addEventListener('click', async () => {
    const baud = parseInt(document.getElementById('select-baudrate').value) || 115200;
    await serialCtrl.connect(baud);
  });

  btnDisconnect.addEventListener('click', async () => {
    await serialCtrl.disconnect();
  });

  // 모달 닫기
  document.getElementById('btn-modal-close')?.addEventListener('click', () => {
    document.getElementById('modal-no-serial').style.display = 'none';
  });

  // ── 수동 전송 ──
  document.getElementById('btn-manual-send').addEventListener('click', async () => {
    const motionNum = parseInt(document.getElementById('input-manual-motion').value);
    if (isNaN(motionNum) || motionNum < 1 || motionNum > 255) {
      Toast.show('올바른 모션 번호를 입력하세요 (1~255)', 'warn');
      return;
    }
    log(`🎮 수동 전송: 모션 ${motionNum}번`, 'action');
    await sendMotion(motionNum);
  });

  // ── 리셋 ──
  document.getElementById('btn-reset-seq').addEventListener('click', () => {
    if (sequencer) {
      sequencer.reset();
      log('🔄 시퀀서 강제 리셋 → IDLE', 'warn');
      Toast.show('시퀀서 리셋', 'warn');
      prevTopLabel = '';
    }
  });

  // ── 퀵 버튼 ──
  document.querySelectorAll('.btn--quick[data-motion]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const m = parseInt(btn.dataset.motion);
      log(`🎮 퀵 버튼: 모션 ${m}번`, 'action');
      await sendMotion(m);
    });
  });

  // ── 매핑 추가 버튼 ──
  document.getElementById('btn-add-mapping').addEventListener('click', () => {
    MappingEditor.addRow('', 21);
    log('➕ 매핑 행 추가', 'info');
  });

  // ── 로그 클리어 ──
  document.getElementById('btn-clear-log').addEventListener('click', () => {
    LogPanel.clear();
  });

  // ── 패킷 클리어 ──
  document.getElementById('btn-clear-packet').addEventListener('click', () => {
    PacketInspector.clear();
  });

  // ── 설정 토글 ──
  const settingsToggle = document.getElementById('btn-settings-toggle');
  const settingsBody   = document.getElementById('settings-body');
  settingsToggle.addEventListener('click', () => {
    const hidden = settingsBody.style.display === 'none';
    settingsBody.style.display = hidden ? '' : 'none';
    settingsToggle.querySelector('i').className = hidden ? 'fas fa-chevron-up' : 'fas fa-chevron-down';
  });

  // ── Scan line 애니메이션 ──
  const videoContainer = document.getElementById('video-container');
  const scanLine = document.createElement('div');
  scanLine.className = 'scan-line';
  videoContainer.appendChild(scanLine);

  // ── 카메라 초기 목록 ──
  await populateCameraList();

  log('🚀 YOLOv5 + Humanoid Robot Control 시스템 시작', 'action');
  log('📋 LABEL_TO_MOTION 기본값: person→19, bottle→18, cell phone→20', 'info');
  log('💡 카메라를 시작하고, 필요 시 시리얼 포트를 연결하세요.', 'info');
  log('⚙️  Chrome/Edge 89+ 에서 Web Serial API 사용 가능합니다.', 'info');

  // ── 패킷 미리보기 (부팅 시) ──
  const previewMotions = [1, 17, 18, 19, 20];
  log('── 패킷 빌드 예시 ──', 'info');
  previewMotions.forEach(m => {
    const pkt = PacketBuilder.build(m);
    log(`  M${m.toString().padStart(3)} → ${PacketBuilder.toHexString(pkt)}`, 'packet');
  });
});
