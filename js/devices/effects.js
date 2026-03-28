/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — EFFECTS PROCESSOR
   Reverb, Delay, Chorus, Distortion, 3-band EQ, Compressor
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});
CS.Devices = CS.Devices || {};

CS.Devices.Effects = (function () {
  'use strict';

  const _slots = [
    { id: 'reverb',     name: 'REVERB',     enabled: true,  params: { size: 0.5, damping: 0.5, wet: 0.25 } },
    { id: 'delay',      name: 'DELAY',      enabled: false, params: { time: 0.375, feedback: 0.3, wet: 0.2 } },
    { id: 'chorus',     name: 'CHORUS',     enabled: false, params: { rate: 1.5, depth: 0.5, wet: 0.3 } },
    { id: 'distortion', name: 'DISTORTION', enabled: false, params: { drive: 0.4, tone: 0.5, wet: 0.5 } },
    { id: 'eq3',        name: '3-BAND EQ',  enabled: true,  params: { low: 0, mid: 0, high: 0 } },
    { id: 'compressor', name: 'COMPRESSOR', enabled: true,  params: { threshold: -20, ratio: 4, attack: 10, release: 200 } }
  ];

  let _nodes = {};

  // ── Audio init ───────────────────────────────────────────
  function _initAudio() {
    if (!CS.AudioEngine) return;
    const mg = CS.AudioEngine.getMasterGain();

    _nodes.reverb     = new Tone.Reverb({ decay: 2.5, wet: 0.25 });
    _nodes.delay      = new Tone.FeedbackDelay({ delayTime: '8n', feedback: 0.3, wet: 0 });
    _nodes.chorus     = new Tone.Chorus({ frequency: 1.5, delayTime: 3.5, depth: 0.5, wet: 0 });
    _nodes.distortion = new Tone.Distortion({ distortion: 0.4, wet: 0 });
    _nodes.eq3        = new Tone.EQ3({ low: 0, mid: 0, high: 0 });
    _nodes.compressor = new Tone.Compressor({ threshold: -20, ratio: 4 });

    // Chain all effects in series → master gain
    _nodes.eq3.connect(_nodes.compressor);
    _nodes.compressor.connect(_nodes.reverb);
    _nodes.reverb.connect(_nodes.delay);
    _nodes.delay.connect(_nodes.chorus);
    _nodes.chorus.connect(_nodes.distortion);
    _nodes.distortion.connect(mg);

    console.log('[Effects] Audio chain initialized');
  }

  // ── UI ────────────────────────────────────────────────────
  function _buildUI() {
    const body = document.getElementById('effects-body');
    if (!body) return;

    body.innerHTML = `<div class="fx-chains">${_slots.map(_buildSlot).join('')}</div>`;
    _bindEvents();
  }

  function _buildSlot(slot) {
    const paramControls = _buildParamControls(slot);
    return `
      <div class="fx-slot ${slot.enabled ? 'active' : ''}" id="fx-slot-${slot.id}" data-fx="${slot.id}">
        <div class="fx-enable ${slot.enabled ? 'on' : ''}" id="fx-en-${slot.id}" data-fx="${slot.id}" title="Enable/Disable"></div>
        <div class="fx-name">${slot.name}</div>
        <div class="fx-knobs">${paramControls}</div>
      </div>`;
  }

  function _buildParamControls(slot) {
    const p = slot.params;
    switch (slot.id) {
      case 'reverb':
        return `
          ${_knobHTML('SIZE',   p.size,     0, 1,    `${slot.id}-size`,   24)}
          ${_knobHTML('DAMP',   p.damping,  0, 1,    `${slot.id}-damp`,   24)}
          ${_wetSlider(slot)}`;

      case 'delay':
        return `
          ${_knobHTML('TIME',   p.time,     0.05, 2, `${slot.id}-time`,   24)}
          ${_knobHTML('FEED',   p.feedback, 0, 0.95, `${slot.id}-feed`,   24)}
          ${_wetSlider(slot)}`;

      case 'chorus':
        return `
          ${_knobHTML('RATE',   p.rate,  0.1, 10,  `${slot.id}-rate`,  24)}
          ${_knobHTML('DEPTH',  p.depth, 0, 1,     `${slot.id}-depth`, 24)}
          ${_wetSlider(slot)}`;

      case 'distortion':
        return `
          ${_knobHTML('DRIVE',  p.drive, 0, 1, `${slot.id}-drive`, 24)}
          ${_knobHTML('TONE',   p.tone,  0, 1, `${slot.id}-tone`,  24)}
          ${_wetSlider(slot)}`;

      case 'eq3':
        return `
          ${_knobHTML('LOW',  p.low,  -20, 20, `${slot.id}-low`,  24)}
          ${_knobHTML('MID',  p.mid,  -20, 20, `${slot.id}-mid`,  24)}
          ${_knobHTML('HIGH', p.high, -20, 20, `${slot.id}-high`, 24)}`;

      case 'compressor':
        return `
          ${_knobHTML('THRESH', p.threshold, -60, 0,    `${slot.id}-thresh`,  24)}
          ${_knobHTML('RATIO',  p.ratio,     1,   20,   `${slot.id}-ratio`,   24)}
          ${_knobHTML('ATK',    p.attack,    0,   200,  `${slot.id}-attack`,  24)}
          ${_knobHTML('REL',    p.release,   10,  2000, `${slot.id}-release`, 24)}`;

      default: return '';
    }
  }

  function _knobHTML(label, value, min, max, id, size = 24) {
    const pct = (value - min) / (max - min);
    const deg = pct * 270 - 135;
    return `
      <div class="fx-knob-wrap knob-wrap" data-id="${id}" data-min="${min}" data-max="${max}" data-val="${value}" data-fx="${id.split('-')[0]}">
        <div class="knob" id="${id}" style="width:${size}px;height:${size}px">
          <div class="knob-pointer" style="transform:translateX(-50%) rotate(${deg}deg)"></div>
        </div>
        <div class="knob-label">${label}</div>
      </div>`;
  }

  function _wetSlider(slot) {
    return `
      <div class="fx-knob-wrap">
        <input type="range" class="fx-wet-slider" id="fx-wet-${slot.id}"
          min="0" max="100" value="${slot.params.wet * 100}"
          data-fx="${slot.id}" title="Wet/Dry Mix">
        <div class="fx-wet-label">WET ${Math.round(slot.params.wet * 100)}%</div>
      </div>`;
  }

  // ── Events ───────────────────────────────────────────────
  let _knobDrag = null;

  function _bindEvents() {
    const body = document.getElementById('effects-body');
    if (!body) return;

    // Enable toggles
    body.querySelectorAll('.fx-enable').forEach(btn => {
      btn.addEventListener('click', function () {
        const fxId  = this.dataset.fx;
        const slot  = _slots.find(s => s.id === fxId);
        if (!slot) return;
        slot.enabled = !slot.enabled;
        this.classList.toggle('on', slot.enabled);
        document.getElementById(`fx-slot-${fxId}`)?.classList.toggle('active', slot.enabled);
        _applyEnable(fxId, slot.enabled);
      });
    });

    // Wet sliders
    body.querySelectorAll('.fx-wet-slider').forEach(sl => {
      sl.addEventListener('input', function () {
        const fxId = this.dataset.fx;
        const wet  = parseInt(this.value) / 100;
        const slot = _slots.find(s => s.id === fxId);
        if (slot) slot.params.wet = wet;
        this.nextElementSibling.textContent = `WET ${Math.round(wet * 100)}%`;
        _applyWet(fxId, wet);
      });
    });

    // Knob drag
    body.querySelectorAll('.knob-wrap').forEach(wrap => {
      wrap.addEventListener('mousedown', (e) => {
        _knobDrag = {
          wrap, startY: e.clientY,
          startV: parseFloat(wrap.dataset.val),
          min: parseFloat(wrap.dataset.min), max: parseFloat(wrap.dataset.max)
        };
        e.preventDefault();
      });
    });

    document.addEventListener('mousemove', (e) => {
      if (!_knobDrag) return;
      const { wrap, startY, startV, min, max } = _knobDrag;
      const range = max - min;
      const dy    = (startY - e.clientY) / 100;
      const newV  = Math.max(min, Math.min(max, startV + dy * range));
      wrap.dataset.val = newV;
      const pct = (newV - min) / range;
      const deg = pct * 270 - 135;
      const ptr = wrap.querySelector('.knob-pointer');
      if (ptr) ptr.style.transform = `translateX(-50%) rotate(${deg}deg)`;
      _applyKnob(wrap.dataset.id, newV);
    });

    document.addEventListener('mouseup', () => { _knobDrag = null; });

    // Device fold/close
    document.querySelector('#device-effects [data-fold]')?.addEventListener('click', () => {
      document.getElementById('device-effects').classList.toggle('folded');
    });
    document.querySelector('#device-effects [data-close]')?.addEventListener('click', () => {
      document.getElementById('device-effects').style.display = 'none';
    });
  }

  function _applyEnable(fxId, enabled) {
    if (!_nodes[fxId]) return;
    if (fxId === 'reverb' || fxId === 'delay' || fxId === 'chorus' || fxId === 'distortion') {
      const slot = _slots.find(s => s.id === fxId);
      _nodes[fxId].wet.rampTo(enabled ? slot.params.wet : 0, 0.1);
    }
  }

  function _applyWet(fxId, wet) {
    if (_nodes[fxId] && _nodes[fxId].wet) {
      _nodes[fxId].wet.rampTo(wet, 0.05);
    }
  }

  function _applyKnob(id, val) {
    const [fxId, param] = id.split('-').reduce((acc, part, i) => {
      if (i === 0) acc[0] = part; else acc[1] = (acc[1] ? acc[1] + '-' : '') + part;
      return acc;
    }, ['', '']);

    const node = _nodes[fxId];
    if (!node) return;

    try {
      switch (`${fxId}-${param}`) {
        case 'reverb-size':    node.decay = val * 10 + 0.1; break;
        case 'delay-time':     node.delayTime.rampTo(val, 0.05); break;
        case 'delay-feed':     node.feedback.rampTo(val, 0.05); break;
        case 'chorus-rate':    node.frequency.rampTo(val, 0.05); break;
        case 'chorus-depth':   node.depth = val; break;
        case 'distortion-drive': node.distortion = val; break;
        case 'eq3-low':        node.low.rampTo(val, 0.05); break;
        case 'eq3-mid':        node.mid.rampTo(val, 0.05); break;
        case 'eq3-high':       node.high.rampTo(val, 0.05); break;
        case 'compressor-thresh':  node.threshold.rampTo(val, 0.05); break;
        case 'compressor-ratio':   node.ratio.rampTo(val, 0.05); break;
        case 'compressor-attack':  node.attack.rampTo(val / 1000, 0.05); break;
        case 'compressor-release': node.release.rampTo(val / 1000, 0.05); break;
      }
    } catch(e) {}
  }

  // ── Public API ────────────────────────────────────────────
  return {
    init() {
      _initAudio();
      _buildUI();
      console.log('[Effects] initialized');
    },

    getNode(id) { return _nodes[id] || null; },
    getChainInput() { return _nodes.eq3 || null; }
  };
})();
