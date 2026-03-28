/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — RECORDING CONSOLE
   8 channel strips + master bus with VU metering
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});
CS.Devices = CS.Devices || {};

CS.Devices.RecordingConsole = (function () {
  'use strict';

  const CHANNELS = 8;
  const VU_SEGS  = 16;  // segments per VU bar

  const state = {
    channels: [],
    master: { volume: 0.8, muted: false, soloed: false }
  };

  // Tone.js channels
  let _toneChannels = [];
  let _masterChannel = null;
  let _vuAnimFrame   = null;
  let _vuAnalysers   = [];

  // ── Build initial state ──────────────────────────────────
  function _initState() {
    state.channels = [];
    for (let i = 0; i < CHANNELS; i++) {
      state.channels.push({
        name:   `CH ${i+1}`,
        volume: 0.75,
        pan:    0,
        muted:  false,
        soloed: false,
        eqLow:  0, eqMid: 0, eqHigh: 0,
        send1:  0, send2: 0
      });
    }
  }

  // ── Tone.js routing ─────────────────────────────────────
  function _initAudio() {
    if (!CS.AudioEngine) return;
    _toneChannels = [];
    _vuAnalysers  = [];
    for (let i = 0; i < CHANNELS; i++) {
      const ch  = CS.AudioEngine.createChannel();
      const ana = new Tone.Analyser('waveform', 128);
      ch.connect(ana);
      _toneChannels.push(ch);
      _vuAnalysers.push(ana);
    }
    console.log('[Console] Audio routing initialized');
  }

  // ── UI Builder ───────────────────────────────────────────
  function _buildUI() {
    const body = document.getElementById('console-body');
    if (!body) return;

    body.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.className = 'console-channels';

    for (let i = 0; i < CHANNELS; i++) {
      wrap.appendChild(_buildChannel(i));
    }
    wrap.appendChild(_buildMaster());
    body.appendChild(wrap);

    _startVuAnimation();
  }

  function _buildChannel(idx) {
    const ch  = state.channels[idx];
    const col = document.createElement('div');
    col.className = 'console-channel';
    col.dataset.ch = idx;

    col.innerHTML = `
      <div class="ch-name">${ch.name}</div>
      <div class="dev-col">
        ${_knobHTML('PAN', 0, -1, 1, 0, `ch-pan-${idx}`, 'ch-pan-knob', 24)}
      </div>
      <div class="dev-row" style="gap:2px">
        <button class="ch-mute-btn toggle-btn" data-ch="${idx}" data-action="mute">M</button>
        <button class="ch-solo-btn toggle-btn" data-ch="${idx}" data-action="solo">S</button>
      </div>
      <div style="display:flex;gap:4px;align-items:flex-end;margin-top:4px">
        <div class="ch-fader-track" id="ch-fader-${idx}" data-ch="${idx}" style="height:80px">
          <div class="ch-fader-fill" id="ch-fill-${idx}" style="height:${ch.volume*100}%"></div>
          <div class="ch-fader-thumb" id="ch-thumb-${idx}" style="bottom:calc(${ch.volume*100}% - 6px)"></div>
        </div>
        <div class="ch-vu" id="ch-vu-${idx}">
          ${_vuHTML()}
        </div>
      </div>
      <div class="ch-db-label" id="ch-db-${idx}">${_toDb(ch.volume)}</div>
    `;

    return col;
  }

  function _buildMaster() {
    const m = state.master;
    const col = document.createElement('div');
    col.className = 'console-channel master';
    col.innerHTML = `
      <div class="ch-name">MSTR</div>
      <div style="display:flex;gap:4px;align-items:flex-end;margin-top:8px">
        <div class="ch-fader-track" id="master-fader" style="height:90px">
          <div class="ch-fader-fill" id="master-fill" style="height:${m.volume*100}%;background:linear-gradient(0deg,rgba(0,255,159,0.9),rgba(0,212,255,0.5))"></div>
          <div class="ch-fader-thumb" id="master-thumb" style="bottom:calc(${m.volume*100}% - 6px)"></div>
        </div>
        <div class="ch-vu" id="master-vu">
          ${_vuHTML()}${_vuHTML()}
        </div>
      </div>
      <div class="ch-db-label" id="master-db">${_toDb(m.volume)}</div>
    `;
    return col;
  }

  function _vuHTML() {
    let html = '<div class="ch-vu-bar">';
    for (let s = 0; s < VU_SEGS; s++) {
      html += `<div class="vu-seg" style="background:${_vuSegColor(s, VU_SEGS)}; opacity:0.15"></div>`;
    }
    html += '</div>';
    return html;
  }

  function _vuSegColor(seg, total) {
    if (seg / total > 0.85) return 'var(--led-red)';
    if (seg / total > 0.7)  return 'var(--led-yellow)';
    return 'var(--led-green)';
  }

  function _knobHTML(label, value, min, max, defaultVal, id, cls, size = 28) {
    const pct = (value - min) / (max - min);
    const deg = pct * 270 - 135;
    return `
      <div class="knob-wrap" id="${id}-wrap" data-id="${id}" data-min="${min}" data-max="${max}" data-val="${value}">
        <div class="knob ${cls}" id="${id}" style="width:${size}px;height:${size}px">
          <div class="knob-pointer" style="transform: translateX(-50%) rotate(${deg}deg)"></div>
        </div>
        <div class="knob-label">${label}</div>
      </div>`;
  }

  function _toDb(val) {
    if (val <= 0)   return '-∞';
    const db = 20 * Math.log10(val);
    return db.toFixed(1) + ' dB';
  }

  // ── VU Animation ────────────────────────────────────────
  function _startVuAnimation() {
    cancelAnimationFrame(_vuAnimFrame);
    _vuAnimFrame = requestAnimationFrame(_animateVu);
  }

  function _animateVu() {
    // Fake VU activity when playing (or use analyser data if available)
    for (let i = 0; i < CHANNELS; i++) {
      const container = document.getElementById(`ch-vu-${i}`);
      if (!container) continue;
      const ch = state.channels[i];
      if (ch.muted) { _setVuLevel(container, 0); continue; }

      let level = 0;
      if (_vuAnalysers[i] && CS.AudioEngine && CS.AudioEngine.isPlaying) {
        const data = _vuAnalysers[i].getValue();
        level = Math.max(...data.map(Math.abs));
      } else if (CS.AudioEngine && CS.AudioEngine.isPlaying) {
        level = Math.random() * 0.6 * ch.volume;
      }
      _setVuLevel(container, level);
    }

    const masterContainer = document.getElementById('master-vu');
    if (masterContainer) {
      const masterLevel = CS.AudioEngine && CS.AudioEngine.isPlaying ? Math.random() * 0.7 * state.master.volume : 0;
      _setVuLevel(masterContainer, masterLevel, true);
    }

    _vuAnimFrame = requestAnimationFrame(_animateVu);
  }

  function _setVuLevel(container, level, stereo = false) {
    const bars = container.querySelectorAll('.ch-vu-bar');
    bars.forEach((bar, barIdx) => {
      const segs = bar.querySelectorAll('.vu-seg');
      const lvl  = stereo ? (barIdx === 0 ? level * (0.8 + Math.random() * 0.4) : level * (0.7 + Math.random() * 0.4)) : level;
      const lit  = Math.floor(lvl * VU_SEGS);
      segs.forEach((seg, s) => {
        const isLit = s < lit;
        seg.style.opacity = isLit ? '1' : '0.1';
        seg.style.boxShadow = isLit ? '' : 'none';
      });
    });
  }

  // ── Fader drag ──────────────────────────────────────────
  let _dragging = null;

  function _onFaderMousedown(e) {
    e.preventDefault();
    const track = e.currentTarget;
    _dragging = {
      el:     track,
      chIdx:  track.dataset.ch !== undefined ? parseInt(track.dataset.ch) : 'master',
      startY: e.clientY,
      startV: track.dataset.ch !== undefined ? state.channels[track.dataset.ch].volume : state.master.volume
    };
  }

  function _onMousemove(e) {
    if (!_dragging) return;
    const dy   = (_dragging.startY - e.clientY) / 80;
    const newV = Math.max(0, Math.min(1, _dragging.startV + dy));
    if (_dragging.chIdx === 'master') {
      state.master.volume = newV;
      _updateMasterFader(newV);
      if (CS.AudioEngine) CS.AudioEngine.setMasterVolume(newV);
    } else {
      state.channels[_dragging.chIdx].volume = newV;
      _updateChannelFader(_dragging.chIdx, newV);
      if (_toneChannels[_dragging.chIdx]) {
        _toneChannels[_dragging.chIdx].volume.rampTo(Tone.gainToDb(newV), 0.05);
      }
    }
  }

  function _onMouseup() { _dragging = null; }

  function _updateChannelFader(idx, val) {
    const fill  = document.getElementById(`ch-fill-${idx}`);
    const thumb = document.getElementById(`ch-thumb-${idx}`);
    const db    = document.getElementById(`ch-db-${idx}`);
    if (fill)  fill.style.height  = `${val * 100}%`;
    if (thumb) thumb.style.bottom = `calc(${val * 100}% - 6px)`;
    if (db)    db.textContent = _toDb(val);
  }

  function _updateMasterFader(val) {
    const fill  = document.getElementById('master-fill');
    const thumb = document.getElementById('master-thumb');
    const db    = document.getElementById('master-db');
    if (fill)  fill.style.height  = `${val * 100}%`;
    if (thumb) thumb.style.bottom = `calc(${val * 100}% - 6px)`;
    if (db)    db.textContent = _toDb(val);
  }

  // ── Mute / Solo ──────────────────────────────────────────
  function _onMuteSolo(e) {
    const btn    = e.target.closest('[data-action]');
    if (!btn) return;
    const idx    = parseInt(btn.dataset.ch);
    const action = btn.dataset.action;
    const ch     = state.channels[idx];

    if (action === 'mute') {
      ch.muted = !ch.muted;
      btn.classList.toggle('active', ch.muted);
      if (_toneChannels[idx]) _toneChannels[idx].mute = ch.muted;
    } else if (action === 'solo') {
      ch.soloed = !ch.soloed;
      btn.classList.toggle('active', ch.soloed);
      if (_toneChannels[idx]) _toneChannels[idx].solo = ch.soloed;
    }
  }

  // ── Knob interaction ─────────────────────────────────────
  let _knobDrag = null;

  function _onKnobMousedown(e) {
    const wrap = e.currentTarget;
    _knobDrag = {
      wrap,
      startY: e.clientY,
      startV: parseFloat(wrap.dataset.val),
      min:    parseFloat(wrap.dataset.min),
      max:    parseFloat(wrap.dataset.max)
    };
    e.preventDefault();
  }

  function _onKnobMousemove(e) {
    if (!_knobDrag) return;
    const { wrap, startY, startV, min, max } = _knobDrag;
    const range = max - min;
    const dy    = (startY - e.clientY) / 100;
    const newV  = Math.max(min, Math.min(max, startV + dy * range));
    wrap.dataset.val = newV;

    const pct = (newV - min) / range;
    const deg = pct * 270 - 135;
    const pointer = wrap.querySelector('.knob-pointer');
    if (pointer) pointer.style.transform = `translateX(-50%) rotate(${deg}deg)`;
  }

  function _onKnobMouseup() { _knobDrag = null; }

  // ── Event binding ────────────────────────────────────────
  function _bindEvents() {
    const body = document.getElementById('console-body');
    if (!body) return;

    // Fader drag on channel faders
    body.querySelectorAll('.ch-fader-track').forEach(el => {
      el.addEventListener('mousedown', _onFaderMousedown);
    });

    // Mute/solo
    body.addEventListener('click', _onMuteSolo);

    // Knobs
    body.querySelectorAll('.knob-wrap').forEach(el => {
      el.addEventListener('mousedown', _onKnobMousedown);
    });

    document.addEventListener('mousemove', (e) => {
      _onMousemove(e);
      _onKnobMousemove(e);
    });
    document.addEventListener('mouseup', () => {
      _onMouseup();
      _onKnobMouseup();
    });
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init() {
      _initState();
      _initAudio();
      _buildUI();
      _bindEvents();
      console.log('[Console] initialized');
    },

    getChannel(idx) { return _toneChannels[idx] || null; },
    getState()      { return state; },

    connectToChannel(idx, node) {
      if (_toneChannels[idx] && node) {
        node.connect(_toneChannels[idx]);
      }
    }
  };
})();
