/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — HAND TRACKING
   Optional camera-based hand detection via MediaPipe
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.HandTracking = (function () {
  'use strict';

  let _video   = null;
  let _canvas  = null;
  let _ctx     = null;
  let _stream  = null;
  let _active  = false;
  let _hands   = null;
  let _camera  = null;

  const _listeners = [];
  const _gestureListeners = [];

  // Landmark indices
  const WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 8, MIDDLE_TIP = 12, RING_TIP = 16, PINKY_TIP = 20;
  const INDEX_MCP = 5, MIDDLE_MCP = 9, RING_MCP = 13, PINKY_MCP = 17;

  const HT = {
    active: false,
    lastResults: null,
    pinchDistance: 0,
    handCenter: { x: 0.5, y: 0.5 },
    gesture: 'none', // 'none' | 'pinch' | 'open' | 'fist' | 'point'

    async init(videoEl, canvasEl) {
      _video  = videoEl;
      _canvas = canvasEl;
      _ctx    = canvasEl.getContext('2d');

      // Check if MediaPipe is available
      if (typeof Hands === 'undefined') {
        console.warn('[HandTracking] MediaPipe Hands not loaded — hand tracking unavailable');
        return false;
      }

      try {
        _hands = new Hands({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });

        _hands.setOptions({
          maxNumHands: 2,
          modelComplexity: 1,
          minDetectionConfidence: 0.7,
          minTrackingConfidence: 0.5
        });

        _hands.onResults(HT._onResults);
        console.log('[HandTracking] MediaPipe Hands initialized');
        return true;
      } catch (err) {
        console.warn('[HandTracking] init error:', err);
        return false;
      }
    },

    async start() {
      if (_active) return;
      if (!_video) { console.warn('[HandTracking] No video element'); return; }

      try {
        _stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 320, height: 240, facingMode: 'user' }
        });
        _video.srcObject = _stream;
        await _video.play();
        _active = true;
        HT.active = true;

        if (_hands) {
          // Use MediaPipe Camera helper if available
          if (typeof Camera !== 'undefined') {
            _camera = new Camera(_video, {
              onFrame: async () => { await _hands.send({ image: _video }); },
              width: 320, height: 240
            });
            _camera.start();
          } else {
            // Fallback: manual frame loop
            HT._frameLoop();
          }
        } else {
          // No MediaPipe — just show camera feed
          HT._frameLoop();
        }

        const statusEl = document.getElementById('hand-status');
        if (statusEl) { statusEl.textContent = '● Camera On'; statusEl.style.color = 'var(--led-green)'; }

        if (CS.App) CS.App.emit('camera:started');
        console.log('[HandTracking] Camera started');
      } catch (err) {
        console.warn('[HandTracking] Camera access denied:', err);
        if (CS.App) CS.App.emit('camera:error', err.message);
      }
    },

    stop() {
      if (!_active) return;
      _active = false;
      HT.active = false;

      if (_camera) { _camera.stop(); _camera = null; }
      if (_stream)  { _stream.getTracks().forEach(t => t.stop()); _stream = null; }
      if (_video)   { _video.srcObject = null; }

      const statusEl = document.getElementById('hand-status');
      if (statusEl) { statusEl.textContent = '● Camera Off'; statusEl.style.color = ''; }

      if (CS.App) CS.App.emit('camera:stopped');
    },

    toggle() {
      if (_active) HT.stop(); else HT.start();
    },

    _frameLoop() {
      if (!_active) return;
      if (_ctx && _video && _video.readyState >= 2) {
        _ctx.clearRect(0, 0, _canvas.width, _canvas.height);
        if (_hands) {
          _hands.send({ image: _video }).catch(() => {});
        }
      }
      requestAnimationFrame(HT._frameLoop);
    },

    _onResults(results) {
      HT.lastResults = results;

      if (!_ctx) return;
      _ctx.clearRect(0, 0, _canvas.width, _canvas.height);

      if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        HT.gesture = 'none';
        return;
      }

      const landmarks = results.multiHandLandmarks[0];
      HT._drawHand(landmarks);
      HT._analyzeGesture(landmarks);

      // Emit events
      const handData = { landmarks, gesture: HT.gesture, center: HT.handCenter, pinchDist: HT.pinchDistance };
      _listeners.forEach(cb => { try { cb(handData); } catch(e){} });
      if (CS.App) CS.App.emit('hand:update', handData);
    },

    _drawHand(landmarks) {
      const W = _canvas.width, H = _canvas.height;

      // Connections
      const connections = [
        [0,1],[1,2],[2,3],[3,4],
        [0,5],[5,6],[6,7],[7,8],
        [5,9],[9,10],[10,11],[11,12],
        [9,13],[13,14],[14,15],[15,16],
        [13,17],[17,18],[18,19],[19,20],[0,17]
      ];

      _ctx.strokeStyle = 'rgba(0,212,255,0.7)';
      _ctx.lineWidth = 2;
      connections.forEach(([a, b]) => {
        _ctx.beginPath();
        _ctx.moveTo(landmarks[a].x * W, landmarks[a].y * H);
        _ctx.lineTo(landmarks[b].x * W, landmarks[b].y * H);
        _ctx.stroke();
      });

      // Dots on tips
      const tips = [THUMB_TIP, INDEX_TIP, MIDDLE_TIP, RING_TIP, PINKY_TIP];
      landmarks.forEach((lm, i) => {
        const isTip = tips.includes(i);
        _ctx.beginPath();
        _ctx.arc(lm.x * W, lm.y * H, isTip ? 5 : 3, 0, Math.PI * 2);
        _ctx.fillStyle = isTip ? 'rgba(0,255,159,0.9)' : 'rgba(0,212,255,0.6)';
        _ctx.fill();
      });
    },

    _analyzeGesture(landmarks) {
      const W = _canvas.width, H = _canvas.height;
      const wrist = landmarks[WRIST];

      // Hand center (average of MCP joints)
      const mcps = [WRIST, INDEX_MCP, MIDDLE_MCP, RING_MCP, PINKY_MCP];
      let cx = 0, cy = 0;
      mcps.forEach(i => { cx += landmarks[i].x; cy += landmarks[i].y; });
      HT.handCenter = { x: cx / mcps.length, y: cy / mcps.length };

      // Pinch: distance between thumb tip and index tip
      const thumb = landmarks[THUMB_TIP];
      const index = landmarks[INDEX_TIP];
      const dx = thumb.x - index.x, dy = thumb.y - index.y;
      HT.pinchDistance = Math.sqrt(dx*dx + dy*dy);

      // Gesture classification
      if (HT.pinchDistance < 0.06) {
        const prevGesture = HT.gesture;
        HT.gesture = 'pinch';
        if (prevGesture !== 'pinch') {
          _gestureListeners.forEach(cb => { try { cb('pinch', landmarks); } catch(e){} });
          if (CS.App) CS.App.emit('hand:gesture', { gesture: 'pinch', landmarks });
        }
      } else {
        // Check if fingers are extended
        const tips   = [INDEX_TIP, MIDDLE_TIP, RING_TIP, PINKY_TIP];
        const bases  = [INDEX_MCP, MIDDLE_MCP, RING_MCP, PINKY_MCP];
        let extended = 0;
        tips.forEach((tip, i) => {
          if (landmarks[tip].y < landmarks[bases[i]].y) extended++;
        });

        if (extended >= 4)      HT.gesture = 'open';
        else if (extended === 1 && tips[0] === INDEX_TIP) HT.gesture = 'point';
        else if (extended === 0) HT.gesture = 'fist';
        else                    HT.gesture = 'partial';
      }
    },

    onHand(cb)    { _listeners.push(cb); },
    onGesture(cb) { _gestureListeners.push(cb); },
    offHand(cb)   { const i = _listeners.indexOf(cb); if (i>=0) _listeners.splice(i,1); }
  };

  return HT;
})();
