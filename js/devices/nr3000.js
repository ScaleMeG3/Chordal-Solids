/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — NR3000 SAMPLER
   Multisampler with ADSR, filter, pitch, keyboard zones,
   sample drag-and-drop, piano roll integration
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});
CS.Devices = CS.Devices || {};

CS.Devices.NR3000 = (function () {
  'use strict';

  // Sampler state
  const _state = {
    sampleName:   'No sample loaded',
    rootNote:     60,     // MIDI C4
    zoneStart:    48,     // C3
    zoneEnd:      72,     // C5
    pitch:        0,      // semitones
    volume:       0.8,
    pan:          0,
    attack:       0.01,
    decay:        0.1,
    sustain:      0.8,
    release:      0.4,
    filterType:   'lowpass',
    filterCutoff: 8000,
    filterRes:    1,
    outputChannel: 0,
    notes:        []      // loaded piano roll notes
  };

  let _audioBuffer   = null;
  let _polySynth     = null;
  let _filter        = null;
  let _gainNode      = null;
  let _pannerNode    = null;

  // Tone.js sampler for loaded samples
  let _toneSampler   = null;

  // ── Audio setup ──────────────────────────────────────────
  function _initAudio() {
    if (!CS.AudioEngine) return;
    // Create a PolySynth as fallback when no sample is loaded
    _polySynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sawtooth' },
      envelope: {
        attack:  _state.attack,
        decay:   _state.decay,
        sustain: _state.sustain,
        release: _state.release
      },
      volume: -6
    });

    _filter = new Tone.Filter({
      type:      _state.filterType,
      frequency: _state.filterCutoff,
      Q:         _state.filterRes
    });

    _gainNode  = new Tone.Gain(_state.volume);
    _pannerNode = new Tone.Panner(_state.pan);

    // Chain: synth → filter → gain → panner → master
    _polySynth.connect(_filter);
    _filter.connect(_gainNode);
    _gainNode.connect(_pannerNode);
    _pannerNode.connect(CS.AudioEngine.getMasterGain());

    // Register MIDI note handling
    CS.MidiManager.onNoteOn(_onMidiNoteOn);
    CS.MidiManager.onNoteOff(_onMidiNoteOff);

    console.log('[NR3000] Audio initialized');
  }

  function _onMidiNoteOn(note, velocity, channel) {
    if (note < _state.zoneStart || note > _state.zoneEnd) return;
    _triggerNote(note, velocity);
  }

  function _onMidiNoteOff(note, channel) {
    if (_polySynth) {
      const freq = Tone.Frequency(note, 'midi').toFrequency();
      _polySynth.triggerRelease(freq, Tone.now());
    }
    if (_toneSampler) {
      try { _toneSampler.triggerRelease(Tone.Frequency(note, 'midi').toNote(), Tone.now()); } catch(e){}
    }
  }

  function _triggerNote(midiNote, velocity = 0.8) {
    const pitchedNote = midiNote + _state.pitch;
    const freq = Tone.Frequency(pitchedNote, 'midi').toFrequency();

    if (_toneSampler && _audioBuffer) {
      // Use loaded sample, pitched relative to root note
      try {
        const playback = Tone.Frequency(midiNote - _state.rootNote, 'midi').toFrequency() / Tone.Frequency(0, 'midi').toFrequency();
        _toneSampler.triggerAttack(Tone.Frequency(pitchedNote, 'midi').toNote(), Tone.now(), velocity);
      } catch(e) {}
    } else if (_polySynth) {
      _polySynth.triggerAttack(freq, Tone.now(), velocity);
    }

    // Highlight mini keyboard
    _highlightKey(midiNote, true);
    setTimeout(() => _highlightKey(midiNote, false), 300);
  }

  // ── Sample loading ───────────────────────────────────────
  function _loadAudioFile(file) {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const arrayBuffer = e.target.result;
        const audioCtx    = Tone.getContext().rawContext;
        _audioBuffer      = await audioCtx.decodeAudioData(arrayBuffer);

        // Create Tone.Sampler from buffer
        if (_toneSampler) _toneSampler.dispose();

        const noteName = Tone.Frequency(_state.rootNote, 'midi').toNote();
        const bufferUrl = URL.createObjectURL(file);

        _toneSampler = new Tone.Sampler({ [noteName]: bufferUrl }, {
          attack:  _state.attack,
          release: _state.release
        });
        _toneSampler.connect(_filter);

        _state.sampleName = file.name;
        _updateSampleDisplay(file.name);
        console.log('[NR3000] Sample loaded:', file.name);
      } catch (err) {
        console.error('[NR3000] Failed to decode audio:', err);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ── UI Builder ───────────────────────────────────────────
  function _buildUI() {
    const body = document.getElementById('nr3000-body');
    if (!body) return;

    body.innerHTML = `
      <div class="nr3000-layout">
        <div class="nr3000-left">

          <!-- Sample Drop Zone -->
          <div class="sample-zone" id="nr3000-drop-zone">
            <div class="sample-zone-icon">🎵</div>
            <div class="sample-zone-text" id="nr3000-sample-name">DRAG &amp; DROP SAMPLE or CLICK TO LOAD</div>
            <input type="file" id="nr3000-file-input" accept="audio/*" style="display:none">
          </div>

          <!-- Mini Keyboard -->
          <div class="mini-keyboard" id="nr3000-keyboard"></div>

          <!-- Zone/Tune row -->
          <div class="dev-row" style="flex-wrap:wrap;gap:6px;margin-bottom:6px">
            <div style="display:flex;align-items:center;gap:4px;font-size:9px;color:var(--text-secondary)">
              <span>ROOT</span>
              <input type="number" class="dev-input" id="nr3000-root" value="${_state.rootNote}" min="0" max="127" style="width:42px">
            </div>
            <div style="display:flex;align-items:center;gap:4px;font-size:9px;color:var(--text-secondary)">
              <span>ZONE</span>
              <input type="number" class="dev-input" id="nr3000-zone-lo" value="${_state.zoneStart}" min="0" max="127" style="width:36px">
              <span>–</span>
              <input type="number" class="dev-input" id="nr3000-zone-hi" value="${_state.zoneEnd}" min="0" max="127" style="width:36px">
            </div>
            <div style="display:flex;align-items:center;gap:4px;font-size:9px;color:var(--text-secondary)">
              <span>TUNE</span>
              <input type="number" class="dev-input" id="nr3000-tune" value="${_state.pitch}" min="-24" max="24" style="width:36px">
              <span>st</span>
            </div>
          </div>

          <!-- Controls -->
          <div class="nr3000-controls">
            <!-- ADSR -->
            <div class="nr3000-section">
              <div class="nr3000-section-title">ADSR</div>
              <div class="nr3000-knobs">
                ${_knobHTML('ATK', _state.attack,   0, 2,    'nr-atk',  28)}
                ${_knobHTML('DEC', _state.decay,    0, 2,    'nr-dec',  28)}
                ${_knobHTML('SUS', _state.sustain,  0, 1,    'nr-sus',  28)}
                ${_knobHTML('REL', _state.release,  0, 4,    'nr-rel',  28)}
              </div>
            </div>

            <!-- Filter -->
            <div class="nr3000-section">
              <div class="nr3000-section-title">FILTER</div>
              <div style="display:flex;align-items:center;gap:4px;margin-bottom:4px">
                <select class="dev-select" id="nr3000-filter-type" style="font-size:9px">
                  <option value="lowpass"  selected>LPF</option>
                  <option value="highpass">HPF</option>
                  <option value="bandpass">BPF</option>
                </select>
              </div>
              <div class="nr3000-knobs">
                ${_knobHTML('CUT', 0.8, 0, 1, 'nr-cut', 28)}
                ${_knobHTML('RES', 0,   0, 1, 'nr-res', 28)}
              </div>
            </div>

            <!-- Level -->
            <div class="nr3000-section">
              <div class="nr3000-section-title">LEVEL</div>
              <div class="nr3000-knobs">
                ${_knobHTML('VOL', _state.volume, 0, 1, 'nr-vol', 28)}
                ${_knobHTML('PAN', _state.pan,   -1, 1, 'nr-pan', 28)}
              </div>
            </div>
          </div>

        </div>

        <!-- Right side: keyboard play zone -->
        <div class="nr3000-right">
          <div style="font-size:8px;color:var(--text-secondary);letter-spacing:1px;margin-bottom:4px">OUTPUT</div>
          <select class="dev-select" id="nr3000-output" style="margin-bottom:8px">
            ${[...Array(8)].map((_, i) => `<option value="${i}">CH ${i+1}</option>`).join('')}
          </select>
          <div style="font-size:8px;color:var(--text-secondary);letter-spacing:1px;margin-bottom:4px">POLYPHONY</div>
          <select class="dev-select" id="nr3000-poly">
            <option value="1">1</option>
            <option value="4">4</option>
            <option value="8" selected>8</option>
            <option value="16">16</option>
          </select>
        </div>
      </div>

      <!-- Mini play keyboard -->
      <div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px">
        <div style="font-size:8px;color:var(--text-secondary);letter-spacing:1px;margin-bottom:4px">KEYBOARD</div>
        <div id="nr3000-play-keyboard" style="display:flex;gap:1px;height:36px;overflow-x:auto"></div>
      </div>
    `;

    _buildMiniKeyboard();
    _buildPlayKeyboard();
    _bindUIEvents();
  }

  function _buildMiniKeyboard() {
    const kb = document.getElementById('nr3000-keyboard');
    if (!kb) return;
    // Draw 4 octaves of keys (C3–C7)
    kb.style.position = 'relative';
    const totalKeys = 48;
    const whiteKeys = [];
    for (let n = 48; n < 96; n++) {
      const noteName = Tone.Frequency(n, 'midi').toNote();
      if (!noteName.includes('#') && !noteName.includes('b')) whiteKeys.push(n);
    }
    const W = 100 / whiteKeys.length;
    whiteKeys.forEach((n, i) => {
      const key = document.createElement('div');
      key.className = 'mini-key' + (n >= _state.zoneStart && n <= _state.zoneEnd ? ' zone' : '');
      key.style.left   = `${i * W}%`;
      key.style.width  = `${W}%`;
      key.dataset.note = n;
      kb.appendChild(key);
    });
  }

  function _buildPlayKeyboard() {
    const kb = document.getElementById('nr3000-play-keyboard');
    if (!kb) return;
    // Playable mini keys C3–C6 (2.5 octaves)
    for (let n = 48; n <= 84; n++) {
      const noteName = Tone.Frequency(n, 'midi').toNote();
      const isBlack  = noteName.includes('#') || noteName.includes('b');
      const key = document.createElement('button');
      key.style.cssText = isBlack
        ? 'flex:0 0 10px;height:22px;background:#0a0a14;border:1px solid #333;border-radius:0 0 2px 2px;cursor:pointer;margin-left:-5px;margin-right:-5px;z-index:1;position:relative'
        : 'flex:0 0 14px;height:36px;background:rgba(255,255,255,0.08);border:1px solid rgba(0,0,0,0.5);border-radius:0 0 2px 2px;cursor:pointer';
      key.dataset.note = n;
      key.title = noteName;

      key.addEventListener('mousedown', () => {
        _triggerNote(n, 0.8);
        key.style.background = 'rgba(0,212,255,0.4)';
      });
      key.addEventListener('mouseup', () => {
        key.style.background = isBlack ? '#0a0a14' : 'rgba(255,255,255,0.08)';
        if (_polySynth) {
          const freq = Tone.Frequency(n + _state.pitch, 'midi').toFrequency();
          _polySynth.triggerRelease(freq, Tone.now());
        }
      });
      kb.appendChild(key);
    }
  }

  function _highlightKey(midiNote, on) {
    const keyEl = document.querySelector(`#nr3000-keyboard .mini-key[data-note="${midiNote}"]`);
    if (keyEl) keyEl.classList.toggle('playing', on);
  }

  function _updateSampleDisplay(name) {
    const el = document.getElementById('nr3000-sample-name');
    if (el) {
      el.className = 'sample-zone-name';
      el.textContent = name;
    }
  }

  function _knobHTML(label, value, min, max, id, size = 28) {
    const pct = (value - min) / (max - min);
    const deg = pct * 270 - 135;
    return `
      <div class="knob-wrap" data-id="${id}" data-min="${min}" data-max="${max}" data-val="${value}">
        <div class="knob" id="${id}" style="width:${size}px;height:${size}px">
          <div class="knob-pointer" style="transform:translateX(-50%) rotate(${deg}deg)"></div>
        </div>
        <div class="knob-label">${label}</div>
      </div>`;
  }

  // ── Knob drag ────────────────────────────────────────────
  let _knobDrag = null;

  function _bindUIEvents() {
    // Drop zone
    const dropZone = document.getElementById('nr3000-drop-zone');
    const fileInput = document.getElementById('nr3000-file-input');

    dropZone?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', (e) => {
      if (e.target.files[0]) _loadAudioFile(e.target.files[0]);
    });
    dropZone?.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      if (e.dataTransfer.files[0]) _loadAudioFile(e.dataTransfer.files[0]);
    });

    // Number inputs
    document.getElementById('nr3000-root')?.addEventListener('change', (e) => {
      _state.rootNote = parseInt(e.target.value);
    });
    document.getElementById('nr3000-zone-lo')?.addEventListener('change', (e) => {
      _state.zoneStart = parseInt(e.target.value);
      _buildMiniKeyboard();
    });
    document.getElementById('nr3000-zone-hi')?.addEventListener('change', (e) => {
      _state.zoneEnd = parseInt(e.target.value);
      _buildMiniKeyboard();
    });
    document.getElementById('nr3000-tune')?.addEventListener('change', (e) => {
      _state.pitch = parseInt(e.target.value);
    });
    document.getElementById('nr3000-filter-type')?.addEventListener('change', (e) => {
      _state.filterType = e.target.value;
      if (_filter) _filter.type = _state.filterType;
    });
    document.getElementById('nr3000-poly')?.addEventListener('change', (e) => {
      if (_polySynth) _polySynth.maxPolyphony = parseInt(e.target.value);
    });

    // Piano Roll button
    document.getElementById('nr3000-pr-btn')?.addEventListener('click', () => {
      if (CS.PianoRoll) CS.PianoRoll.open('nr3000');
    });

    // Device fold/close
    document.querySelector('#device-nr3000 [data-fold]')?.addEventListener('click', () => {
      document.getElementById('device-nr3000').classList.toggle('folded');
    });
    document.querySelector('#device-nr3000 [data-close]')?.addEventListener('click', () => {
      document.getElementById('device-nr3000').style.display = 'none';
    });

    // Knob drag
    document.querySelectorAll('#nr3000-body .knob-wrap').forEach(wrap => {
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

      // Apply to engine
      const id = wrap.dataset.id;
      _applyKnob(id, newV);
    });

    document.addEventListener('mouseup', () => { _knobDrag = null; });
  }

  function _applyKnob(id, val) {
    switch (id) {
      case 'nr-atk': _state.attack  = val; if (_polySynth) _polySynth.set({ envelope: { attack:  val } }); break;
      case 'nr-dec': _state.decay   = val; if (_polySynth) _polySynth.set({ envelope: { decay:   val } }); break;
      case 'nr-sus': _state.sustain = val; if (_polySynth) _polySynth.set({ envelope: { sustain: val } }); break;
      case 'nr-rel': _state.release = val; if (_polySynth) _polySynth.set({ envelope: { release: val } }); break;
      case 'nr-cut': {
        const freq = 20 + val * 19980;
        _state.filterCutoff = freq;
        if (_filter) _filter.frequency.rampTo(freq, 0.05);
        break;
      }
      case 'nr-res': _state.filterRes = val * 10; if (_filter) _filter.Q.rampTo(_state.filterRes, 0.05); break;
      case 'nr-vol': _state.volume = val; if (_gainNode) _gainNode.gain.rampTo(val, 0.05); break;
      case 'nr-pan': _state.pan = val; if (_pannerNode) _pannerNode.pan.rampTo(val, 0.05); break;
    }
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init() {
      _initAudio();
      _buildUI();
      console.log('[NR3000] initialized');
    },

    triggerNote(midiNote, velocity = 0.8) {
      _triggerNote(midiNote, velocity);
    },

    releaseNote(midiNote) {
      if (_polySynth) {
        const freq = Tone.Frequency(midiNote, 'midi').toFrequency();
        _polySynth.triggerRelease(freq, Tone.now());
      }
    },

    getState() { return _state; },
    setNotes(notes) { _state.notes = notes; }
  };
})();
