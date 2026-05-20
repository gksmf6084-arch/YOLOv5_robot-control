/**
 * ui.js
 * =====
 * UI 업데이트 유틸리티 모음.
 * 로그 패널, HUD, 상태머신 표시, 패킷 인스펙터, 토스트 등.
 */

// ═══════════════════════════════════════════════
// LOG PANEL
// ═══════════════════════════════════════════════
const MAX_LOG_LINES = 200;

const LogPanel = {
  _el: null,
  _count: 0,

  init(el) {
    this._el = el;
  },

  append(msg, level = 'info') {
    if (!this._el) return;

    const now  = new Date();
    const ts   = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}.${String(now.getMilliseconds()).padStart(3,'0')}`;

    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `<span class="log-time">${ts}</span><span class="log-msg log-${level}">${escapeHtml(msg)}</span>`;

    this._el.appendChild(entry);
    this._count++;

    // 최대 줄 수 유지
    while (this._el.children.length > MAX_LOG_LINES) {
      this._el.removeChild(this._el.firstChild);
    }

    // 자동 스크롤 (사용자가 위로 스크롤 중이 아닐 때)
    const atBottom = this._el.scrollTop + this._el.clientHeight >= this._el.scrollHeight - 30;
    if (atBottom) {
      this._el.scrollTop = this._el.scrollHeight;
    }
  },

  clear() {
    if (this._el) this._el.innerHTML = '';
    this._count = 0;
  }
};

// ═══════════════════════════════════════════════
// HUD
// ═══════════════════════════════════════════════
const HUD = {
  topLabelEl:  null,
  stateEl:     null,
  mappingEl:   null,

  init() {
    this.topLabelEl = document.getElementById('hud-top-label');
    this.stateEl    = document.getElementById('hud-state');
    this.mappingEl  = document.getElementById('hud-mapping');
  },

  setTopLabel(label, conf) {
    if (!this.topLabelEl) return;
    if (label) {
      this.topLabelEl.textContent = `TOP: ${label}  (${(conf * 100).toFixed(1)}%)`;
      this.topLabelEl.className   = 'hud-item hud--green';
    } else {
      this.topLabelEl.textContent = 'TOP: -';
      this.topLabelEl.className   = 'hud-item hud--green';
    }
  },

  setState(msg) {
    if (this.stateEl) this.stateEl.textContent = msg;
  },

  setMapping(labelToMotion) {
    if (!this.mappingEl) return;
    const text = Object.entries(labelToMotion)
      .map(([k, v]) => `${k}→${v}`)
      .join('  ');
    this.mappingEl.textContent = `Mapping: ${text}`;
  }
};

// ═══════════════════════════════════════════════
// STATE MACHINE DISPLAY
// ═══════════════════════════════════════════════
const StateMachineDisplay = {
  _idleEl:   null,
  _actionEl: null,
  _returnEl: null,
  _progressEl:   null,
  _progressWrap: null,
  _progressLabel: null,
  _progressTime:  null,

  init() {
    this._idleEl       = document.getElementById('state-idle');
    this._actionEl     = document.getElementById('state-action');
    this._returnEl     = document.getElementById('state-return');
    this._progressEl   = document.getElementById('sequence-progress-bar');
    this._progressWrap = document.getElementById('sequence-progress-wrap');
    this._progressLabel= document.getElementById('progress-label-text');
    this._progressTime = document.getElementById('progress-time-left');
  },

  update(state, progressRatio, timeLeft, statusMsg) {
    const S = MotionSequencer;
    this._setActive(this._idleEl,   state === S.STATE_IDLE);
    this._setActive(this._actionEl, state === S.STATE_ACTION);
    this._setActive(this._returnEl, state === S.STATE_RETURN);

    if (state !== S.STATE_IDLE) {
      this._progressWrap.style.display = '';
      this._progressEl.style.width = `${(progressRatio * 100).toFixed(1)}%`;
      this._progressTime.textContent = `${timeLeft.toFixed(1)}s`;
      if (state === S.STATE_ACTION) {
        this._progressLabel.textContent = '동작 실행 중';
        this._progressEl.style.background = 'linear-gradient(90deg, #00ff88, #00d4ff)';
      } else {
        this._progressLabel.textContent = '기본 자세 복귀 중';
        this._progressEl.style.background = 'linear-gradient(90deg, #ffaa00, #ff6644)';
      }
    } else {
      this._progressWrap.style.display = 'none';
    }
  },

  _setActive(el, active) {
    if (el) el.dataset.active = String(active);
  }
};

// ═══════════════════════════════════════════════
// PACKET INSPECTOR
// ═══════════════════════════════════════════════
const PacketInspector = {
  _hexEl:    null,
  _motionEl: null,
  _crcEl:    null,

  init() {
    this._hexEl    = document.getElementById('packet-hex');
    this._motionEl = document.getElementById('struct-motion');
    this._crcEl    = document.getElementById('struct-crc');
  },

  update(pkt) {
    if (!pkt) return;
    const hex = PacketBuilder.toHexString(pkt);
    const motion = PacketBuilder.extractMotion(pkt);
    const crc    = PacketBuilder.extractCRC(pkt);

    if (this._hexEl)    this._hexEl.textContent    = hex;
    if (this._motionEl) this._motionEl.textContent = motion.toString(16).toUpperCase().padStart(2,'0');
    if (this._crcEl)    this._crcEl.textContent    = crc.toString(16).toUpperCase().padStart(2,'0');
  },

  clear() {
    if (this._hexEl)    this._hexEl.textContent    = '-';
    if (this._motionEl) this._motionEl.textContent = '--';
    if (this._crcEl)    this._crcEl.textContent    = '--';
  }
};

// ═══════════════════════════════════════════════
// TOAST
// ═══════════════════════════════════════════════
const Toast = {
  _container: null,

  init() {
    this._container = document.getElementById('toast-container');
  },

  show(msg, type = 'info', duration = 3000) {
    if (!this._container) return;

    const el = document.createElement('div');
    el.className = `toast toast--${type}`;

    const icon = { info:'ℹ️', success:'✅', warn:'⚠️', error:'❌' }[type] || 'ℹ️';
    el.innerHTML = `<span>${icon}</span><span>${escapeHtml(msg)}</span>`;

    this._container.appendChild(el);

    setTimeout(() => {
      el.style.transition = 'opacity 0.3s';
      el.style.opacity    = '0';
      setTimeout(() => el.remove(), 300);
    }, duration);
  }
};

// ═══════════════════════════════════════════════
// SERIAL STATUS BADGE
// ═══════════════════════════════════════════════
const SerialBadge = {
  _el: null,

  init() {
    this._el = document.getElementById('serial-status-badge');
  },

  setConnected(portLabel = '') {
    if (!this._el) return;
    this._el.className = 'badge badge--connected';
    this._el.innerHTML = `<i class="fas fa-plug"></i> ${escapeHtml(portLabel) || '연결됨'}`;
  },

  setDisconnected() {
    if (!this._el) return;
    this._el.className = 'badge badge--disconnected';
    this._el.innerHTML = '<i class="fas fa-plug"></i> 연결 안됨';
  }
};

// ═══════════════════════════════════════════════
// MODEL STATUS BADGE
// ═══════════════════════════════════════════════
const ModelBadge = {
  _el: null,

  init() {
    this._el = document.getElementById('model-status-badge');
  },

  setLoading() {
    if (!this._el) return;
    this._el.className = 'badge badge--loading';
    this._el.innerHTML = '<i class="fas fa-brain"></i> 모델 로드 중';
  },

  setReady() {
    if (!this._el) return;
    this._el.className = 'badge badge--ready';
    this._el.innerHTML = '<i class="fas fa-brain"></i> COCO-SSD 준비됨';
  },

  setError() {
    if (!this._el) return;
    this._el.className = 'badge badge--error';
    this._el.innerHTML = '<i class="fas fa-exclamation-triangle"></i> 모델 오류';
  }
};

// ═══════════════════════════════════════════════
// MAPPING EDITOR
// ═══════════════════════════════════════════════
const MappingEditor = {
  _listEl:    null,
  _labelToMotion: {},
  onChange:   null,   // () => void

  init(listEl, defaultMapping) {
    this._listEl = listEl;
    this._labelToMotion = { ...defaultMapping };
    this._render();
  },

  getMapping() {
    return { ...this._labelToMotion };
  },

  addRow(label = '', motion = 1) {
    this._labelToMotion[label] = motion;
    this._render();
    this.onChange?.();
  },

  highlightLabel(label) {
    if (!this._listEl) return;
    this._listEl.querySelectorAll('.mapping-row').forEach(row => {
      row.classList.toggle('active-detection', row.dataset.label === label);
    });
  },

  clearHighlight() {
    if (!this._listEl) return;
    this._listEl.querySelectorAll('.mapping-row').forEach(row => {
      row.classList.remove('active-detection');
    });
  },

  _render() {
    if (!this._listEl) return;
    this._listEl.innerHTML = '';

    for (const [label, motion] of Object.entries(this._labelToMotion)) {
      const row = document.createElement('div');
      row.className = 'mapping-row';
      row.dataset.label = label;

      row.innerHTML = `
        <input class="mapping-label-input" type="text" value="${escapeHtml(label)}"
               placeholder="COCO 클래스명" list="coco-classes-list" />
        <span class="mapping-arrow">→ M</span>
        <input class="mapping-motion-input" type="number" value="${motion}" min="1" max="255" />
        <button class="btn-remove-mapping" title="삭제"><i class="fas fa-times"></i></button>
      `;

      const labelInput  = row.querySelector('.mapping-label-input');
      const motionInput = row.querySelector('.mapping-motion-input');
      const removeBtn   = row.querySelector('.btn-remove-mapping');

      const oldLabel = label;

      labelInput.addEventListener('change', () => {
        const newLabel = labelInput.value.trim();
        if (!newLabel) return;
        delete this._labelToMotion[oldLabel];
        this._labelToMotion[newLabel] = parseInt(motionInput.value) || 1;
        this._render();
        this.onChange?.();
      });

      motionInput.addEventListener('change', () => {
        this._labelToMotion[labelInput.value.trim() || oldLabel] = parseInt(motionInput.value) || 1;
        this.onChange?.();
      });

      removeBtn.addEventListener('click', () => {
        delete this._labelToMotion[oldLabel];
        this._render();
        this.onChange?.();
      });

      this._listEl.appendChild(row);
    }
  }
};

// ═══════════════════════════════════════════════
// Utilities
// ═══════════════════════════════════════════════
function escapeHtml(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
