/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — PIANO ROLL
   Canvas-based MIDI note editor.
   Shared between NR3000 and Beat Blitz.
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.PianoRoll = (function () {
  'use strict';

  // ── Constants ────────────────────────────────────────────
  const TOTAL_NOTES = 88;     // A0 (MIDI 21) to C8 (MIDI 108)
  const FIRST_NOTE  = 21;
  const NOTE_H      = 12;     // px per note row
  const KEY_W       = 52;     // keyboard strip width
  const RULER_H     = 24;     // ruler height (in grid-wrap canvas)
  const BAR_WIDTH   = 200;    // px per bar at zoom=1

  // ── State ─────────────────────────────────────────────────
  let _source       = null;   // 'nr3000' | 'beat-blitz'
  let _notes        = [];     // { id, note, start, duration, velocity }
  let _clipboard    = [];
  let _nextId       = 1;

  let _tool         = 'draw'; // draw | select | erase
  let _grid         = 8;      // grid subdivision (8 = 1/8 note)
  let _defaultVel   = 100;
  let _zoom         = 1.0;    // horizontal zoom
  let _scrollX      = 0;      // horizontal scroll in beats
  let _scrollY      = 0;      // vertical scroll in px

  // Interaction
  let _drawing      = false;
  let _drawNote     = null;
  let _draggingNote = null;
  let _selection    = [];
  let _mouseDownPos = null;

  // Canvas elements
  let _kbCanvas, _kbCtx;
  let _gridCanvas, _gridCtx;
  let _rulerCanvas, _rulerCtx;

  // Bars in view
  let _totalBars = 8;

  // ── Open / Close ────────────────────────────────────────
  function open(source) {
    _source = source;
    const overlay = document.getElementById('piano-roll-overlay');
    if (!overlay) return;

    // Load notes from source device
    if (source === 'nr3000' && CS.Devices && CS.Devices.NR3000) {
      _notes = (CS.Devices.NR3000.getState().notes || []).map(n => Object.assign({}, n));
    } else if (source === 'beat-blitz') {
      _notes = []; // Beat Blitz uses its own step grid
    }

    // Update title
    const label = document.getElementById('pr-source-label');
    if (label) label.textContent = source === 'nr3000' ? 'NR3000' : 'BEAT BLITZ';

    overlay.style.display = 'flex';
    requestAnimationFrame(_initCanvases);
  }

  function close() {
    const overlay = document.getElementById('piano-roll-overlay');
    if (overlay) overlay.style.display = 'none';

    // Save notes back to source
    if (_source === 'nr3000' && CS.Devices && CS.Devices.NR3000) {
      CS.Devices.NR3000.setNotes(_notes.map(n => Object.assign({}, n)));
    }
    _source = null;
  }

  // ── Canvas setup ────────────────────────────────────────
  function _initCanvases() {
    _kbCanvas    = document.getElementById('pr-keyboard-canvas');
    _gridCanvas  = document.getElementById('pr-grid-canvas');
    _rulerCanvas = document.getElementById('pr-ruler-canvas');

    if (!_kbCanvas || !_gridCanvas || !_rulerCanvas) return;

    _kbCtx    = _kbCanvas.getContext('2d');
    _gridCtx  = _gridCanvas.getContext('2d');
    _rulerCtx = _rulerCanvas.getContext('2d');

    _resizeCanvases();
    _drawAll();

    // Events
    _gridCanvas.addEventListener('mousedown',  _onGridMouseDown);
    _gridCanvas.addEventListener('mousemove',  _onGridMouseMove);
    _gridCanvas.addEventListener('mouseup',    _onGridMouseUp);
    _gridCanvas.addEventListener('wheel',      _onGridWheel, { passive: false });
    _gridCanvas.addEventListener('contextmenu', e => { e.preventDefault(); _onGridRightClick(e); });
    _kbCanvas.addEventListener('mousedown', _onKeyboardClick);

    const ro = new ResizeObserver(_resizeCanvases);
    ro.observe(document.getElementById('pr-grid-wrap'));
  }

  function _resizeCanvases() {
    const wrap      = document.getElementById('pr-grid-wrap');
    const kbWrap    = document.getElementById('pr-keyboard-wrap');
    if (!wrap || !kbWrap) return;

    const gW = wrap.clientWidth  || 800;
    const gH = (wrap.clientHeight - RULER_H) || 400;
    const kH = TOTAL_NOTES * NOTE_H;

    // Keyboard
    _kbCanvas.width  = KEY_W;
    _kbCanvas.height = kH;
    _kbCanvas.style.height = kH + 'px';

    // Ruler
    _rulerCanvas.width  = gW;
    _rulerCanvas.height = RULER_H;

    // Grid
    _gridCanvas.width  = gW;
    _gridCanvas.height = kH;
    _gridCanvas.style.height = kH + 'px';

    _drawAll();
  }

  // ── Draw ─────────────────────────────────────────────────
  function _drawAll() {
    _drawKeyboard();
    _drawRuler();
    _drawGrid();
  }

  function _drawKeyboard() {
    if (!_kbCtx || !_kbCanvas) return;
    const ctx = _kbCtx;
    const W   = _kbCanvas.width;
    const H   = _kbCanvas.height;

    ctx.fillStyle = '#090c1e';
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < TOTAL_NOTES; i++) {
      const midiNote = FIRST_NOTE + (TOTAL_NOTES - 1 - i);
      const y        = i * NOTE_H - _scrollY;
      const isBlack  = _isBlackKey(midiNote);
      const isC      = midiNote % 12 === 0;

      if (y + NOTE_H < 0 || y > H) continue;

      // Key background
      ctx.fillStyle = isBlack ? '#0a0a18' : (isC ? 'rgba(0,212,255,0.08)' : 'rgba(255,255,255,0.05)');
      ctx.fillRect(0, y, isBlack ? W * 0.6 : W, NOTE_H - 1);

      // Note name on C keys
      if (isC) {
        ctx.fillStyle = '#00d4ff';
        ctx.font      = '8px Share Tech Mono, monospace';
        ctx.fillText(`C${Math.floor(midiNote / 12) - 1}`, 2, y + NOTE_H - 2);
      }

      // Row separator
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + NOTE_H - 1);
      ctx.lineTo(W, y + NOTE_H - 1);
      ctx.stroke();
    }
  }

  function _drawRuler() {
    if (!_rulerCtx || !_rulerCanvas) return;
    const ctx = _rulerCtx;
    const W   = _rulerCanvas.width;
    const H   = RULER_H;

    ctx.fillStyle = '#090c1e';
    ctx.fillRect(0, 0, W, H);

    const beatsPerBar = 4;
    const subdivisions = _grid;
    const beatW = BAR_WIDTH * _zoom / beatsPerBar;
    const subW  = beatW / (subdivisions / beatsPerBar);

    const startBeat = _scrollX;
    const endBeat   = startBeat + W / (beatW);

    ctx.strokeStyle = 'rgba(0,212,255,0.3)';
    ctx.fillStyle   = '#c8d8ff';
    ctx.font        = '9px Share Tech Mono, monospace';

    for (let beat = Math.floor(startBeat); beat <= Math.ceil(endBeat); beat++) {
      const x = (beat - startBeat) * beatW;
      const isBar = beat % beatsPerBar === 0;
      const bar   = Math.floor(beat / beatsPerBar) + 1;
      const localBeat = (beat % beatsPerBar) + 1;

      ctx.strokeStyle = isBar ? 'rgba(0,212,255,0.5)' : 'rgba(0,180,255,0.15)';
      ctx.lineWidth   = isBar ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();

      if (isBar) {
        ctx.fillStyle = '#00d4ff';
        ctx.fillText(`${bar}`, x + 2, H - 4);
      } else if (beatW > 40) {
        ctx.fillStyle = '#4a6080';
        ctx.fillText(`.${localBeat}`, x + 2, H - 4);
      }
    }

    // Playhead
    if (CS.AudioEngine) {
      const playBeat = (CS.AudioEngine.currentBar * beatsPerBar) + CS.AudioEngine.currentBeat;
      const px = (playBeat - startBeat) * beatW;
      ctx.strokeStyle = 'rgba(0,255,159,0.8)';
      ctx.lineWidth   = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
      ctx.stroke();
    }
  }

  function _drawGrid() {
    if (!_gridCtx || !_gridCanvas) return;
    const ctx = _gridCtx;
    const W   = _gridCanvas.width;
    const H   = _gridCanvas.height;

    ctx.clearRect(0, 0, W, H);

    const beatsPerBar = 4;
    const beatW       = BAR_WIDTH * _zoom / beatsPerBar;
    const subW        = beatW / (_grid / beatsPerBar);
    const startBeat   = _scrollX;
    const endBeat     = startBeat + W / beatW;

    // ── Horizontal note rows ──
    for (let i = 0; i < TOTAL_NOTES; i++) {
      const midiNote = FIRST_NOTE + (TOTAL_NOTES - 1 - i);
      const y        = i * NOTE_H - _scrollY;
      if (y + NOTE_H < 0 || y > H) continue;

      const isBlack = _isBlackKey(midiNote);
      const isC     = midiNote % 12 === 0;
      const isOctC  = midiNote % 12 === 0;

      ctx.fillStyle = isBlack ? 'rgba(0,0,0,0.2)' : 'transparent';
      ctx.fillRect(0, y, W, NOTE_H - 1);

      // Row line
      ctx.strokeStyle = isC ? 'rgba(0,212,255,0.15)' : 'rgba(255,255,255,0.03)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + NOTE_H - 1);
      ctx.lineTo(W, y + NOTE_H - 1);
      ctx.stroke();
    }

    // ── Vertical grid lines ──
    for (let beat = Math.floor(startBeat); beat <= Math.ceil(endBeat) + 1; beat++) {
      const x     = (beat - startBeat) * beatW;
      const isBar = beat % beatsPerBar === 0;
      ctx.strokeStyle = isBar ? 'rgba(0,212,255,0.2)' : 'rgba(255,255,255,0.04)';
      ctx.lineWidth   = isBar ? 1 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();

      // Subdivisions
      if (subW > 6) {
        for (let sub = 1; sub < _grid / beatsPerBar; sub++) {
          const sx = x + sub * subW;
          ctx.strokeStyle = 'rgba(255,255,255,0.02)';
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, H);
          ctx.stroke();
        }
      }
    }

    // ── Notes ──
    _notes.forEach(note => {
      const noteIdx = (FIRST_NOTE + TOTAL_NOTES - 1) - note.note;
      const y = noteIdx * NOTE_H - _scrollY;
      if (y + NOTE_H < 0 || y > H) return;

      const x = (note.start * (beatsPerBar / _grid) - startBeat) * beatW;
      const w = Math.max(4, note.duration * (beatsPerBar / _grid) * beatW - 1);

      const isSelected = _selection.includes(note.id);
      const hue        = Math.round(_noteHue(note.note));
      const alpha      = note.velocity / 127;

      ctx.fillStyle   = isSelected
        ? `hsla(${hue},100%,75%,0.9)`
        : `hsla(${hue},80%,60%,${0.6 + alpha * 0.3})`;
      ctx.strokeStyle = isSelected ? '#fff' : `hsla(${hue},100%,85%,0.8)`;
      ctx.lineWidth   = isSelected ? 1.5 : 1;

      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y + 1, w, NOTE_H - 2, 2) : ctx.rect(x, y + 1, w, NOTE_H - 2);
      ctx.fill();
      ctx.stroke();

      // Velocity indicator (tiny bar at bottom)
      const velH = Math.max(1, Math.round((note.velocity / 127) * (NOTE_H - 2)));
      ctx.fillStyle = `hsla(${hue},100%,80%,0.5)`;
      ctx.fillRect(x, y + NOTE_H - velH - 1, 3, velH);
    });

    // ── Drawing preview ──
    if (_drawing && _drawNote) {
      const noteIdx = (FIRST_NOTE + TOTAL_NOTES - 1) - _drawNote.note;
      const y = noteIdx * NOTE_H - _scrollY;
      const x = (_drawNote.start * (beatsPerBar / _grid) - startBeat) * beatW;
      const w = Math.max(4, _drawNote.duration * (beatsPerBar / _grid) * beatW - 1);
      ctx.fillStyle   = 'rgba(0,212,255,0.7)';
      ctx.strokeStyle = '#00d4ff';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y + 1, w, NOTE_H - 2, 2) : ctx.rect(x, y + 1, w, NOTE_H - 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function _noteHue(midiNote) {
    return ((midiNote % 12) / 12) * 360;
  }

  // ── Coordinate helpers ───────────────────────────────────
  function _xToGridBeat(clientX) {
    const rect      = _gridCanvas.getBoundingClientRect();
    const localX    = clientX - rect.left;
    const beatsPerBar = 4;
    const beatW     = BAR_WIDTH * _zoom / beatsPerBar;
    const rawBeat   = localX / beatW + _scrollX;
    const gridStep  = _grid / beatsPerBar;
    return Math.round(rawBeat * gridStep) / gridStep;
  }

  function _yToMidiNote(clientY) {
    const rect    = _gridCanvas.getBoundingClientRect();
    const localY  = clientY - rect.top + _scrollY;
    const noteIdx = Math.floor(localY / NOTE_H);
    return (FIRST_NOTE + TOTAL_NOTES - 1) - noteIdx;
  }

  function _beatsToX(gridBeats) {
    const beatsPerBar = 4;
    const beatW = BAR_WIDTH * _zoom / beatsPerBar;
    return (gridBeats / (_grid / beatsPerBar) - _scrollX) * beatW;
  }

  // ── Mouse events ────────────────────────────────────────
  function _onGridMouseDown(e) {
    _mouseDownPos = { x: e.clientX, y: e.clientY };
    const beat = _xToGridBeat(e.clientX);
    const note = _yToMidiNote(e.clientY);

    if (_tool === 'draw') {
      // Check if clicking on existing note
      const existing = _findNoteAt(beat, note);
      if (existing) {
        _draggingNote = existing;
        return;
      }
      // Start drawing new note
      _drawing  = true;
      _drawNote = {
        id:       _nextId++,
        note,
        start:    beat * (_grid / 4),
        duration: _grid / 4,
        velocity: _defaultVel
      };
    } else if (_tool === 'erase') {
      const existing = _findNoteAt(beat, note);
      if (existing) _deleteNote(existing.id);
    } else if (_tool === 'select') {
      const existing = _findNoteAt(beat, note);
      if (existing) {
        if (!_selection.includes(existing.id)) {
          _selection = e.shiftKey ? [..._selection, existing.id] : [existing.id];
        }
      } else {
        _selection = [];
      }
      _drawAll();
    }
  }

  function _onGridMouseMove(e) {
    if (_drawing && _drawNote) {
      const beat = _xToGridBeat(e.clientX);
      const startBeat = _drawNote.start / (_grid / 4);
      const duration  = Math.max(1, Math.round((beat - startBeat) * (_grid / 4)));
      _drawNote.duration = duration;
      _drawGrid();

      // Status bar
      _updateStatus(_drawNote);
    } else if (_draggingNote) {
      const beat = _xToGridBeat(e.clientX);
      const note = _yToMidiNote(e.clientY);
      _draggingNote.start = Math.max(0, Math.round(beat * (_grid / 4)));
      _draggingNote.note  = Math.max(FIRST_NOTE, Math.min(FIRST_NOTE + TOTAL_NOTES - 1, note));
      _drawGrid();
    }
  }

  function _onGridMouseUp(e) {
    if (_drawing && _drawNote) {
      if (_drawNote.duration > 0) {
        _notes.push(Object.assign({}, _drawNote));
        _drawAll();
      }
      _drawing  = false;
      _drawNote = null;
    }
    _draggingNote = null;
    _mouseDownPos = null;
  }

  function _onGridRightClick(e) {
    const beat = _xToGridBeat(e.clientX);
    const note = _yToMidiNote(e.clientY);
    const existing = _findNoteAt(beat, note);
    if (existing) _deleteNote(existing.id);
  }

  function _onGridWheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // Zoom
      _zoom = Math.max(0.25, Math.min(8, _zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    } else if (e.shiftKey) {
      _scrollY = Math.max(0, _scrollY + e.deltaY);
    } else {
      _scrollX = Math.max(0, _scrollX + e.deltaY / (BAR_WIDTH * _zoom) * 4);
    }
    _drawAll();
  }

  function _onKeyboardClick(e) {
    const rect  = _kbCanvas.getBoundingClientRect();
    const localY = e.clientY - rect.top + _scrollY;
    const noteIdx = Math.floor(localY / NOTE_H);
    const midiNote = (FIRST_NOTE + TOTAL_NOTES - 1) - noteIdx;
    if (CS.AudioEngine) CS.AudioEngine.playNote(midiNote, 0.5);
  }

  // ── Note operations ──────────────────────────────────────
  function _findNoteAt(beat, midiNote) {
    const gridBeat = beat * (_grid / 4);
    return _notes.find(n =>
      n.note === midiNote &&
      gridBeat >= n.start &&
      gridBeat < n.start + n.duration
    ) || null;
  }

  function _deleteNote(id) {
    _notes = _notes.filter(n => n.id !== id);
    _selection = _selection.filter(s => s !== id);
    _drawAll();
  }

  function _updateStatus(note) {
    if (!note) return;
    const noteName = Tone && Tone.Frequency ? Tone.Frequency(note.note, 'midi').toNote() : note.note;
    const bar  = Math.floor(note.start / (_grid));
    document.getElementById('pr-status-note') && (document.getElementById('pr-status-note').textContent = `Note: ${noteName}`);
    document.getElementById('pr-status-vel')  && (document.getElementById('pr-status-vel').textContent  = `Vel: ${note.velocity}`);
    document.getElementById('pr-status-pos')  && (document.getElementById('pr-status-pos').textContent  = `Pos: ${bar+1}.1.0`);
  }

  function _isBlackKey(midiNote) {
    return [1, 3, 6, 8, 10].includes(midiNote % 12);
  }

  // ── Toolbar actions ──────────────────────────────────────
  function _bindToolbar() {
    document.getElementById('pr-close')?.addEventListener('click', close);

    document.getElementById('pr-tool-draw')?.addEventListener('click', () => _setTool('draw'));
    document.getElementById('pr-tool-select')?.addEventListener('click', () => _setTool('select'));
    document.getElementById('pr-tool-erase')?.addEventListener('click', () => _setTool('erase'));

    document.getElementById('pr-grid-select')?.addEventListener('change', (e) => {
      _grid = parseInt(e.target.value);
      _drawGrid();
    });

    document.getElementById('pr-btn-quantize')?.addEventListener('click', _quantize);
    document.getElementById('pr-btn-clear')?.addEventListener('click', () => { _notes = []; _selection = []; _drawAll(); });
    document.getElementById('pr-btn-copy')?.addEventListener('click',  _copy);
    document.getElementById('pr-btn-paste')?.addEventListener('click', _paste);

    document.getElementById('pr-vel-input')?.addEventListener('input', (e) => {
      _defaultVel = parseInt(e.target.value);
      document.getElementById('pr-status-vel') && (document.getElementById('pr-status-vel').textContent = `Vel: ${_defaultVel}`);
    });

    // Click outside modal closes it
    document.getElementById('piano-roll-overlay')?.addEventListener('mousedown', (e) => {
      if (e.target === document.getElementById('piano-roll-overlay')) close();
    });
  }

  function _setTool(t) {
    _tool = t;
    document.querySelectorAll('.pr-tool-btn').forEach(btn => btn.classList.remove('active'));
    const map = { draw: 'pr-tool-draw', select: 'pr-tool-select', erase: 'pr-tool-erase' };
    document.getElementById(map[t])?.classList.add('active');
    _gridCanvas.style.cursor = t === 'draw' ? 'crosshair' : (t === 'erase' ? 'not-allowed' : 'default');
  }

  function _quantize() {
    _notes.forEach(n => {
      n.start    = Math.round(n.start);
      n.duration = Math.max(1, Math.round(n.duration));
    });
    _drawAll();
  }

  function _copy() {
    if (!_selection.length) return;
    _clipboard = _notes.filter(n => _selection.includes(n.id)).map(n => Object.assign({}, n));
  }

  function _paste() {
    if (!_clipboard.length) return;
    const minStart = Math.min(..._clipboard.map(n => n.start));
    const newNotes = _clipboard.map(n => ({
      ...n,
      id:    _nextId++,
      start: n.start - minStart + (_scrollX * (_grid / 4))
    }));
    _notes.push(...newNotes);
    _selection = newNotes.map(n => n.id);
    _drawAll();
  }

  // ── Animation update from transport ─────────────────────
  function _onTransportStep() {
    _drawRuler();
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init() {
      _bindToolbar();
      // Hook into transport for ruler animation
      if (CS.AudioEngine) CS.AudioEngine.onBeat(_onTransportStep);
      console.log('[PianoRoll] initialized');
    },

    open,
    close,
    getNotes: () => _notes.slice(),
    setNotes: (notes) => { _notes = notes.map((n, i) => ({ ...n, id: n.id || (_nextId++) })); if (document.getElementById('piano-roll-overlay')?.style.display !== 'none') _drawAll(); }
  };
})();
