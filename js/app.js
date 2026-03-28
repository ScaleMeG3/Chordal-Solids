/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — MAIN APPLICATION CONTROLLER
   Bootstraps all modules, wires up events, manages state
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.App = (function () {
  'use strict';

  // ── Event Bus ────────────────────────────────────────────
  const _listeners = {};

  function emit(event, data) {
    (_listeners[event] || []).forEach(cb => { try { cb(data); } catch(e){ console.error(e); } });
    (_listeners['*'] || []).forEach(cb => { try { cb(event, data); } catch(e){}});
  }

  function on(event, cb) {
    if (!_listeners[event]) _listeners[event] = [];
    _listeners[event].push(cb);
    return () => off(event, cb);
  }

  function off(event, cb) {
    _listeners[event] = (_listeners[event] || []).filter(f => f !== cb);
  }

  // ── App State ────────────────────────────────────────────
  const state = {
    bpm:          120,
    isPlaying:    false,
    isRecording:  false,
    loopEnabled:  false,
    masterVolume: 0.8,
    octave:       4,
    arpEnabled:   false,
    projectName:  'Untitled Project',
    undoStack:    [],
    redoStack:    []
  };

  // ── Launch ───────────────────────────────────────────────
  async function launch() {
    // Start audio context (must be user-gesture triggered)
    await CS.AudioEngine.init();

    // Init MIDI
    CS.MidiManager.init().catch(() => {});

    // Show main app, hide splash
    document.getElementById('audio-init-overlay').style.display = 'none';
    document.getElementById('app').style.display = 'flex';

    // Init starfield
    _initStarfield();

    // Init devices in order
    CS.Devices.RecordingConsole.init();
    CS.Devices.NR3000.init();
    CS.Devices.BeatBlitz.init();
    CS.Devices.Effects.init();

    // Init UI modules
    CS.SolidsViewer.init();
    CS.PianoRoll.init();
    CS.Sequencer.init();

    // Hand tracking (non-blocking)
    CS.HandTracking.init(
      document.getElementById('camera-video'),
      document.getElementById('hand-canvas')
    );

    // Wire UI events
    _bindTransport();
    _bindMenus();
    _bindRack();
    _bindSolidsPanel();
    _bindKeyboard();
    _bindContextMenu();

    // Start position display update
    _startPositionTicker();

    console.log('[App] Chordal Solids ready! 🎵');
    emit('app:ready');
  }

  // ── Starfield ────────────────────────────────────────────
  function _initStarfield() {
    const canvas = document.getElementById('starfield-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let stars  = [];

    function resize() {
      canvas.width  = window.innerWidth;
      canvas.height = window.innerHeight;
      stars = Array.from({ length: 250 }, () => ({
        x:    Math.random() * canvas.width,
        y:    Math.random() * canvas.height,
        r:    Math.random() * 1.4 + 0.2,
        a:    Math.random(),
        da:   (Math.random() - 0.5) * 0.006,
        vx:   (Math.random() - 0.5) * 0.1,
        vy:   (Math.random() - 0.5) * 0.1
      }));
    }

    function draw() {
      ctx.fillStyle = 'rgba(6,8,24,0.25)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      stars.forEach(s => {
        s.x  = (s.x + s.vx + canvas.width)  % canvas.width;
        s.y  = (s.y + s.vy + canvas.height) % canvas.height;
        s.a  = Math.max(0.1, Math.min(1, s.a + s.da));
        if (s.a <= 0.1 || s.a >= 1) s.da = -s.da;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(180,210,255,${s.a})`;
        ctx.fill();
      });
      requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize);
    resize();
    // First frame: clear properly
    ctx.fillStyle = '#060818';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    draw();
  }

  // ── Transport binding ────────────────────────────────────
  function _bindTransport() {
    const btnPlay    = document.getElementById('btn-play');
    const btnStop    = document.getElementById('btn-stop');
    const btnRecord  = document.getElementById('btn-record');
    const btnRewind  = document.getElementById('btn-rewind');
    const btnLoop    = document.getElementById('btn-loop');
    const bpmInput   = document.getElementById('bpm-input');
    const masterVol  = document.getElementById('master-vol');

    btnPlay?.addEventListener('click', () => {
      if (state.isPlaying) {
        CS.AudioEngine.pause();
        state.isPlaying = false;
        btnPlay.textContent = '▶';
        btnPlay.classList.remove('active');
      } else {
        CS.AudioEngine.play();
        state.isPlaying = true;
        btnPlay.textContent = '⏸';
        btnPlay.classList.add('active');
      }
      emit('transport:play-state', state.isPlaying);
    });

    btnStop?.addEventListener('click', () => {
      CS.AudioEngine.stop();
      state.isPlaying   = false;
      state.isRecording = false;
      btnPlay.textContent = '▶';
      btnPlay.classList.remove('active');
      btnRecord?.classList.remove('active');
      emit('transport:stop');
    });

    btnRecord?.addEventListener('click', () => {
      state.isRecording = !state.isRecording;
      btnRecord.classList.toggle('active', state.isRecording);
      emit('transport:record', state.isRecording);
    });

    btnRewind?.addEventListener('click', () => {
      CS.AudioEngine.rewind();
      state.isPlaying = false;
      btnPlay.textContent = '▶';
      btnPlay.classList.remove('active');
      emit('transport:rewind');
    });

    btnLoop?.addEventListener('click', () => {
      state.loopEnabled = !state.loopEnabled;
      btnLoop.classList.toggle('active', state.loopEnabled);
      CS.AudioEngine.setLoop(state.loopEnabled);
      emit('transport:loop', state.loopEnabled);
    });

    bpmInput?.addEventListener('change', (e) => {
      const bpm = Math.max(20, Math.min(300, parseInt(e.target.value) || 120));
      state.bpm = bpm;
      e.target.value = bpm;
      CS.AudioEngine.setBpm(bpm);
      emit('transport:bpm', bpm);
    });

    // Scroll wheel on BPM
    bpmInput?.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1 : -1;
      const bpm   = Math.max(20, Math.min(300, state.bpm + delta));
      state.bpm   = bpm;
      bpmInput.value = bpm;
      CS.AudioEngine.setBpm(bpm);
    }, { passive: false });

    masterVol?.addEventListener('input', (e) => {
      const vol = parseInt(e.target.value) / 100;
      state.masterVolume = vol;
      CS.AudioEngine.setMasterVolume(vol);
    });
  }

  // ── Position display ─────────────────────────────────────
  function _startPositionTicker() {
    setInterval(() => {
      const bar  = (CS.AudioEngine.currentBar  || 0) + 1;
      const beat = (CS.AudioEngine.currentBeat || 0) + 1;
      const tick = CS.AudioEngine.currentTick || 0;
      document.getElementById('pos-bar')?.textContent  = String(bar).padStart(3, '0');
      document.getElementById('pos-beat')?.textContent = beat;
      document.getElementById('pos-tick')?.textContent = String(Math.floor(tick * 100)).padStart(2, '0');
    }, 80);
  }

  // ── Menu bindings ─────────────────────────────────────────
  function _bindMenus() {
    // Dropdown open/close
    document.querySelectorAll('.menu-item').forEach(item => {
      item.querySelector('.menu-label')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = item.classList.contains('open');
        document.querySelectorAll('.menu-item.open').forEach(i => i.classList.remove('open'));
        if (!isOpen) item.classList.add('open');
      });
    });

    document.addEventListener('click', () => {
      document.querySelectorAll('.menu-item.open').forEach(i => i.classList.remove('open'));
    });

    // Menu actions
    document.querySelectorAll('.menu-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.menu-item.open').forEach(i => i.classList.remove('open'));
        _handleMenuAction(opt.dataset.action);
      });
    });
  }

  function _handleMenuAction(action) {
    switch (action) {
      case 'new-project':    _newProject(); break;
      case 'save-project':   _saveProject(); break;
      case 'open-project':   _openProject(); break;
      case 'export-audio':   _exportAudio(); break;
      case 'preferences':    _showPreferences(); break;
      case 'undo':           _undo(); break;
      case 'redo':           _redo(); break;
      case 'add-nr3000':     _showDevice('device-nr3000'); break;
      case 'add-beat-blitz': _showDevice('device-beat-blitz'); break;
      case 'add-effects':    _showDevice('device-effects'); break;
      case 'toggle-solids':  _toggleSolidsPanel(); break;
      case 'open-piano-roll': CS.PianoRoll.open('nr3000'); break;
      case 'camera-toggle':  CS.HandTracking.toggle(); _toggleCameraArea(); break;
      case 'about':          document.getElementById('about-overlay').style.display = 'flex'; break;
      case 'keyboard-shortcuts': _showKeyboardShortcuts(); break;
      case 'midi-setup':     _showMidiSetup(); break;
    }
  }

  function _newProject() {
    if (confirm('Start a new project? Unsaved changes will be lost.')) {
      state.projectName = 'Untitled Project';
      document.title = 'Chordal Solids — Music Studio';
      emit('project:new');
    }
  }

  function _saveProject() {
    const data = {
      version: '1.0',
      bpm:     state.bpm,
      tempo:   state.bpm,
      tracks:  CS.Sequencer.getTracks(),
      clips:   CS.Sequencer.getClips(),
      beat:    CS.Devices.BeatBlitz.getState(),
      nr3000:  CS.Devices.NR3000.getState()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = (state.projectName || 'project') + '.chordal';
    a.click();
    URL.revokeObjectURL(url);
  }

  function _openProject() {
    const input = document.createElement('input');
    input.type  = 'file';
    input.accept = '.chordal,.json';
    input.addEventListener('change', (e) => {
      if (!e.target.files[0]) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (data.bpm) { state.bpm = data.bpm; document.getElementById('bpm-input').value = data.bpm; CS.AudioEngine.setBpm(data.bpm); }
          console.log('[App] Project loaded');
          emit('project:loaded', data);
        } catch(err) { alert('Invalid project file.'); }
      };
      reader.readAsText(e.target.files[0]);
    });
    input.click();
  }

  function _exportAudio() {
    alert('Audio export: In a full standalone build, this would render the project to a WAV/MP3 file using OfflineAudioContext.');
  }

  function _showPreferences() {
    alert('Preferences: Audio latency, MIDI device routing, and display settings.');
  }

  function _showMidiSetup() {
    const inputs  = CS.MidiManager.getInputNames().join(', ') || 'None detected';
    const outputs = CS.MidiManager.getOutputNames().join(', ') || 'None detected';
    alert(`MIDI Setup\n\nInputs:  ${inputs}\nOutputs: ${outputs}\n\nMIDI access is ${CS.MidiManager.available ? 'available' : 'not available'} in this browser.`);
  }

  function _showKeyboardShortcuts() {
    alert(`Keyboard Shortcuts\n\nSpace        — Play / Pause\nEnter        — Stop / Rewind\nR            — Toggle Record\nL            — Toggle Loop\n+ / -        — BPM +1 / -1\nCtrl+Z       — Undo\nCtrl+Y       — Redo\nCtrl+S       — Save Project\nCtrl+O       — Open Project\nCtrl+E       — Export Audio\nP            — Open Piano Roll\nC            — Toggle Camera\nOct Up/Down  — Page Up / Page Down`);
  }

  function _undo() { emit('edit:undo'); }
  function _redo() { emit('edit:redo'); }

  function _showDevice(id) {
    const el = document.getElementById(id);
    if (el) { el.style.display = ''; el.classList.remove('folded'); }
  }

  function _toggleSolidsPanel() {
    const panel = document.getElementById('solids-panel');
    if (!panel) return;
    panel.classList.toggle('collapsed');
    const btn = document.getElementById('btn-collapse-solids');
    if (btn) btn.textContent = panel.classList.contains('collapsed') ? '▶' : '◀';
  }

  function _toggleCameraArea() {
    const area = document.getElementById('camera-area');
    if (!area) return;
    const visible = area.style.display !== 'none';
    area.style.display = visible ? 'none' : 'block';
    if (!visible) CS.HandTracking.start();
    else          CS.HandTracking.stop();
  }

  // ── Rack binding ─────────────────────────────────────────
  function _bindRack() {
    // Generic fold/close for all devices
    document.querySelectorAll('[data-fold]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetId = btn.dataset.fold;
        document.getElementById(targetId)?.classList.toggle('folded');
      });
    });

    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetId = btn.dataset.close;
        if (document.getElementById(targetId)) {
          document.getElementById(targetId).style.display = 'none';
        }
      });
    });

    // Device title bar click to select
    document.querySelectorAll('.device-bar').forEach(bar => {
      bar.addEventListener('click', () => {
        document.querySelectorAll('.device-frame').forEach(f => f.classList.remove('selected'));
        bar.closest('.device-frame')?.classList.add('selected');
      });
    });

    // Fold all button
    document.getElementById('btn-fold-all')?.addEventListener('click', () => {
      const allFolded = document.querySelectorAll('.device-frame:not(.folded)').length === 0;
      document.querySelectorAll('.device-frame').forEach(f => {
        if (allFolded) f.classList.remove('folded');
        else           f.classList.add('folded');
      });
    });

    // Add device button
    document.getElementById('btn-add-device')?.addEventListener('click', () => {
      _showAddDeviceMenu();
    });
  }

  function _showAddDeviceMenu() {
    const menu = document.getElementById('ctx-menu');
    if (!menu) return;
    menu.innerHTML = `
      <div class="ctx-option" data-action="add-nr3000">NR3000 Sampler</div>
      <div class="ctx-option" data-action="add-beat-blitz">Beat Blitz</div>
      <div class="ctx-option" data-action="add-effects">Effects Processor</div>
    `;
    const btn  = document.getElementById('btn-add-device');
    const rect = btn.getBoundingClientRect();
    menu.style.left    = rect.left + 'px';
    menu.style.top     = (rect.bottom + 4) + 'px';
    menu.style.display = 'block';
    menu.querySelectorAll('.ctx-option').forEach(opt => {
      opt.addEventListener('click', () => {
        _handleMenuAction(opt.dataset.action);
        menu.style.display = 'none';
      });
    });
  }

  // ── Solids Panel binding ──────────────────────────────────
  function _bindSolidsPanel() {
    document.getElementById('btn-collapse-solids')?.addEventListener('click', _toggleSolidsPanel);
    document.getElementById('btn-camera-toggle')?.addEventListener('click',   () => {
      CS.HandTracking.toggle();
      _toggleCameraArea();
    });

    // Octave up/down
    document.getElementById('oct-up')?.addEventListener('click', () => {
      state.octave = Math.min(8, state.octave + 1);
      document.getElementById('oct-display').textContent = state.octave;
    });
    document.getElementById('oct-down')?.addEventListener('click', () => {
      state.octave = Math.max(0, state.octave - 1);
      document.getElementById('oct-display').textContent = state.octave;
    });

    // Arp toggle
    document.getElementById('arp-toggle')?.addEventListener('click', (e) => {
      state.arpEnabled = !state.arpEnabled;
      e.target.textContent = state.arpEnabled ? 'ON' : 'OFF';
      e.target.classList.toggle('active', state.arpEnabled);
    });
  }

  // ── Context menu ─────────────────────────────────────────
  function _bindContextMenu() {
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('ctx-menu');
      if (menu && !menu.contains(e.target)) menu.style.display = 'none';
    });

    // About modal close
    document.getElementById('about-close')?.addEventListener('click', () => {
      document.getElementById('about-overlay').style.display = 'none';
    });
    document.getElementById('about-overlay')?.addEventListener('mousedown', (e) => {
      if (e.target === document.getElementById('about-overlay')) {
        document.getElementById('about-overlay').style.display = 'none';
      }
    });
  }

  // ── Keyboard shortcuts ───────────────────────────────────
  function _bindKeyboard() {
    document.addEventListener('keydown', (e) => {
      // Ignore when typing in an input
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          document.getElementById('btn-play')?.click();
          break;
        case 'Enter':
          e.preventDefault();
          document.getElementById('btn-stop')?.click();
          break;
        case 'KeyR':
          if (!e.ctrlKey && !e.metaKey) document.getElementById('btn-record')?.click();
          break;
        case 'KeyL':
          document.getElementById('btn-loop')?.click();
          break;
        case 'Equal':
        case 'NumpadAdd':
          e.preventDefault();
          { const bpm = Math.min(300, state.bpm + 1); state.bpm = bpm; document.getElementById('bpm-input').value = bpm; CS.AudioEngine.setBpm(bpm); }
          break;
        case 'Minus':
        case 'NumpadSubtract':
          e.preventDefault();
          { const bpm = Math.max(20, state.bpm - 1); state.bpm = bpm; document.getElementById('bpm-input').value = bpm; CS.AudioEngine.setBpm(bpm); }
          break;
        case 'KeyP':
          if (!e.ctrlKey) CS.PianoRoll.open('nr3000');
          break;
        case 'KeyC':
          if (!e.ctrlKey && !e.metaKey) {
            CS.HandTracking.toggle();
            _toggleCameraArea();
          }
          break;
        case 'PageUp':
          state.octave = Math.min(8, state.octave + 1);
          document.getElementById('oct-display').textContent = state.octave;
          break;
        case 'PageDown':
          state.octave = Math.max(0, state.octave - 1);
          document.getElementById('oct-display').textContent = state.octave;
          break;
      }

      if ((e.ctrlKey || e.metaKey)) {
        switch (e.code) {
          case 'KeyS': e.preventDefault(); _saveProject(); break;
          case 'KeyO': e.preventDefault(); _openProject(); break;
          case 'KeyE': e.preventDefault(); _exportAudio(); break;
          case 'KeyZ': e.preventDefault(); _undo(); break;
          case 'KeyY': e.preventDefault(); _redo(); break;
        }
      }
    });
  }

  // ── Public App Object ────────────────────────────────────
  const App = { emit, on, off, state, launch };
  return App;

})();

// ── Bootstrap ───────────────────────────────────────────────
document.getElementById('btn-launch-studio')?.addEventListener('click', function () {
  CS.App.launch();
});
