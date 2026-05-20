/**
 * serial.js
 * =========
 * Web Serial API 래퍼.
 * Chrome/Edge 89+ 에서만 동작.
 *
 * 원본 robot_controller.py HumanoidRobot (연결/해제/전송) 기능을 웹으로 구현.
 */

class WebSerialController {
  constructor() {
    this._port      = null;
    this._writer    = null;
    this._baudrate  = 115200;

    /** 연결 상태 변경 콜백 (connected: boolean) => void */
    this.onStatusChange = null;
    /** 로그 콜백 (msg: string, level: string) => void */
    this.onLog = null;
  }

  /** Web Serial API 지원 여부 */
  static get isSupported() {
    return 'serial' in navigator;
  }

  get isConnected() {
    return this._port !== null && this._writer !== null;
  }

  get portInfo() {
    if (!this._port) return null;
    try {
      return this._port.getInfo();
    } catch {
      return null;
    }
  }

  /**
   * 포트 선택 다이얼로그를 열고 연결.
   * @param {number} baudrate
   */
  async connect(baudrate = 115200) {
    if (!WebSerialController.isSupported) {
      this._log('Web Serial API를 지원하지 않는 브라우저입니다.', 'error');
      return false;
    }

    try {
      this._baudrate = baudrate;
      this._port = await navigator.serial.requestPort();
      await this._port.open({ baudRate: baudrate });

      this._writer = this._port.writable.getWriter();
      this._log(`포트 연결 성공 @ ${baudrate} bps`, 'serial');
      this.onStatusChange?.(true);
      return true;
    } catch (err) {
      if (err.name === 'NotFoundError') {
        this._log('포트 선택이 취소되었습니다.', 'warn');
      } else {
        this._log(`연결 오류: ${err.message}`, 'error');
      }
      this._port = null;
      this._writer = null;
      return false;
    }
  }

  /**
   * 연결 해제.
   */
  async disconnect() {
    try {
      if (this._writer) {
        await this._writer.releaseLock();
        this._writer = null;
      }
      if (this._port) {
        await this._port.close();
        this._port = null;
      }
      this._log('포트 연결 해제.', 'serial');
      this.onStatusChange?.(false);
    } catch (err) {
      this._log(`해제 오류: ${err.message}`, 'error');
    }
  }

  /**
   * Uint8Array 패킷 전송.
   * @param {Uint8Array} data
   * @returns {boolean} 성공 여부
   */
  async send(data) {
    if (!this.isConnected) {
      this._log('포트가 연결되어 있지 않습니다. 패킷은 로컬 로그에만 기록됩니다.', 'warn');
      return false;
    }
    try {
      await this._writer.write(data);
      return true;
    } catch (err) {
      this._log(`전송 오류: ${err.message}`, 'error');
      // 포트 끊김 처리
      this._writer = null;
      this._port = null;
      this.onStatusChange?.(false);
      return false;
    }
  }

  _log(msg, level = 'info') {
    this.onLog?.(msg, level);
  }
}
