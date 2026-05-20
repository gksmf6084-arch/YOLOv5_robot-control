/**
 * sequencer.js
 * ============
 * 원본 robot_controller.py MotionSequencer 를 JavaScript로 포팅.
 *
 * 상태 머신:
 *   IDLE → (trigger) → ACTION → (action_hold_sec 경과) → RETURN → (return_hold_sec 경과) → IDLE
 *
 * 비차단(non-blocking) 방식으로 requestAnimationFrame/setInterval 루프에서 update() 호출.
 */

class MotionSequencer {
  static STATE_IDLE   = 0;
  static STATE_ACTION = 1;
  static STATE_RETURN = 2;

  /**
   * @param {Function} sendMotionFn  (motionIndex: number) => void  실제 전송 함수
   * @param {Object}   options
   * @param {number}   options.returnMotion    복귀 모션 번호 (기본 1)
   * @param {number}   options.actionHoldSec   동작 유지 초 (기본 7)
   * @param {number}   options.returnHoldSec   복귀 후 대기 초 (기본 3)
   */
  constructor(sendMotionFn, options = {}) {
    this._send = sendMotionFn;

    this.returnMotion  = options.returnMotion  ?? 1;
    this.actionHoldSec = options.actionHoldSec ?? 7;
    this.returnHoldSec = options.returnHoldSec ?? 3;

    this._state          = MotionSequencer.STATE_IDLE;
    this._t0             = 0;
    this._currentMotion  = 0;

    // 콜백 훅
    this.onStateChange = null;   // (state: number) => void
    this.onTrigger     = null;   // (motionIndex: number) => void
    this.onReturn      = null;   // () => void
    this.onIdle        = null;   // () => void
  }

  // ── 외부 조회용 ──────────────────────────────────────────
  get isBusy() {
    return this._state !== MotionSequencer.STATE_IDLE;
  }

  get state() {
    return this._state;
  }

  get currentMotion() {
    return this._currentMotion;
  }

  /** HUD 표시용 한글 상태 문자열 */
  get statusMessage() {
    const now = performance.now() / 1000;
    switch (this._state) {
      case MotionSequencer.STATE_IDLE:
        return '상태: 감지 중';
      case MotionSequencer.STATE_ACTION: {
        const remain = Math.max(0, Math.ceil(this.actionHoldSec - (now - this._t0)));
        return `동작 중(${this._currentMotion}번)... ${remain}초 뒤 복귀`;
      }
      case MotionSequencer.STATE_RETURN: {
        const remain = Math.max(0, Math.ceil(this.returnHoldSec - (now - this._t0)));
        return `복귀 중(${this.returnMotion}번)... ${remain}초 뒤 감지`;
      }
      default:
        return '';
    }
  }

  /** 진행 막대용 0~1 값 */
  get progressRatio() {
    const now = performance.now() / 1000;
    if (this._state === MotionSequencer.STATE_ACTION) {
      return Math.min(1, (now - this._t0) / this.actionHoldSec);
    }
    if (this._state === MotionSequencer.STATE_RETURN) {
      return Math.min(1, (now - this._t0) / this.returnHoldSec);
    }
    return 0;
  }

  /** 남은 시간 (초) */
  get timeLeft() {
    const now = performance.now() / 1000;
    if (this._state === MotionSequencer.STATE_ACTION) {
      return Math.max(0, this.actionHoldSec - (now - this._t0));
    }
    if (this._state === MotionSequencer.STATE_RETURN) {
      return Math.max(0, this.returnHoldSec - (now - this._t0));
    }
    return 0;
  }

  // ── 트리거 / 업데이트 ──────────────────────────────────────────
  /**
   * 새 모션을 시작한다. 시퀀스 진행 중이면 무시.
   * @param {number} motionIndex
   * @returns {boolean} 실제로 발사됐으면 true
   */
  trigger(motionIndex) {
    if (this.isBusy) return false;

    this._send(motionIndex);
    this._currentMotion = motionIndex;
    this._setState(MotionSequencer.STATE_ACTION);
    this.onTrigger?.(motionIndex);
    return true;
  }

  /**
   * 매 프레임(또는 인터벌) 호출. 타이머 진행 및 상태 전환.
   */
  update() {
    const now = performance.now() / 1000;

    if (this._state === MotionSequencer.STATE_ACTION) {
      if ((now - this._t0) >= this.actionHoldSec) {
        this._send(this.returnMotion);
        this._setState(MotionSequencer.STATE_RETURN);
        this.onReturn?.();
      }
    } else if (this._state === MotionSequencer.STATE_RETURN) {
      if ((now - this._t0) >= this.returnHoldSec) {
        this._setState(MotionSequencer.STATE_IDLE);
        this._currentMotion = 0;
        this.onIdle?.();
      }
    }
  }

  /**
   * 강제 IDLE 복귀 (비상용)
   */
  reset() {
    this._setState(MotionSequencer.STATE_IDLE);
    this._currentMotion = 0;
  }

  // ── private ──────────────────────────────────────────
  _setState(newState) {
    this._state = newState;
    this._t0 = performance.now() / 1000;
    this.onStateChange?.(newState);
  }
}
