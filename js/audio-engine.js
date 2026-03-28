/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — AUDIO ENGINE
   Wraps Tone.js for transport, synths, effects routing
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.AudioEngine = (function () {
  'use strict';

  let _initialized = false;
  let _masterGain, _masterCompressor, _masterReverb;
  let _chordSynth;
  let _callbacksOnStep = [];
  let _callbacksOnBeat  = [];

  // Public API
  const AE = {
    bpm: 120,
    isPlaying: false,
    isRecording: false,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: 8,   // bars
    currentBar: 0,
    currentBeat: 0,
    currentTick: 0,

    // ── init ──────────────────────────────────────────────
    async init() {
      if (_initialized) return;

      await Tone.start();
      Tone.getContext().lookAhead = 0.05;

      // Master chain: Gain → Compressor → Destination
      _masterCompressor = new Tone.Compressor(-18, 4).toDestination();
      _masterGain       = new Tone.Gain(0.8).connect(_masterCompressor);

      // Chord synth (PolySynth) for Platonic solid playback
      _chordSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope:   { attack: 0.04, decay: 0.2, sustain: 0.6, release: 1.2 },
        volume: -6
      }).connect(_masterGain);

      // Transport callbacks
      Tone.Transport.scheduleRepeat((time) => {
        const pos   = Tone.Transport.position.split(':');
        AE.currentBar  = parseInt(pos[0]);
        AE.currentBeat = parseInt(pos[1]);
        AE.currentTick = parseFloat(pos[2]).toFixed(2);

        _callbacksOnStep.forEach(cb => { try { cb(time, AE.currentBar, AE.currentBeat, AE.currentTick); } catch(e){} });
        if (AE.currentTick < 0.05) {
          _callbacksOnBeat.forEach(cb => { try { cb(time, AE.currentBar, AE.currentBeat); } catch(e){} });
        }

        // Loop handling
        if (AE.loopEnabled) {
          if (AE.currentBar >= AE.loopEnd) {
            Tone.Transport.position = `${AE.loopStart}:0:0`;
          }
        }
      }, '16n');

      Tone.Transport.bpm.value = AE.bpm;
      _initialized = true;
      console.log('[AudioEngine] initialized at', AE.bpm, 'BPM');
    },

    // ── Transport ─────────────────────────────────────────
    play() {
      if (!_initialized) return;
      Tone.Transport.start();
      AE.isPlaying = true;
    },

    pause() {
      if (!_initialized) return;
      Tone.Transport.pause();
      AE.isPlaying = false;
    },

    stop() {
      if (!_initialized) return;
      Tone.Transport.stop();
      Tone.Transport.position = '0:0:0';
      AE.isPlaying = false;
      AE.isRecording = false;
      AE.currentBar = 0; AE.currentBeat = 0; AE.currentTick = 0;
    },

    rewind() {
      const wasPlaying = AE.isPlaying;
      Tone.Transport.stop();
      Tone.Transport.position = '0:0:0';
      AE.currentBar = 0; AE.currentBeat = 0; AE.currentTick = 0;
      if (wasPlaying) Tone.Transport.start();
    },

    setBpm(bpm) {
      AE.bpm = Math.max(20, Math.min(300, bpm));
      if (_initialized) Tone.Transport.bpm.value = AE.bpm;
    },

    setMasterVolume(val) { // 0-1
      if (_masterGain) _masterGain.gain.rampTo(val, 0.05);
    },

    setLoop(enabled, start, end) {
      AE.loopEnabled = enabled;
      if (start !== undefined) AE.loopStart = start;
      if (end   !== undefined) AE.loopEnd   = end;
    },

    // ── Step / Beat callbacks ──────────────────────────────
    onStep(cb)  { _callbacksOnStep.push(cb); },
    onBeat(cb)  { _callbacksOnBeat.push(cb); },
    offStep(cb) { _callbacksOnStep = _callbacksOnStep.filter(f => f !== cb); },
    offBeat(cb) { _callbacksOnBeat = _callbacksOnBeat.filter(f => f !== cb); },

    // ── Master bus ────────────────────────────────────────
    getMasterGain()       { return _masterGain; },
    getMasterCompressor() { return _masterCompressor; },

    // ── Chord playback (Platonic Solid clicks) ────────────
    playChord(midiNotes, durationSec = 1.0) {
      if (!_initialized || !_chordSynth) return;
      const now   = Tone.now();
      const freqs = midiNotes.map(n => Tone.Frequency(n, 'midi').toFrequency());
      _chordSynth.triggerAttackRelease(freqs, durationSec, now);
    },

    playNote(midiNote, durationSec = 0.5, velocity = 0.8) {
      if (!_initialized || !_chordSynth) return;
      const now  = Tone.now();
      const freq = Tone.Frequency(midiNote, 'midi').toFrequency();
      _chordSynth.triggerAttackRelease(freq, durationSec, now, velocity);
    },

    // ── Instrument factory ────────────────────────────────
    createSampler(urls, baseUrl, onLoad) {
      const sampler = new Tone.Sampler({ urls, baseUrl, onload: onLoad });
      sampler.connect(_masterGain);
      return sampler;
    },

    createDrumSynths() {
      // Returns a set of Tone.js synths for each drum type
      const out = {};

      out.kick = new Tone.MembraneSynth({
        pitchDecay: 0.04, octaves: 8,
        envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 }
      }).connect(_masterGain);

      out.snare = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.08 }
      }).connect(_masterGain);

      out.hihatC = new Tone.MetalSynth({
        frequency: 400, envelope: { attack: 0.001, decay: 0.05, release: 0.01 },
        harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5
      }).connect(_masterGain);
      out.hihatC.volume.value = -8;

      out.hihatO = new Tone.MetalSynth({
        frequency: 400, envelope: { attack: 0.001, decay: 0.3, release: 0.1 },
        harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5
      }).connect(_masterGain);
      out.hihatO.volume.value = -10;

      out.tom1 = new Tone.MembraneSynth({
        pitchDecay: 0.06, octaves: 4,
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 }
      }).connect(_masterGain);

      out.tom2 = new Tone.MembraneSynth({
        pitchDecay: 0.06, octaves: 4,
        envelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.12 }
      }).connect(_masterGain);

      out.clap = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.005, decay: 0.1, sustain: 0, release: 0.05 }
      }).connect(_masterGain);
      out.clap.volume.value = -4;

      out.rimshot = new Tone.MetalSynth({
        frequency: 800, envelope: { attack: 0.001, decay: 0.04, release: 0.01 },
        harmonicity: 2, modulationIndex: 8, resonance: 5000, octaves: 0.5
      }).connect(_masterGain);
      out.rimshot.volume.value = -6;

      return out;
    },

    createPolySynth() {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.02, decay: 0.1, sustain: 0.7, release: 0.5 }
      }).connect(_masterGain);
      return synth;
    },

    createChannel() {
      // A Tone.Channel provides volume + pan + mute/solo
      const ch = new Tone.Channel(0, 0).connect(_masterGain);
      return ch;
    },

    createReverb(decay = 2.5, wet = 0.3) {
      const r = new Tone.Reverb({ decay, wet }).connect(_masterGain);
      return r;
    },

    createDelay(delayTime = '8n', feedback = 0.3, wet = 0.3) {
      const d = new Tone.FeedbackDelay({ delayTime, feedback, wet }).connect(_masterGain);
      return d;
    },

    createChorus(freq = 1.5, depth = 0.5, wet = 0.5) {
      const c = new Tone.Chorus({ frequency: freq, depth, wet }).connect(_masterGain);
      return c;
    },

    createDistortion(distortion = 0.4, wet = 0.5) {
      const d = new Tone.Distortion({ distortion, wet }).connect(_masterGain);
      return d;
    },

    createEQ(low = 0, mid = 0, high = 0) {
      const eq = new Tone.EQ3({ low, mid, high }).connect(_masterGain);
      return eq;
    },

    createCompressor(threshold = -20, ratio = 4) {
      const c = new Tone.Compressor({ threshold, ratio }).connect(_masterGain);
      return c;
    },

    // ── Scheduling ────────────────────────────────────────
    scheduleNote(time, midiNote, duration, synth, velocity = 0.8) {
      if (!synth) return;
      const freq = Tone.Frequency(midiNote, 'midi').toFrequency();
      synth.triggerAttackRelease(freq, duration, time, velocity);
    },

    now() { return Tone.now(); },

    positionToSeconds(bar, beat = 0) {
      return Tone.Time(`${bar}:${beat}:0`).toSeconds();
    },

    get transport() { return Tone.Transport; }
  };

  return AE;
})();
