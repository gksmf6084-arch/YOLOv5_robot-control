# 🤖 YOLOv5 + Humanoid Robot Control — Web App

> GitHub 원본: [gksmf6084-arch/202605_001-YoloV5WithRobot](https://github.com/gksmf6084-arch/202605_001-YoloV5WithRobot)

실시간 객체 인식 결과에 따라 **휴머노이드 로봇 모션을 자동 제어**하는 웹 애플리케이션.  
원본 Python(YOLOv5 + PySerial) 시스템을 **순수 HTML/CSS/JavaScript**로 완전히 포팅.

---

## ✅ 구현된 기능

| 기능 | 설명 |
|:-----|:-----|
| 🧠 **실시간 객체 탐지** | TensorFlow.js COCO-SSD (YOLOv5와 동일한 COCO 80클래스) |
| 🦾 **모션 시퀀서** | 원본 `MotionSequencer` 완전 포팅 (비차단 상태 머신) |
| 📦 **패킷 빌더** | 원본 `HumanoidRobot.build_packet()` 완전 포팅 (15byte, CRC) |
| 🔌 **Web Serial API** | Chrome/Edge 89+ 에서 실제 시리얼 포트 연결 |
| 🗺️ **매핑 에디터** | LABEL_TO_MOTION 런타임 편집 (추가/수정/삭제) |
| 📡 **패킷 인스펙터** | 실시간 16진수 패킷 시각화 (헤더/CMD/모션/CRC 색상 구분) |
| 🎮 **수동 컨트롤** | 모션 번호 직접 입력 + 빠른 버튼(M1/M17/M18/M19/M20) |
| 📊 **상태 대시보드** | IDLE→ACTION→RETURN 상태 머신 시각화 + 진행 막대 |
| 🖥️ **HUD 오버레이** | 카메라 영상 위 인식 라벨/신뢰도/시퀀서 상태 표시 |
| 📋 **이벤트 로그** | 타임스탬프 포함 색상 분류 실시간 로그 |

---

## 🗂️ 파일 구조

```
index.html          # 메인 UI
css/
  style.css         # 다크 사이버 테마 스타일
js/
  packet.js         # ← robot_controller.py HumanoidRobot.build_packet() 포팅
  sequencer.js      # ← robot_controller.py MotionSequencer 포팅
  serial.js         # ← Web Serial API 래퍼 (PySerial 대체)
  detector.js       # ← YOLOv5 탐지 루프 → TF.js COCO-SSD
  ui.js             # UI 컴포넌트 (LogPanel, HUD, StateMachine, PacketInspector, Toast...)
  app.js            # ← main.py 통합 로직 포팅
```

---

## 🔁 동작 흐름 (원본과 동일)

```
[1] COCO-SSD 모델 로드
        ↓
[2] 카메라 활성화
        ↓
[3] 매 프레임: 객체 탐지 → LABEL_TO_MOTION 매핑 조회
        │
        ├─ 매핑된 객체 & 신뢰도 ≥ 임계값?
        │   YES → sequencer.trigger(motionId) → 패킷 전송 (시리얼/로그)
        │
        └─ sequencer.update() → [7초 대기] → 복귀 패킷 → [3초 대기] → IDLE
```

---

## 📡 패킷 규격 (원본 동일)

```
FF FF 4C 53 | 00 00 00 00 | 30 0C 03 | [Motion] | 00 64 | [CRC]
   Header       Reserved      CMD       Index     Speed   Checksum
```
- Size: 15 bytes | Baudrate: 115200 bps
- CRC = SUM(byte[6]~byte[13]) & 0xFF

---

## 🎯 LABEL_TO_MOTION 기본값

| COCO 클래스 | 모션 번호 | 동작 |
|:-----------|:--------:|:-----|
| person | 19 | 인사 |
| bottle | 18 | 손흔들기 |
| cell phone | 20 | 사용자 정의 |

---

## ⚙️ 주요 설정

| 항목 | 기본값 | 설명 |
|:-----|:------:|:-----|
| 신뢰도 임계값 | 0.60 | CONF_THRESHOLD |
| 복귀 모션 | 1 | RETURN_MOTION |
| 동작 유지 | 7초 | ACTION_HOLD_SEC |
| 복귀 대기 | 3초 | RETURN_HOLD_SEC |
| Baudrate | 115200 | 시리얼 통신 속도 |

---

## 🛠️ 시리얼 연결 방법

1. Chrome/Edge 89+ 브라우저 사용
2. 로봇을 USB로 연결
3. **[포트 연결 (Web Serial)]** 버튼 클릭
4. 포트 선택 다이얼로그에서 COM 포트 선택
5. 연결 완료 후 탐지 또는 수동 전송 시 실제 패킷 전송

---

## ⚠️ 미구현 / 제한사항

- 실제 YOLOv5 모델 대신 COCO-SSD (MobileNet_v2) 사용 — 정확도 차이 있을 수 있음
- 로봇 응답(수신) 모니터링 미구현
- 카메라 해상도/FPS 세부 제어 미구현
- `config.ini` 마지막 포트 저장 기능 없음 (브라우저 localStorage로 대체 가능)
