/**
 * packet.js
 * =========
 * 휴머노이드 로봇 패킷 빌더.
 * 원본 robot_controller.py HumanoidRobot.build_packet() 을 그대로 포팅.
 *
 * 패킷 규격:
 *   - Size    : 15 bytes
 *   - Header  : 0xFF 0xFF 0x4C 0x53
 *   - Reserved: 0x00 0x00 0x00 0x00
 *   - CMD     : 0x30 0x0C 0x03
 *   - Motion  : byte[11]  ← motion_index
 *   - Speed   : 0x00 0x64 (=100)
 *   - CRC     : byte[14]  ← SUM(byte[6]~byte[13]) & 0xFF
 */

class PacketBuilder {
  static PACKET_SIZE = 15;
  static HEADER = [0xFF, 0xFF, 0x4C, 0x53];

  /**
   * 모션 인덱스를 받아 15바이트 Uint8Array 패킷 반환
   * @param {number} motionIndex  0~255
   * @returns {Uint8Array}
   */
  static build(motionIndex) {
    if (motionIndex < 0 || motionIndex > 255) {
      throw new RangeError(`motionIndex 범위 오류: ${motionIndex} (0~255)`);
    }

    const pkt = new Uint8Array([
      0xFF, 0xFF, 0x4C, 0x53,  // [0-3]  Header
      0x00, 0x00, 0x00, 0x00,  // [4-7]  Reserved
      0x30, 0x0C, 0x03,        // [8-10] CMD
      motionIndex & 0xFF,      // [11]   Motion Index
      0x00, 0x64,              // [12-13] Speed (100)
      0x00,                    // [14]   CRC (calculated below)
    ]);

    // CRC = SUM of bytes [6] ~ [13]  & 0xFF
    let chk = 0;
    for (let i = 6; i < 14; i++) {
      chk = (chk + pkt[i]) & 0xFF;
    }
    pkt[14] = chk;

    return pkt;
  }

  /**
   * Uint8Array → 'FF FF 4C 53 ...' 형태 문자열
   * @param {Uint8Array} pkt
   * @returns {string}
   */
  static toHexString(pkt) {
    return Array.from(pkt).map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  }

  /**
   * 패킷에서 모션 인덱스 추출 (검증용)
   * @param {Uint8Array} pkt
   * @returns {number}
   */
  static extractMotion(pkt) {
    return pkt[11];
  }

  /**
   * 패킷에서 CRC 추출
   * @param {Uint8Array} pkt
   * @returns {number}
   */
  static extractCRC(pkt) {
    return pkt[14];
  }
}
