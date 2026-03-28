/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — TRACK SEQUENCER
   Canvas-based arrangement view / MIDI timeline
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.Sequencer = (function () {
  'use strict';

  const TRACK_H   = 32;   // px per track row
  const RULER_H   = 20;   // ruler height
  const BAR_W     = 80;   // px per bar at zoom=1
  const TRACK_COLORS = [
    '#00d4ff', '#ff0090', '#9000ff', '#00ff9f',
    '#ffd700', '#ff6b00', '#ff6b6b', '#6bcb77',
    '#4d96ff', '#c77dff', '#ffd93d', '#00bcd4'
  ];

  let _tracks     = [];
  let _clips      = [];    // { id, trackIdx, bar, barLen, label, color }
  let _nextId     = 1;
  let _zoom       = 1.0;
  let _scrollX    = 0;
  let _totalBars  = 32;
  let _loopStart  = 0;
  let _loopEnd    = 8;
  let _loopActive = false;
  let _selectedClip = null;
  let _draggingClip = null;
  let _dragOffsetBar = 0;
  let _collapsed  = false;

  let _canvasEl, _ctx;
  let _rulerEl,  _rctx;
  let _trackListEl;
  let _rafId;

  // ── Init ─────────────────────────────────────────────────
  function init() {
    _canvasEl   = document.getElementById('seq-canvas');
    _rulerEl    = document.getElementById('seq-ruler-canvas');
    _trackListEl = document.getElementById('track-list');

    if (!_canvasEl) return;
    _ctx  = _canvasEl.getContext('2d');
    _rctx = _rulerEl?.getContext('2d');

    // Default tracks
    _addTrack('NR3000', 0);
    _addTrack('Beat Blitz', 1);
    _addTrack('Chords', 2);

    // Default clips
    _addClip(0, 0, 4, 'Pattern 1');
    _addClip(0, 4, 4, 'Pattern 2');
    _addClip(1, 0, 8, 'Beat 1');
    _addClip(2, 2, 2, 'Chord Seq');

    _bindEvents();
    _render();
    _startAnimLoop();

    console.log('[Sequencer] initialized');
  }

  // ── Track management ─────────────────────────────────────
  function _addTrack(name, colorIdx) {
    const idx = _tracks.length;
    _tracks.push({
      idx,
      name:   name || `Track ${idx + 1}`,
      color:  TRACK_COLORS[colorIdx !== undefined ? colorIdx : idx % TRACK_COLORS.length],
      muted:  false,
      soloed: false
    });
    _rebuildTrackList();
  }

  function _addClip(trackIdx, bar, barLen, label) {
    const track = _tracks[trackIdx];
    _clips.push({
      id:       _nextId++,
      trackIdx,
      bar,
      barLen:   barLen || 2,
      label:    label || 'Clip',
      color:    track ? track.color : TRACK_COLORS[0],
      notes:    []
    });
  }

  // ── Track list DOM ───────────────────────────────────────
  function _rebuildTrackList() {
    if (!_trackListEl) return;
    _trackListEl.innerHTML = '<div class="track-list-header"></div>' +
      _tracks.map(t => `
        <div class="track-header ${_selectedClip && _clips.find(c=>c.id===_selectedClip)?.trackIdx===t.idx ? 'selected' : ''}"
             data-track="${t.idx}">
          <div class="track-color-strip" style="background:${t.color}"></div>
          <input class="track-name-input" value="${t.name}" data-track="${t.idx}">
          <div class="track-header-btns">
            <button class="th-btn ${t.muted?'muted':''}" data-track="${t.idx}" data-action="mute" title="Mute">M</button>
            <button class="th-btn ${t.soloed?'solo':''}"  data-track="${t.idx}" data-action="solo" title="Solo">S</button>
          </div>
        </div>`).join('');

    _trackListEl.querySelectorAll('[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx    = parseInt(btn.dataset.track);
        const action = btn.dataset.action;
        if (action === 'mute')  { _tracks[idx].muted  = !_tracks[idx].muted;  btn.classList.toggle('muted',  _tracks[idx].muted); }
        if (action === 'solo')  { _tracks[idx].soloed = !_tracks[idx].soloed; btn.classList.toggle('solo',   _tracks[idx].soloed); }
        _render();
      });
    });

    _trackListEl.querySelectorAll('.track-name-input').forEach(inp => {
      inp.addEventListener('change', (e) => {
        const idx = parseInt(inp.dataset.track);
        _tracks[idx].name = inp.value;
      });
    });
  }

  // ── Render ───────────────────────────────────────────────
  function _render() {
    _renderRuler();
    _renderTracks();
  }

  function _renderRuler() {
    if (!_rctx || !_rulerEl) return;
    const W = _rulerEl.width || 800;
    const H = RULER_H;
    const ctx = _rctx;

    ctx.fillStyle = '#090c1e';
    ctx.fillRect(0, 0, W, H);

    const barW = BAR_W * _zoom;
    const startBar = Math.floor(_scrollX);
    const endBar   = startBar + Math.ceil(W / barW) + 1;

    // Loop region
    if (_loopActive) {
      const lx = (_loopStart - _scrollX) * barW;
      const lw = (_loopEnd   - _loopStart) * barW;
      ctx.fillStyle = 'rgba(0,212,255,0.07)';
      ctx.fillRect(lx, 0, lw, H);
      ctx.strokeStyle = 'rgba(0,212,255,0.4)';
      ctx.lineWidth   = 1;
      ctx.strokeRect(lx, 0, lw, H);
    }

    ctx.font      = '9px Share Tech Mono, monospace';
    for (let b = startBar; b <= endBar; b++) {
      const x = (b - _scrollX) * barW;
      ctx.strokeStyle = 'rgba(0,212,255,0.25)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();

      if (barW > 20) {
        ctx.fillStyle = '#4a6080';
        ctx.fillText(b + 1, x + 3, H - 5);
      }
    }

    // Playhead
    if (CS.AudioEngine) {
      const playBar = CS.AudioEngine.currentBar + CS.AudioEngine.currentBeat / 4;
      const px = (playBar - _scrollX) * barW;
      ctx.strokeStyle = 'var(--neon-green, #00ff9f)';
      ctx.lineWidth   = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
      ctx.stroke();
      // Triangle
      ctx.fillStyle = '#00ff9f';
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px - 5, H * 0.6);
      ctx.lineTo(px + 5, H * 0.6);
      ctx.closePath();
      ctx.fill();
    }
  }

  function _renderTracks() {
    if (!_ctx || !_canvasEl) return;

    const totalH = _tracks.length * TRACK_H;
    const W = _canvasEl.width  || 800;

    _canvasEl.height = Math.max(totalH, 100);
    const H = _canvasEl.height;
    const ctx = _ctx;
    const barW = BAR_W * _zoom;

    ctx.fillStyle = '#090c1e';
    ctx.fillRect(0, 0, W, H);

    // Track backgrounds
    _tracks.forEach((t, i) => {
      const y = i * TRACK_H;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.15)' : 'transparent';
      ctx.fillRect(0, y, W, TRACK_H);

      // Track bottom line
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + TRACK_H - 1);
      ctx.lineTo(W, y + TRACK_H - 1);
      ctx.stroke();
    });

    // Vertical bar lines
    const startBar = Math.floor(_scrollX);
    const endBar   = startBar + Math.ceil(W / barW) + 1;
    for (let b = startBar; b <= endBar; b++) {
      const x = (b - _scrollX) * barW;
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Clips
    _clips.forEach(clip => {
      const t = _tracks[clip.trackIdx];
      if (!t) return;

      const x = (clip.bar - _scrollX) * barW;
      const w = clip.barLen * barW - 2;
      const y = clip.trackIdx * TRACK_H + 2;
      const h = TRACK_H - 4;

      if (x + w < 0 || x > W) return;

      const isSelected = clip.id === _selectedClip;
      const isMuted    = t.muted;

      // Clip body
      ctx.fillStyle = isMuted
        ? 'rgba(100,100,100,0.2)'
        : (isSelected
            ? `${clip.color}cc`
            : `${clip.color}55`);
      ctx.strokeStyle = isSelected ? clip.color : `${clip.color}88`;
      ctx.lineWidth   = isSelected ? 2 : 1;

      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, Math.max(4, w), h, 3);
      } else {
        ctx.rect(x, y, Math.max(4, w), h);
      }
      ctx.fill();
      ctx.stroke();

      // Clip label
      if (w > 20) {
        ctx.fillStyle = isMuted ? '#444' : '#fff';
        ctx.font      = '9px Share Tech Mono, monospace';
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 2, y, w - 4, h);
        ctx.clip();
        ctx.fillText(clip.label, x + 4, y + h * 0.7);
        ctx.restore();
      }

      // Mini note preview inside clip
      if (clip.notes && clip.notes.length && w > 30) {
        _drawMiniNotes(ctx, clip, x + 2, y + 2, w - 4, h - 4);
      }
    });

    // Playhead
    if (CS.AudioEngine) {
      const playBar = CS.AudioEngine.currentBar + CS.AudioEngine.currentBeat / 4;
      const px = (playBar - _scrollX) * barW;
      ctx.strokeStyle = 'rgba(0,255,159,0.6)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
      ctx.stroke();
    }
  }

  function _drawMiniNotes(ctx, clip, x, y, w, h) {
    const notes  = clip.notes;
    const minN   = Math.min(...notes.map(n => n.note));
    const maxN   = Math.max(...notes.map(n => n.note));
    const range  = Math.max(1, maxN - minN);
    const totalD = Math.max(1, Math.max(...notes.map(n => n.start + n.duration)));

    notes.forEach(n => {
      const nx = x + (n.start / totalD) * w;
      const nw = Math.max(2, (n.duration / totalD) * w);
      const ny = y + h - ((n.note - minN) / range) * h - 1;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(nx, ny, nw, 2);
    });
  }

  // ── Animation loop ───────────────────────────────────────
  function _startAnimLoop() {
    cancelAnimationFrame(_rafId);
    const loop = () => {
      if (CS.AudioEngine && CS.AudioEngine.isPlaying) {
        _renderRuler();
        _renderTracks();
      }
      _rafId = requestAnimationFrame(loop);
    };
    _rafId = requestAnimationFrame(loop);
  }

  // ── Events ───────────────────────────────────────────────
  function _bindEvents() {
    // Add track button
    document.getElementById('btn-add-track')?.addEventListener('click', () => {
      _addTrack(`Track ${_tracks.length + 1}`);
      _render();
    });

    // Zoom
    document.getElementById('seq-zoom')?.addEventListener('change', (e) => {
      _zoom = parseFloat(e.target.value);
      _render();
    });

    // Collapse toggle
    document.getElementById('btn-seq-toggle')?.addEventListener('click', () => {
      _collapsed = !_collapsed;
      const panel = document.getElementById('sequencer-panel');
      if (panel) panel.classList.toggle('collapsed', _collapsed);
      document.getElementById('btn-seq-toggle').textContent = _collapsed ? '▼' : '▲';
    });

    // Resize canvas on container resize
    const ro = new ResizeObserver(() => {
      const wrap = document.getElementById('seq-tracks-wrap');
      const rEl  = document.getElementById('seq-timeline-wrap');
      if (!wrap || !_canvasEl) return;
      _canvasEl.width = wrap.clientWidth || 800;
      if (_rulerEl) _rulerEl.width = rEl?.clientWidth || 800;
      _render();
    });
    const wrap = document.getElementById('seq-tracks-wrap');
    if (wrap) ro.observe(wrap);

    // Canvas click/drag
    _canvasEl?.addEventListener('mousedown',  _onCanvasMouseDown);
    _canvasEl?.addEventListener('mousemove',  _onCanvasMouseMove);
    _canvasEl?.addEventListener('mouseup',    _onCanvasMouseUp);
    _canvasEl?.addEventListener('dblclick',   _onCanvasDblClick);
    _canvasEl?.addEventListener('contextmenu', (e) => { e.preventDefault(); _onCanvasRightClick(e); });
    _canvasEl?.addEventListener('wheel', (e) => {
      e.preventDefault();
      _scrollX = Math.max(0, _scrollX + e.deltaX / (BAR_W * _zoom));
      _render();
    }, { passive: false });

    // Ruler click to set playhead
    _rulerEl?.addEventListener('click', (e) => {
      const rect = _rulerEl.getBoundingClientRect();
      const x    = e.clientX - rect.left;
      const bar  = Math.floor(x / (BAR_W * _zoom) + _scrollX);
      if (CS.AudioEngine) {
        CS.AudioEngine.transport.position = `${bar}:0:0`;
        _render();
      }
    });

    // Header drag to resize sequencer
    const seqHeader = document.getElementById('seq-header');
    if (seqHeader) {
      let resizing = false, startY, startH;
      seqHeader.addEventListener('mousedown', (e) => {
        if (e.target !== seqHeader && e.target.id !== 'seq-header') return;
        resizing = true;
        startY   = e.clientY;
        startH   = document.getElementById('sequencer-panel')?.offsetHeight || 200;
      });
      document.addEventListener('mousemove', (e) => {
        if (!resizing) return;
        const dy     = startY - e.clientY;
        const newH   = Math.max(80, Math.min(500, startH + dy));
        const panel  = document.getElementById('sequencer-panel');
        if (panel) panel.style.height = newH + 'px';
        _render();
      });
      document.addEventListener('mouseup', () => { resizing = false; });
    }
  }

  function _onCanvasMouseDown(e) {
    const rect     = _canvasEl.getBoundingClientRect();
    const x        = e.clientX - rect.left;
    const y        = e.clientY - rect.top;
    const barW     = BAR_W * _zoom;
    const bar      = x / barW + _scrollX;
    const trackIdx = Math.floor(y / TRACK_H);

    // Find clip
    const clip = _clips.find(c =>
      c.trackIdx === trackIdx &&
      bar >= c.bar &&
      bar < c.bar + c.barLen
    );

    if (clip) {
      _selectedClip    = clip.id;
      _draggingClip    = clip;
      _dragOffsetBar   = bar - clip.bar;
    } else {
      _selectedClip  = null;
      _draggingClip  = null;
    }
    _render();
  }

  function _onCanvasMouseMove(e) {
    if (!_draggingClip) return;
    const rect  = _canvasEl.getBoundingClientRect();
    const x     = e.clientX - rect.left;
    const barW  = BAR_W * _zoom;
    const bar   = Math.max(0, Math.round(x / barW + _scrollX - _dragOffsetBar));
    _draggingClip.bar = bar;
    _render();
  }

  function _onCanvasMouseUp() { _draggingClip = null; }

  function _onCanvasDblClick(e) {
    const rect     = _canvasEl.getBoundingClientRect();
    const x        = e.clientX - rect.left;
    const y        = e.clientY - rect.top;
    const barW     = BAR_W * _zoom;
    const bar      = x / barW + _scrollX;
    const trackIdx = Math.floor(y / TRACK_H);

    // Check if clicking on clip → open piano roll
    const clip = _clips.find(c =>
      c.trackIdx === trackIdx &&
      bar >= c.bar && bar < c.bar + c.barLen
    );
    if (clip) {
      if (CS.PianoRoll) {
        CS.PianoRoll.setNotes(clip.notes || []);
        CS.PianoRoll.open(_tracks[trackIdx]?.name.toLowerCase().includes('beat') ? 'beat-blitz' : 'nr3000');
      }
      return;
    }

    // Create new clip
    if (trackIdx < _tracks.length) {
      _addClip(trackIdx, Math.floor(bar), 2, `Clip ${_nextId}`);
      _render();
    }
  }

  function _onCanvasRightClick(e) {
    const rect     = _canvasEl.getBoundingClientRect();
    const x        = e.clientX - rect.left;
    const y        = e.clientY - rect.top;
    const barW     = BAR_W * _zoom;
    const bar      = x / barW + _scrollX;
    const trackIdx = Math.floor(y / TRACK_H);

    const clipIdx = _clips.findIndex(c =>
      c.trackIdx === trackIdx && bar >= c.bar && bar < c.bar + c.barLen
    );
    if (clipIdx >= 0) {
      _clips.splice(clipIdx, 1);
      _render();
    }
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init,
    addTrack: _addTrack,
    addClip:  _addClip,
    getTracks: () => _tracks,
    getClips:  () => _clips,
    render: _render
  };
})();
