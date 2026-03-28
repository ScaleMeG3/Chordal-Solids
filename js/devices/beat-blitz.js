/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — BEAT BLITZ DRUM MACHINE
   16-step sequencer with 8 drum tracks, pattern memory,
   swing, individual track controls
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});
CS.Devices = CS.Devices || {};

CS.Devices.BeatBlitz = (function () {
  'use strict';

  const TRACKS = [
    { id: 'kick',    name: 'KICK',    note: 'C1',  noteFreq: 'C1'  },
    { id: 'snare',   name: 'SNARE',   note: 'D1',  noteFreq: 'D1'  },
    { id: 'hihat-c', name: 'HH CLO',  note: 'F#1', noteFreq: 'F#1' },
    { id: 'hihat-o', name: 'HH OPN',  note: 'A#1', noteFreq: 'A#1' },
    { id: 'tom1',    name: 'TOM 1',   note: 'G1',  noteFreq: 'G1'  },
    { id: 'tom2',    name: 'TOM 2',   note: 'A1',  noteFreq: 'A1'  },
    { id: 'clap',    name: 'CLAP',    note: 'D#1', noteFreq: 'D#1' },
    { id: 'rimshot', name: 'RIMSHOT', note: 'C#1', noteFreq: 'C#1' }
  ];

  const MAX_PATTERNS = 8;
  const MAX_STEPS    = 32;

  // State
  let _state = {
    currentPattern: 0,
    currentStep:    -1,
    stepCount:      16,
    swing:          0,
    patterns:       [],
    trackVolumes:   [],
    trackPitches:   [],
    muted:          [],
    soloed:         []
  };

  let _synths   = null;
  let _stepLoop = null;
  let _stepEl   = [];  // cached DOM step buttons

  // ── Init state ───────────────────────────────────────────
  function _initState() {
    _state.trackVolumes = TRACKS.map(() => 0.8);
    _state.trackPitches = TRACKS.map(() => 0);
    _state.muted        = TRACKS.map(() => false);
    _state.soloed       = TRACKS.map(() => false);

    _state.patterns = [];
    for (let p = 0; p < MAX_PATTERNS; p++) {
      const pattern = { steps: [] };
      for (let t = 0; t < TRACKS.length; t++) {
        pattern.steps.push(new Array(MAX_STEPS).fill(0)); // 0=off, 1-127=velocity
      }
      _state.patterns.push(pattern);
    }
    // Default kick/snare/hihat pattern
    _setDefaultPattern(0);
  }

  function _setDefaultPattern(p) {
    const steps = _state.patterns[p].steps;
    // Kick on beats 1, 3 (steps 0, 8)
    steps[0][0] = 100; steps[0][8] = 100;
    // Snare on beats 2, 4 (steps 4, 12)
    steps[1][4] = 90; steps[1][12] = 90;
    // Hi-hat every 2 steps (0,2,4,6,8,10,12,14)
    for (let s = 0; s < 16; s += 2) steps[2][s] = 80;
  }

  // ── Audio synths ─────────────────────────────────────────
  function _initAudio() {
    if (!CS.AudioEngine) return;
    _synths = CS.AudioEngine.createDrumSynths();
    console.log('[BeatBlitz] Drum synths created');
  }

  // ── Step sequencer ───────────────────────────────────────
  function _startSequencer() {
    if (!CS.AudioEngine) return;
    let stepIdx = 0;

    // Register step callback with the audio engine
    CS.AudioEngine.onStep(function (time, bar, beat, tick) {
      // Trigger on 16th notes
      const tickNum = parseFloat(tick);
      if (tickNum < 0.1) {
        // Which 16th note within the bar?
        const sixteenth = beat * 4 + Math.round(tickNum * 4);
        if (sixteenth % 1 === 0 && sixteenth < _state.stepCount) {
          _triggerStep(time, sixteenth);
        }
      }
    });

    console.log('[BeatBlitz] Sequencer registered');
  }

  function _triggerStep(time, stepIdx) {
    const pattern = _state.patterns[_state.currentPattern];
    const hasSolo = _state.soloed.some(s => s);

    TRACKS.forEach((track, t) => {
      const vel = pattern.steps[t][stepIdx];
      if (!vel) return;
      if (_state.muted[t]) return;
      if (hasSolo && !_state.soloed[t]) return;

      const velocity = (vel / 127) * _state.trackVolumes[t];
      _playDrum(t, track, time, velocity);
    });

    // Update step highlight via rAF
    requestAnimationFrame(() => _highlightStep(stepIdx));
    _state.currentStep = stepIdx;
  }

  function _playDrum(trackIdx, track, time, velocity) {
    if (!_synths) return;
    try {
      switch (track.id) {
        case 'kick':
          _synths.kick.triggerAttackRelease('C1', '8n', time, velocity);
          break;
        case 'snare':
          _synths.snare.triggerAttackRelease('8n', time, velocity);
          break;
        case 'hihat-c':
          _synths.hihatC.triggerAttackRelease('8n', time, velocity);
          break;
        case 'hihat-o':
          _synths.hihatO.triggerAttackRelease('4n', time, velocity);
          break;
        case 'tom1':
          _synths.tom1.triggerAttackRelease('G1', '8n', time, velocity);
          break;
        case 'tom2':
          _synths.tom2.triggerAttackRelease('E1', '8n', time, velocity);
          break;
        case 'clap':
          _synths.clap.triggerAttackRelease('8n', time, velocity);
          break;
        case 'rimshot':
          _synths.rimshot.triggerAttackRelease('4n', time, velocity);
          break;
      }
    } catch(e) { /* synth might not support note for that type */ }
  }

  function _highlightStep(stepIdx) {
    // Remove previous highlight
    document.querySelectorAll('.bb-step.playing').forEach(el => {
      el.classList.remove('playing');
    });
    // Add to current step column
    const steps = document.querySelectorAll(`.bb-step[data-step="${stepIdx}"]`);
    steps.forEach(el => el.classList.add('playing'));
  }

  // ── UI ───────────────────────────────────────────────────
  function _buildUI() {
    const body = document.getElementById('beat-blitz-body');
    if (!body) return;

    body.innerHTML = `
      <div class="bb-top">
        <div class="bb-pattern-ctrl">
          <span class="bb-pattern-label">PATTERN</span>
          <button class="bb-pattern-btn" id="bb-pat-prev">◀</button>
          <span class="bb-pattern-num" id="bb-pat-num">${_state.currentPattern + 1}</span>
          <button class="bb-pattern-btn" id="bb-pat-next">▶</button>
        </div>
        <div class="bb-swing-ctrl">
          <span>SWING</span>
          <input type="range" class="bb-swing-slider" id="bb-swing" min="0" max="66" value="${_state.swing}" step="1">
          <span id="bb-swing-val">${_state.swing}%</span>
        </div>
        <div class="bb-steps-ctrl">
          <span>STEPS</span>
          <select class="bb-steps-select" id="bb-steps">
            <option value="16" selected>16</option>
            <option value="32">32</option>
          </select>
        </div>
        <div style="margin-left:auto;display:flex;gap:6px">
          <button class="toggle-btn" id="bb-clear-pattern">CLEAR</button>
          <button class="toggle-btn" id="bb-random">RANDOM</button>
        </div>
      </div>

      <div class="bb-grid" id="bb-grid">
        ${TRACKS.map((track, t) => _buildTrackRow(track, t)).join('')}
      </div>
    `;

    _bindUIEvents();
    console.log('[BeatBlitz] UI built');
  }

  function _buildTrackRow(track, t) {
    const pattern = _state.patterns[_state.currentPattern];
    const steps   = pattern.steps[t];
    const n = _state.stepCount;

    let stepsHTML = '';
    for (let s = 0; s < n; s++) {
      const isActive = steps[s] > 0;
      const cls = [
        'bb-step',
        isActive ? 'active' : '',
        s % 4 === 0 ? 'beat-1' : (s % 2 === 0 ? 'beat' : '')
      ].filter(Boolean).join(' ');
      stepsHTML += `<div class="${cls}" data-track="${t}" data-step="${s}"></div>`;
    }

    return `
      <div class="bb-track" data-track="${track.id}">
        <div class="bb-track-name">${track.name}</div>
        <div class="bb-steps" id="bb-steps-${t}">${stepsHTML}</div>
      </div>`;
  }

  function _refreshGrid() {
    const grid = document.getElementById('bb-grid');
    if (!grid) return;
    grid.innerHTML = TRACKS.map((track, t) => _buildTrackRow(track, t)).join('');
    _bindStepClicks();
  }

  // ── Events ───────────────────────────────────────────────
  function _bindUIEvents() {
    _bindStepClicks();

    // Pattern prev/next
    document.getElementById('bb-pat-prev')?.addEventListener('click', () => {
      _state.currentPattern = (_state.currentPattern - 1 + MAX_PATTERNS) % MAX_PATTERNS;
      document.getElementById('bb-pat-num').textContent = _state.currentPattern + 1;
      _refreshGrid();
    });
    document.getElementById('bb-pat-next')?.addEventListener('click', () => {
      _state.currentPattern = (_state.currentPattern + 1) % MAX_PATTERNS;
      document.getElementById('bb-pat-num').textContent = _state.currentPattern + 1;
      _refreshGrid();
    });

    // Swing
    document.getElementById('bb-swing')?.addEventListener('input', (e) => {
      _state.swing = parseInt(e.target.value);
      document.getElementById('bb-swing-val').textContent = _state.swing + '%';
    });

    // Steps
    document.getElementById('bb-steps')?.addEventListener('change', (e) => {
      _state.stepCount = parseInt(e.target.value);
      _refreshGrid();
    });

    // Clear
    document.getElementById('bb-clear-pattern')?.addEventListener('click', () => {
      const pattern = _state.patterns[_state.currentPattern];
      TRACKS.forEach((_, t) => { pattern.steps[t] = new Array(MAX_STEPS).fill(0); });
      _refreshGrid();
    });

    // Random
    document.getElementById('bb-random')?.addEventListener('click', () => {
      const pattern = _state.patterns[_state.currentPattern];
      TRACKS.forEach((_, t) => {
        for (let s = 0; s < _state.stepCount; s++) {
          pattern.steps[t][s] = Math.random() > 0.75 ? Math.floor(60 + Math.random() * 60) : 0;
        }
      });
      _refreshGrid();
    });

    // Piano Roll button
    document.getElementById('bb-pr-btn')?.addEventListener('click', () => {
      if (CS.PianoRoll) CS.PianoRoll.open('beat-blitz');
    });

    // Device fold/close
    document.querySelector('#device-beat-blitz [data-fold]')?.addEventListener('click', () => {
      document.getElementById('device-beat-blitz').classList.toggle('folded');
    });
    document.querySelector('#device-beat-blitz [data-close]')?.addEventListener('click', () => {
      document.getElementById('device-beat-blitz').style.display = 'none';
    });
  }

  function _bindStepClicks() {
    document.querySelectorAll('.bb-step').forEach(btn => {
      btn.addEventListener('click', function (e) {
        const t    = parseInt(this.dataset.track);
        const s    = parseInt(this.dataset.step);
        const patt = _state.patterns[_state.currentPattern];
        const cur  = patt.steps[t][s];
        patt.steps[t][s] = cur > 0 ? 0 : 100;
        this.classList.toggle('active', patt.steps[t][s] > 0);

        // Preview sound on click
        if (patt.steps[t][s] > 0 && _synths) {
          _playDrum(t, TRACKS[t], Tone.now(), 0.8);
        }
      });

      // Right-click for velocity
      btn.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        const t = parseInt(this.dataset.track);
        const s = parseInt(this.dataset.step);
        const patt = _state.patterns[_state.currentPattern];
        if (patt.steps[t][s] > 0) {
          const vel = prompt('Step velocity (1-127):', patt.steps[t][s]);
          if (vel !== null) patt.steps[t][s] = Math.max(1, Math.min(127, parseInt(vel) || 100));
        }
      });
    });
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init() {
      _initState();
      _initAudio();
      _buildUI();
      _startSequencer();
      console.log('[BeatBlitz] initialized');
    },

    getPattern(idx = _state.currentPattern) {
      return _state.patterns[idx] || null;
    },

    getState() { return _state; },

    previewTrack(trackIdx) {
      if (_synths && TRACKS[trackIdx]) {
        _playDrum(trackIdx, TRACKS[trackIdx], Tone.now(), 0.8);
      }
    },

    TRACKS
  };
})();
