/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — PLATONIC SOLIDS VIEWER
   Three.js 3D scene with 5 Platonic solids, one per chord.
   Each solid pulses on chord trigger, hand-tracking support.
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.SolidsViewer = (function () {
  'use strict';

  let _renderer, _scene, _camera, _animFrame;
  let _container;
  let _solids = [];   // { mesh, chord, color, targetScale, baseScale }
  let _clock;
  let _mouse = { x: 0, y: 0 };
  let _isDragging = false;
  let _prevMouse  = { x: 0, y: 0 };

  const CHORD_DATA = [
    { key: 'C',  notes: [48, 52, 55], color: 0xff6b6b, geomFn: () => new THREE.TetrahedronGeometry(1.0, 0),  name: 'Tetrahedron'  },
    { key: 'F',  notes: [53, 57, 60], color: 0xffd93d, geomFn: () => new THREE.BoxGeometry(1.4, 1.4, 1.4),  name: 'Cube'         },
    { key: 'G',  notes: [55, 59, 62], color: 0x6bcb77, geomFn: () => new THREE.OctahedronGeometry(1.1, 0),  name: 'Octahedron'   },
    { key: 'Am', notes: [57, 60, 64], color: 0x4d96ff, geomFn: () => new THREE.DodecahedronGeometry(1.0, 0), name: 'Dodecahedron' },
    { key: 'Dm', notes: [50, 53, 57], color: 0xc77dff, geomFn: () => new THREE.IcosahedronGeometry(1.0, 0),  name: 'Icosahedron'  }
  ];

  // ── Init ─────────────────────────────────────────────────
  function init() {
    _container = document.getElementById('solids-viewport');
    if (!_container || typeof THREE === 'undefined') {
      console.warn('[SolidsViewer] Three.js not loaded or container missing');
      return;
    }

    const W = _container.clientWidth  || 240;
    const H = _container.clientHeight || 180;

    // Renderer
    _renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    _renderer.setSize(W, H);
    _renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    _renderer.setClearColor(0x000000, 0);
    _container.appendChild(_renderer.domElement);

    // Scene + camera
    _scene  = new THREE.Scene();
    _camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 100);
    _camera.position.set(0, 0, 12);

    // Lighting
    const ambient = new THREE.AmbientLight(0x223366, 1.5);
    _scene.add(ambient);

    const point1 = new THREE.PointLight(0x00d4ff, 3, 20);
    point1.position.set(5, 5, 5);
    _scene.add(point1);

    const point2 = new THREE.PointLight(0x9000ff, 2, 20);
    point2.position.set(-5, -3, 3);
    _scene.add(point2);

    // Build solids in a row
    _buildSolids();

    // Starfield particles
    _addStarParticles();

    // Clock
    _clock = new THREE.Clock();

    // Resize observer
    const ro = new ResizeObserver(_onResize);
    ro.observe(_container);

    // Mouse / touch events
    _renderer.domElement.addEventListener('mousedown',  _onMouseDown);
    _renderer.domElement.addEventListener('mousemove',  _onMouseMove);
    _renderer.domElement.addEventListener('mouseup',    _onMouseUp);
    _renderer.domElement.addEventListener('click',      _onClick);
    _renderer.domElement.addEventListener('touchstart', _onTouchStart, { passive: false });
    _renderer.domElement.addEventListener('touchmove',  _onTouchMove,  { passive: false });
    _renderer.domElement.addEventListener('touchend',   _onTouchEnd);

    // Hand tracking listener
    if (CS.HandTracking) {
      CS.HandTracking.onHand(_onHandData);
    }

    // Chord row clicks in the palette
    document.querySelectorAll('.chord-row').forEach((row, i) => {
      row.addEventListener('click', () => _triggerChord(i));
    });

    _startAnimation();
    console.log('[SolidsViewer] initialized');
  }

  // ── Build solids ─────────────────────────────────────────
  function _buildSolids() {
    const N     = CHORD_DATA.length;
    const gap   = 3.2;
    const total = (N - 1) * gap;

    CHORD_DATA.forEach((data, i) => {
      const geom = data.geomFn();

      // Wireframe + solid combo
      const wireMat = new THREE.MeshBasicMaterial({
        color:       data.color,
        wireframe:   true,
        transparent: true,
        opacity:     0.6
      });

      const solidMat = new THREE.MeshPhongMaterial({
        color:       data.color,
        emissive:    data.color,
        emissiveIntensity: 0.15,
        transparent: true,
        opacity:     0.25,
        shininess:   80
      });

      const wireMesh   = new THREE.Mesh(geom, wireMat);
      const solidMesh  = new THREE.Mesh(geom.clone(), solidMat);
      const group      = new THREE.Group();
      group.add(solidMesh);
      group.add(wireMesh);

      group.position.x = i * gap - total / 2;
      group.userData   = { index: i, chordData: data };

      _scene.add(group);

      _solids.push({
        group,
        wireMat, solidMat,
        chord:       data.key,
        notes:       data.notes,
        color:       data.color,
        baseScale:   1.0,
        targetScale: 1.0,
        rotSpeed:    { x: 0.003 + i * 0.001, y: 0.005 + i * 0.002 },
        phase:       i * (Math.PI * 2 / N),
        pulseTime:   0
      });
    });
  }

  function _addStarParticles() {
    const geometry = new THREE.BufferGeometry();
    const count    = 300;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3]     = (Math.random() - 0.5) * 60;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 60;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat  = new THREE.PointsMaterial({ color: 0xaaccff, size: 0.08, transparent: true, opacity: 0.6 });
    const pts  = new THREE.Points(geometry, mat);
    _scene.add(pts);
  }

  // ── Animation ────────────────────────────────────────────
  function _startAnimation() {
    cancelAnimationFrame(_animFrame);
    _tick();
  }

  function _tick() {
    _animFrame = requestAnimationFrame(_tick);
    const elapsed = _clock.getElapsedTime();
    const delta   = _clock.getDelta ? _clock.getDelta() : 0.016;

    _solids.forEach((s, i) => {
      // Continuous rotation
      s.group.rotation.x += s.rotSpeed.x;
      s.group.rotation.y += s.rotSpeed.y;

      // Ambient float
      s.group.position.y = Math.sin(elapsed * 0.5 + s.phase) * 0.12;

      // Pulse decay
      if (s.pulseTime > 0) {
        s.pulseTime = Math.max(0, s.pulseTime - 0.04);
        const p = s.pulseTime;
        s.targetScale = 1 + p * 0.5;
        s.wireMat.opacity    = 0.6 + p * 0.4;
        s.solidMat.emissiveIntensity = 0.15 + p * 0.85;
        s.solidMat.opacity   = 0.25 + p * 0.4;
      } else {
        s.targetScale = 1.0;
        s.wireMat.opacity    = 0.6;
        s.solidMat.emissiveIntensity = 0.15;
        s.solidMat.opacity   = 0.25;
      }

      // Smooth scale
      const cur = s.group.scale.x;
      const ns  = cur + (s.targetScale - cur) * 0.12;
      s.group.scale.setScalar(ns);
    });

    _renderer.render(_scene, _camera);
  }

  // ── Chord trigger ────────────────────────────────────────
  function _triggerChord(index) {
    if (index < 0 || index >= _solids.length) return;
    const s = _solids[index];
    s.pulseTime = 1.0;

    // Play chord audio
    if (CS.AudioEngine) {
      const octave  = CS.App ? (CS.App.state.octave || 4) : 4;
      const offset  = (octave - 4) * 12;
      CS.AudioEngine.playChord(s.notes.map(n => n + offset), 1.0);
    }

    // Emit event
    if (CS.App) CS.App.emit('chord:play', { key: s.chord, notes: s.notes, solidIndex: index });

    // Highlight chord row
    document.querySelectorAll('.chord-row').forEach((row, i) => {
      row.classList.toggle('playing', i === index);
    });
    setTimeout(() => {
      document.querySelectorAll('.chord-row').forEach(row => row.classList.remove('playing'));
    }, 1200);

    console.log('[SolidsViewer] Chord triggered:', s.chord);
  }

  // ── Raycasting ───────────────────────────────────────────
  const _raycaster = (() => {
    if (typeof THREE !== 'undefined') return new THREE.Raycaster();
    return null;
  })();
  const _mouseNDC = (() => {
    if (typeof THREE !== 'undefined') return new THREE.Vector2();
    return null;
  })();

  function _getIntersected(event) {
    if (!_raycaster || !_mouseNDC || !_container) return null;
    const rect = _container.getBoundingClientRect();
    _mouseNDC.x = ((event.clientX - rect.left) / rect.width)  * 2 - 1;
    _mouseNDC.y = -((event.clientY - rect.top)  / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_mouseNDC, _camera);
    const meshes = _solids.flatMap(s => s.group.children);
    const hits   = _raycaster.intersectObjects(meshes);
    if (!hits.length) return null;
    const hitGroup = hits[0].object.parent;
    return _solids.find(s => s.group === hitGroup) || null;
  }

  // ── Mouse / Touch events ─────────────────────────────────
  function _onMouseDown(e) {
    _isDragging = false;
    _prevMouse  = { x: e.clientX, y: e.clientY };
  }

  function _onMouseMove(e) {
    _mouse = { x: e.clientX, y: e.clientY };
    const dx = Math.abs(e.clientX - _prevMouse.x);
    const dy = Math.abs(e.clientY - _prevMouse.y);
    if (dx > 4 || dy > 4) {
      _isDragging = true;
      // Rotate camera on drag
      _camera.position.x += (e.movementX || 0) * -0.02;
      _camera.position.y += (e.movementY || 0) *  0.02;
      _camera.lookAt(0, 0, 0);
    }
  }

  function _onMouseUp() { _isDragging = false; }

  function _onClick(e) {
    if (_isDragging) return;
    const hit = _getIntersected(e);
    if (hit) _triggerChord(_solids.indexOf(hit));
  }

  function _onTouchStart(e) { e.preventDefault(); _prevMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }
  function _onTouchMove(e)  { e.preventDefault(); }
  function _onTouchEnd(e)   {
    const dx = Math.abs(e.changedTouches[0].clientX - _prevMouse.x);
    const dy = Math.abs(e.changedTouches[0].clientY - _prevMouse.y);
    if (dx < 10 && dy < 10) {
      _onClick({ clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY });
    }
  }

  // ── Hand tracking ────────────────────────────────────────
  function _onHandData(handData) {
    if (!handData || !_container) return;
    const { center, gesture, pinchDist } = handData;

    if (gesture === 'pinch') {
      // Grab nearest solid and spin it
      const ndcX = center.x * 2 - 1;
      const ndcY = -(center.y) * 2 + 1;
      _solids.forEach(s => {
        const projX = s.group.position.x / 12;
        if (Math.abs(projX - ndcX) < 0.3) {
          s.rotSpeed.x += 0.01;
          s.rotSpeed.y += 0.015;
        }
      });
    } else if (gesture === 'open') {
      // Slow rotation on open hand
      _solids.forEach(s => {
        s.rotSpeed.x = Math.max(0.001, s.rotSpeed.x * 0.95);
        s.rotSpeed.y = Math.max(0.002, s.rotSpeed.y * 0.95);
      });
    }
  }

  // ── Resize ───────────────────────────────────────────────
  function _onResize() {
    if (!_container || !_renderer) return;
    const W = _container.clientWidth;
    const H = _container.clientHeight;
    _camera.aspect = W / H;
    _camera.updateProjectionMatrix();
    _renderer.setSize(W, H);
  }

  // ── Public API ───────────────────────────────────────────
  return {
    init,
    triggerChord: _triggerChord,
    getSolids:    () => _solids
  };
})();
