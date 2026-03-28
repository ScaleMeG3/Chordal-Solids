/* ═══════════════════════════════════════════════════════════
   CHORDAL SOLIDS — MIDI MANAGER
   Web MIDI API integration
═══════════════════════════════════════════════════════════ */
var CS = window.CS = (window.CS || {});

CS.MidiManager = (function () {
  'use strict';

  let _midiAccess = null;
  let _listeners  = [];
  let _noteOnListeners  = [];
  let _noteOffListeners = [];
  let _ccListeners      = [];

  const MM = {
    available: false,
    inputs:  [],
    outputs: [],

    async init() {
      if (!navigator.requestMIDIAccess) {
        console.warn('[MIDI] Web MIDI API not supported in this browser');
        return false;
      }
      try {
        _midiAccess = await navigator.requestMIDIAccess({ sysex: false });
        MM.available = true;
        MM._scanPorts();
        _midiAccess.onstatechange = () => MM._scanPorts();
        console.log('[MIDI] initialized — inputs:', MM.inputs.length, 'outputs:', MM.outputs.length);
        return true;
      } catch (err) {
        console.warn('[MIDI] Access denied:', err);
        return false;
      }
    },

    _scanPorts() {
      MM.inputs  = [];
      MM.outputs = [];
      if (!_midiAccess) return;

      _midiAccess.inputs.forEach((input) => {
        MM.inputs.push(input);
        input.onmidimessage = MM._handleMessage;
      });

      _midiAccess.outputs.forEach((output) => {
        MM.outputs.push(output);
      });

      console.log('[MIDI] Ports updated — inputs:', MM.inputs.length, 'outputs:', MM.outputs.length);
      if (CS.App) CS.App.emit('midi:ports-updated', { inputs: MM.inputs, outputs: MM.outputs });
    },

    _handleMessage(event) {
      const [status, data1, data2] = event.data;
      const type    = status & 0xF0;
      const channel = status & 0x0F;

      const msg = { type, channel, data1, data2, raw: event.data, timeStamp: event.timeStamp };

      _listeners.forEach(cb => { try { cb(msg); } catch(e){} });

      if (type === 0x90 && data2 > 0) { // Note On
        _noteOnListeners.forEach(cb => { try { cb(data1, data2 / 127, channel); } catch(e){} });
        if (CS.App) CS.App.emit('midi:note-on', { note: data1, velocity: data2 / 127, channel });
      } else if (type === 0x80 || (type === 0x90 && data2 === 0)) { // Note Off
        _noteOffListeners.forEach(cb => { try { cb(data1, channel); } catch(e){} });
        if (CS.App) CS.App.emit('midi:note-off', { note: data1, channel });
      } else if (type === 0xB0) { // Control Change
        _ccListeners.forEach(cb => { try { cb(data1, data2 / 127, channel); } catch(e){} });
        if (CS.App) CS.App.emit('midi:cc', { cc: data1, value: data2 / 127, channel });
      }
    },

    onMessage(cb)  { _listeners.push(cb); },
    onNoteOn(cb)   { _noteOnListeners.push(cb); },
    onNoteOff(cb)  { _noteOffListeners.push(cb); },
    onCC(cb)       { _ccListeners.push(cb); },

    offMessage(cb) { _listeners = _listeners.filter(f => f !== cb); },
    offNoteOn(cb)  { _noteOnListeners = _noteOnListeners.filter(f => f !== cb); },
    offNoteOff(cb) { _noteOffListeners = _noteOffListeners.filter(f => f !== cb); },

    // Send MIDI to output
    send(outputIndex, data) {
      if (MM.outputs[outputIndex]) {
        MM.outputs[outputIndex].send(data);
      }
    },

    sendNoteOn(outputIndex, note, velocity = 64, channel = 0) {
      MM.send(outputIndex, [0x90 | channel, note, velocity]);
    },

    sendNoteOff(outputIndex, note, channel = 0) {
      MM.send(outputIndex, [0x80 | channel, note, 0]);
    },

    getInputNames()  { return MM.inputs.map(i => i.name); },
    getOutputNames() { return MM.outputs.map(o => o.name); }
  };

  return MM;
})();
