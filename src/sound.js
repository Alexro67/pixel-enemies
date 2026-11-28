// Pixel Enemies - sonidos retro de 8 bits hechos con código (Web Audio), sin archivos.
// PESound.play('espada'), PESound.setMusic(true).
(function () {
  'use strict';
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin guardado */ } };
  let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
  const opts = { sfx: get('pe.sfx', '1') === '1', music: get('pe.music', '1') === '1' };

  // El móvil solo deja sonar después de que la persona toque la pantalla.
  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.16; musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (opts.music) startMusic();
    return true;
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(ev => window.addEventListener(ev, start, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  // Una nota: onda cuadrada/triangular con subida o bajada de tono.
  function tone(at, { f = 440, to = null, dur = 0.1, type = 'square', vol = 0.3, bus = sfxBus, attack = 0.004 }) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(bus);
    o.start(at); o.stop(at + dur + 0.02);
  }
  // Ruido (golpes, explosiones, fuego, agua) con filtro.
  function noise(at, { dur = 0.15, vol = 0.3, freq = 1200, to = null, q = 1, kind = 'lowpass' }) {
    const s = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    flt.type = kind; flt.Q.value = q;
    flt.frequency.setValueAtTime(freq, at);
    if (to) flt.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(flt); flt.connect(g); g.connect(sfxBus);
    s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.02);
  }
  const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // número de nota MIDI -> hercios
  const arp = (t, notes, step, o) => notes.forEach((n, i) => tone(t + i * step, Object.assign({ f: N(n), dur: step * 1.6 }, o)));

  const SFX = {
    toque: (t) => tone(t, { f: 880, dur: 0.04, vol: 0.12 }),
    elegir: (t) => { tone(t, { f: 660, dur: 0.05, vol: 0.14 }); tone(t + 0.05, { f: 990, dur: 0.06, vol: 0.12 }); },
    paso: (t) => noise(t, { dur: 0.05, vol: 0.12, freq: 600, kind: 'bandpass', q: 2 }),
    mover: (t) => { for (let i = 0; i < 3; i++) noise(t + i * 0.09, { dur: 0.05, vol: 0.12, freq: 500 + i * 80, kind: 'bandpass', q: 2 }); },
    barco: (t) => { noise(t, { dur: 0.45, vol: 0.14, freq: 300, to: 900, kind: 'bandpass', q: 0.8 }); },
    espada: (t) => { noise(t, { dur: 0.12, vol: 0.35, freq: 6000, to: 1500, kind: 'highpass' }); tone(t + 0.02, { f: 1500, to: 900, dur: 0.12, vol: 0.12 }); },
    flecha: (t) => { tone(t, { f: 1800, to: 500, dur: 0.18, type: 'triangle', vol: 0.2 }); noise(t + 0.2, { dur: 0.05, vol: 0.25, freq: 900 }); },
    canon: (t) => { noise(t, { dur: 0.5, vol: 0.6, freq: 900, to: 80 }); tone(t, { f: 120, to: 40, dur: 0.35, vol: 0.4 }); },
    fuego: (t) => { noise(t, { dur: 0.6, vol: 0.35, freq: 400, to: 2500, kind: 'bandpass', q: 0.7 }); },
    golpe: (t) => { noise(t, { dur: 0.08, vol: 0.3, freq: 1400 }); tone(t, { f: 180, to: 90, dur: 0.08, vol: 0.25 }); },
    muere: (t) => tone(t, { f: 520, to: 70, dur: 0.45, vol: 0.25 }),
    hundir: (t) => { tone(t, { f: 300, to: 50, dur: 0.7, type: 'triangle', vol: 0.3 }); noise(t, { dur: 0.7, vol: 0.2, freq: 1200, to: 200 }); },
    muro: (t) => { noise(t, { dur: 0.25, vol: 0.45, freq: 700, to: 150 }); tone(t, { f: 90, to: 50, dur: 0.2, vol: 0.3 }); },
    construir: (t) => { [0, 0.12, 0.24].forEach((d, i) => { noise(t + d, { dur: 0.05, vol: 0.3, freq: 2200 }); tone(t + d, { f: 300 + i * 60, dur: 0.05, vol: 0.12 }); }); },
    reclutar: (t) => arp(t, [67, 72, 76], 0.07, { vol: 0.16 }),
    oro: (t) => { tone(t, { f: N(83), dur: 0.06, vol: 0.15 }); tone(t + 0.06, { f: N(88), dur: 0.16, vol: 0.15 }); },
    curar: (t) => arp(t, [72, 76, 79, 84], 0.06, { type: 'triangle', vol: 0.22 }),
    fundar: (t) => arp(t, [60, 64, 67, 72, 76], 0.08, { vol: 0.16 }),
    nivel: (t) => { arp(t, [60, 64, 67, 72], 0.07, { vol: 0.16 }); tone(t + 0.3, { f: N(79), dur: 0.35, vol: 0.18 }); tone(t + 0.3, { f: N(76), dur: 0.35, vol: 0.1, type: 'triangle' }); },
    tecnologia: (t) => arp(t, [69, 73, 76, 81, 85], 0.06, { type: 'triangle', vol: 0.24 }),
    conquista: (t) => { arp(t, [60, 60, 60, 67], 0.12, { vol: 0.18 }); tone(t + 0.5, { f: N(72), dur: 0.5, vol: 0.2 }); tone(t + 0.5, { f: N(64), dur: 0.5, vol: 0.12, type: 'triangle' }); },
    perdida: (t) => arp(t, [67, 63, 60, 55], 0.14, { vol: 0.17 }),
    turno: (t) => { tone(t, { f: N(72), dur: 0.12, vol: 0.14, type: 'triangle' }); tone(t + 0.12, { f: N(79), dur: 0.25, vol: 0.16, type: 'triangle' }); },
    aviso: (t) => { tone(t, { f: N(81), dur: 0.08, vol: 0.14 }); tone(t + 0.12, { f: N(81), dur: 0.08, vol: 0.14 }); },
    legendaria: (t) => { arp(t, [57, 60, 64, 69, 72, 76, 81], 0.07, { type: 'triangle', vol: 0.22 }); noise(t, { dur: 0.6, vol: 0.12, freq: 3000, kind: 'highpass' }); },
    victoria: (t) => { arp(t, [60, 64, 67, 72, 67, 72, 76], 0.11, { vol: 0.18 }); tone(t + 0.8, { f: N(84), dur: 0.8, vol: 0.2 }); tone(t + 0.8, { f: N(76), dur: 0.8, vol: 0.12, type: 'triangle' }); },
    derrota: (t) => { arp(t, [64, 63, 62, 61], 0.2, { vol: 0.16 }); tone(t + 0.8, { f: N(48), dur: 0.9, vol: 0.2, type: 'triangle' }); },
  };

  let lastAt = {};
  function play(name, delay = 0) {
    if (!opts.sfx || !SFX[name] || !start()) return;
    const now = ctx.currentTime;
    if (lastAt[name] && now - lastAt[name] < 0.04 && !delay) return; // no amontonar el mismo sonido
    lastAt[name] = now;
    try { SFX[name](now + 0.01 + delay); } catch (e) { /* sin sonido */ }
  }

  // --- Música: una pieza medieval de unos 2 minutos, en varias partes, que se repite -------------
  // Cada compás: [melodía (8 corcheas; 0 = silencio, -1 = sigue la nota anterior), nota del bajo]
  const A1 = [
    [[62, -1, 65, 67, 69, -1, 67, 65], 50], [[64, -1, 62, 60, 62, -1, -1, 0], 48],
    [[62, -1, 65, 67, 69, -1, 72, 71], 50], [[69, 67, 65, 64, 62, -1, -1, 0], 50],
    [[69, -1, 72, -1, 74, 72, 71, 69], 53], [[67, -1, 65, 67, 69, -1, -1, 0], 48],
    [[65, 67, 69, 65, 64, -1, 60, -1], 46], [[62, -1, 64, 61, 62, -1, -1, 0], 50],
  ];
  const A2 = [
    [[62, -1, 65, 67, 69, -1, 67, 65], 50], [[64, 62, 64, 65, 67, -1, -1, 0], 48],
    [[69, -1, 72, 74, 72, 71, 69, 67], 53], [[65, -1, 64, 62, 64, -1, -1, 0], 45],
    [[62, 65, 69, -1, 67, 65, 64, 62], 50], [[60, -1, 62, 64, 65, -1, 67, -1], 48],
    [[69, 67, 65, 64, 62, -1, 61, -1], 45], [[62, -1, -1, -1, 0, 0, 0, 0], 50],
  ];
  const B = [ // parte alegre (fa mayor)
    [[72, -1, 69, 72, 74, -1, 72, 69], 53], [[67, -1, 64, 67, 72, -1, -1, 0], 48],
    [[70, -1, 69, 67, 65, -1, 67, 69], 46], [[67, -1, -1, 0, 64, 65, 67, -1], 48],
    [[72, -1, 74, 76, 77, -1, 76, 74], 53], [[72, -1, 69, 67, 69, -1, -1, 0], 50],
    [[70, 69, 67, 65, 64, -1, 65, 67], 46], [[69, -1, -1, -1, 67, -1, 64, -1], 45],
  ];
  const C = [ // parte tranquila: notas largas y el bajo en arpegio
    [[74, -1, -1, -1, 72, -1, -1, -1], 50], [[69, -1, -1, -1, 67, -1, -1, -1], 48],
    [[65, -1, -1, -1, 67, -1, 69, -1], 46], [[64, -1, -1, -1, -1, -1, 0, 0], 45],
    [[74, -1, -1, -1, 76, -1, 77, -1], 50], [[76, -1, 74, -1, 72, -1, -1, -1], 48],
    [[70, -1, 69, -1, 67, -1, 65, -1], 46], [[64, -1, -1, -1, 61, -1, -1, -1], 45],
  ];
  const D = [ // marcha: más ritmo y tambor en cada tiempo
    [[69, 69, 72, 69, 74, -1, 72, 69], 50], [[67, 67, 69, 67, 65, -1, 64, -1], 48],
    [[65, 65, 69, 65, 72, -1, 70, 69], 46], [[67, -1, 69, -1, 64, -1, -1, 0], 45],
    [[69, 69, 72, 69, 74, -1, 77, 76], 50], [[74, -1, 72, -1, 71, -1, 69, -1], 43],
    [[70, -1, 69, -1, 67, -1, 65, -1], 46], [[62, -1, -1, -1, -1, -1, 0, 0], 50],
  ];
  // Orden de las partes y cómo suena cada una (instrumento, tambor, arpegio, voz doble).
  const PLAN = [
    { bars: A1, lead: 'square', drum: [0, 4] },
    { bars: A2, lead: 'square', drum: [0, 4], dbl: true },
    { bars: B, lead: 'triangle', drum: [0, 3, 4, 6], arp: true },
    { bars: C, lead: 'triangle', drum: [], arp: true },
    { bars: D, lead: 'square', drum: [0, 2, 4, 6] },
    { bars: A2, lead: 'triangle', drum: [0, 4], arp: true },
    { bars: B, lead: 'square', drum: [0, 3, 4, 6], dbl: true },
    { bars: A1, lead: 'square', drum: [0, 4] },
  ];
  const SONG = PLAN.flatMap(part => part.bars.map(bar => ({ bar, part })));
  const BEAT = 0.24; // segundos por corchea
  let musicOn = false, nextBar = 0, barIdx = 0, timer = null;
  function scheduleBar(at, { bar: [mel, bass], part }) {
    const lv = part.lead === 'triangle' ? 0.3 : 0.18;
    for (let i = 0; i < mel.length; i++) {
      const n = mel[i]; if (n <= 0) continue;
      let len = 1; while (mel[i + len] === -1) len++;
      tone(at + i * BEAT, { f: N(n), dur: len * BEAT * 0.92, type: part.lead, vol: lv, bus: musicBus, attack: 0.01 });
      if (part.dbl) tone(at + i * BEAT, { f: N(n - 12), dur: len * BEAT * 0.9, type: 'triangle', vol: 0.14, bus: musicBus, attack: 0.01 });
    }
    if (part.arp) { // el bajo hace arpegio: fundamental, quinta, octava, quinta
      [0, 7, 12, 7, 0, 7, 12, 7].forEach((d, k) => tone(at + k * BEAT, { f: N(bass + d), dur: BEAT * 0.9, type: 'triangle', vol: 0.32, bus: musicBus, attack: 0.01 }));
    } else {
      for (let k = 0; k < 4; k++) tone(at + k * 2 * BEAT, { f: N(bass - (k % 2 ? 0 : 12)), dur: BEAT * 1.6, type: 'triangle', vol: 0.5, bus: musicBus, attack: 0.01 });
    }
    part.drum.forEach(k => {
      const s = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; flt.type = 'lowpass'; flt.frequency.value = k % 4 ? 900 : 300;
      g.gain.setValueAtTime(k % 4 ? 0.25 : 0.5, at + k * BEAT); g.gain.exponentialRampToValueAtTime(0.0001, at + k * BEAT + 0.12);
      s.connect(flt); flt.connect(g); g.connect(musicBus); s.start(at + k * BEAT); s.stop(at + k * BEAT + 0.15);
    });
  }
  function pump() {
    if (!musicOn || !ctx) return;
    while (nextBar < ctx.currentTime + 1.2) {
      scheduleBar(nextBar, SONG[barIdx % SONG.length]);
      nextBar += 8 * BEAT; barIdx++;
      if (barIdx % SONG.length === 0) nextBar += 16 * BEAT; // un respiro al acabar la pieza
    }
  }
  function startMusic() {
    if (musicOn || !ctx) return;
    musicOn = true; nextBar = ctx.currentTime + 0.3; barIdx = 0;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.16, ctx.currentTime);
    pump(); timer = setInterval(pump, 300);
  }
  function stopMusic() {
    musicOn = false; clearInterval(timer);
    if (!ctx) return;
    // Lo que ya estaba programado se apaga poco a poco.
    musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    setTimeout(() => { if (!musicOn && ctx) { musicBus.disconnect(); musicBus = ctx.createGain(); musicBus.gain.value = 0.16; musicBus.connect(master); } }, 800);
  }

  window.PESound = {
    play,
    get sfx() { return opts.sfx; },
    get musicOn() { return opts.music; },
    setSfx(v) { opts.sfx = !!v; set('pe.sfx', v ? '1' : '0'); if (v) play('toque'); },
    setMusic(v) { opts.music = !!v; set('pe.music', v ? '1' : '0'); if (v) { if (start()) startMusic(); } else stopMusic(); },
  };
})();
