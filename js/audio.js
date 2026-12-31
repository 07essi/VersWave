/* Web Audio API 10-band EQ, analyser visualizer, and royalty-free ambient sample generator. */
window.VersAudio = (() => {
  "use strict";

  const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const LABELS = ["32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
  const PRESETS = {
    Flat:       [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "Bass Boost": [6, 5.5, 4, 2, 0.5, 0, 0, 0.5, 1, 1],
    Vocal:      [-2, -1.5, -0.5, 1, 3.5, 4, 3, 1.5, 0, -1],
    Acoustic:   [2.5, 2, 1.5, 0.5, 1, 1.5, 2.5, 3, 2, 1.5],
    Electronic: [4.5, 4, 1.5, -1, -1.5, 0, 1.5, 3, 4, 4.5],
    Rock:       [4, 3, 1.5, -1, -1.5, 0, 2, 3.5, 4, 3.5],
    "Late Night": [-3, -1.5, 0, 1.5, 2, 2, 1, -1, -2.5, -4]
  };

  let ctx = null;
  let source = null;
  let preamp = null;
  let filters = [];
  let analyser = null;
  let audioEl = null;
  let vizMode = "bars";
  let vizCanvas = null;
  let vizRaf = 0;
  let freqData = null;
  let timeData = null;
  let bypassedForCrossOrigin = false;

  function ensureGraph(el) {
    audioEl = el;
    if (ctx || bypassedForCrossOrigin) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      ctx = new AudioCtx();
      source = ctx.createMediaElementSource(el);
      preamp = ctx.createGain();
      preamp.gain.value = 1;
      filters = BANDS.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? "lowshelf" : (idx === BANDS.length - 1 ? "highshelf" : "peaking");
        f.frequency.value = freq;
        f.Q.value = 1.15;
        f.gain.value = 0;
        return f;
      });
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      freqData = new Uint8Array(analyser.frequencyBinCount);
      timeData = new Uint8Array(analyser.fftSize);

      source.connect(preamp);
      let node = preamp;
      for (const f of filters) { node.connect(f); node = f; }
      node.connect(analyser);
      analyser.connect(ctx.destination);
    } catch {
      bypassedForCrossOrigin = true;
    }
  }

  function resume() {
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  }

  function setBand(index, db) {
    const val = Math.max(-12, Math.min(12, Number(db) || 0));
    if (filters[index] && ctx) {
      filters[index].gain.setTargetAtTime(val, ctx.currentTime, 0.02);
    }
  }

  function setGains(arr) {
    BANDS.forEach((_, i) => setBand(i, arr[i] || 0));
  }

  function setPreamp(db) {
    const gain = Math.pow(10, Math.max(-12, Math.min(6, Number(db) || 0)) / 20);
    if (preamp && ctx) preamp.gain.setTargetAtTime(gain, ctx.currentTime, 0.02);
  }

  function setVisualizerCanvas(canvas) {
    vizCanvas = canvas;
    startViz();
  }

  function setVizMode(mode) {
    vizMode = mode;
    if (vizMode === "off" && vizCanvas) {
      const c = vizCanvas.getContext("2d");
      c.clearRect(0, 0, vizCanvas.width, vizCanvas.height);
    }
    startViz();
  }

  function accentRgb() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    if (raw.startsWith("rgb")) return raw;
    return "#2EC4B0";
  }

  function startViz() {
    if (vizRaf) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const render = () => {
      vizRaf = 0;
      if (!vizCanvas || vizMode === "off") return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = vizCanvas.clientWidth || 320;
      const h = vizCanvas.clientHeight || 64;
      if (vizCanvas.width !== Math.round(w * dpr) || vizCanvas.height !== Math.round(h * dpr)) {
        vizCanvas.width = Math.round(w * dpr);
        vizCanvas.height = Math.round(h * dpr);
      }
      const c = vizCanvas.getContext("2d");
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);

      const accent = accentRgb();
      const playing = audioEl && !audioEl.paused && !audioEl.ended;

      if (vizMode === "bars") {
        const count = Math.min(44, Math.max(24, Math.floor(w / 10)));
        const gap = 4;
        const bw = (w - gap * (count - 1)) / count;
        if (analyser && playing && !reduced) analyser.getByteFrequencyData(freqData);
        c.fillStyle = accent;
        for (let i = 0; i < count; i++) {
          const bin = Math.floor((i / count) * (freqData ? freqData.length * 0.72 : 1));
          const norm = analyser && playing && !reduced
            ? freqData[bin] / 255
            : 0.08 + 0.04 * Math.sin(i * 0.55);
          const bh = Math.max(3, norm * (h - 6));
          const x = i * (bw + gap);
          const y = h - bh;
          c.globalAlpha = 0.28 + norm * 0.72;
          c.beginPath();
          c.roundRect(x, y, bw, bh, Math.min(bw / 2, 4));
          c.fill();
        }
        c.globalAlpha = 1;
      } else if (vizMode === "wave") {
        if (analyser && playing && !reduced) analyser.getByteTimeDomainData(timeData);
        c.strokeStyle = accent;
        c.lineWidth = 2.2;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        const mid = h / 2;
        const len = timeData ? timeData.length : 128;
        for (let i = 0; i < len; i++) {
          const x = (i / (len - 1)) * w;
          const v = analyser && playing && !reduced ? (timeData[i] - 128) / 128 : 0.04 * Math.sin(i * 0.14);
          const y = mid + v * (h * 0.44);
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      if (playing && !reduced) vizRaf = requestAnimationFrame(render);
    };
    vizRaf = requestAnimationFrame(render);
  }

  // Synthesizes a warm, copyright-free 18-second stereo ambient chord loop WAV in memory.
  function createSampleTrack() {
    const sr = 22050;
    const dur = 18;
    const samples = sr * dur;
    const buffer = new ArrayBuffer(44 + samples * 2 * 2);
    const view = new DataView(buffer);
    const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples * 4, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples * 4, true);

    const chords = [
      [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
      [110.00, 164.81, 196.00, 246.94, 261.63], // Am9
      [87.31,  130.81, 174.61, 220.00, 261.63], // Fmaj7
      [98.00,  146.83, 196.00, 246.94, 329.63]  // G6
    ];
    const segLen = dur / chords.length;
    let p = 44;
    for (let i = 0; i < samples; i++) {
      const t = i / sr;
      const ci = Math.min(chords.length - 1, Math.floor(t / segLen));
      const lt = t - ci * segLen;
      const env = Math.sin(Math.min(1, lt / 0.9) * Math.PI / 2) *
                  Math.sin(Math.min(1, (segLen - lt) / 0.9) * Math.PI / 2);
      const fade = Math.min(1, t / 0.4) * Math.min(1, (dur - t) / 0.5);
      const pulse = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.5 * t);
      const ch = chords[ci];
      let l = 0, r = 0;
      for (let k = 0; k < ch.length; k++) {
        const f = ch[k];
        const detune = k % 2 === 0 ? 1.0018 : 0.9982;
        const w = 1 / (1 + k * 0.35);
        l += Math.sin(2 * Math.PI * f * t) * w;
        r += Math.sin(2 * Math.PI * f * detune * t + 0.4) * w;
      }
      // soft arpeggiated shimmer note
      const arpNote = ch[(Math.floor(t * 2.0) + ci) % ch.length] * 2;
      const arpT = (t * 2.0) % 1;
      const arpEnv = Math.exp(-arpT * 4.5) * 0.16;
      const arp = Math.sin(2 * Math.PI * arpNote * t) * arpEnv;
      l = Math.max(-0.92, Math.min(0.92, (l * 0.17 * pulse + arp) * env * fade));
      r = Math.max(-0.92, Math.min(0.92, (r * 0.17 * pulse + arp * 0.85) * env * fade));
      view.setInt16(p, Math.round(l * 32767), true); p += 2;
      view.setInt16(p, Math.round(r * 32767), true); p += 2;
    }

    const url = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
    return {
      id: "sample:midnight-drift",
      source: "sample",
      sourceName: "Built-in Demo",
      title: "Midnight Drift (Synth Loop)",
      artist: "VersWave Synth",
      album: "Built-in Soundcheck",
      duration: dur,
      artwork: "",
      format: "WAV 16-BIT",
      url
    };
  }

  return { BANDS, LABELS, PRESETS, ensureGraph, resume, setBand, setGains, setPreamp, setVisualizerCanvas, setVizMode, kickViz: startViz, createSampleTrack };
})();
