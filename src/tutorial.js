// Pixel Enemies - partida tutorial: lo básico, paso a paso, con una flecha y una línea de texto.
// Mapa fijo pequeño contra una máquina que no hace nada. No se guarda (no pisa tu partida).
(function () {
  'use strict';
  const R = window.PERules, M = window.PEMap;
  const $ = (id) => document.getElementById(id);
  const G = () => window.PEGame, S = () => window.PEState;
  const SEED = 'TUTO2';
  let step = 0, info = {}, keep = null;

  // Cada paso: texto corto, a qué apunta la flecha y qué acción lo completa.
  const STEPS = [
    { text: '👆 Toca tu tropa', at: () => info.walker, glow: null,
      done: (ev, x) => ev === 'unit' && x.id === info.walker.id },
    { text: '🟦 Muévela a una casilla azul', at: () => null,
      done: (ev, x) => ev === 'order' && x.a === 'move' && x.u === info.walker.id },
    { text: '🏹 Toca tu arquero y ataca al enemigo en rojo', at: () => info.foe, skip: () => !info.foe,
      done: (ev, x) => ev === 'order' && x.a === 'attack' },
    { text: '🏰 Toca tu ciudad y recluta una tropa (🌾)', at: () => info.city,
      done: (ev, x) => ev === 'order' && x.a === 'recruit' },
    { text: '🏗️ Toca la casilla marcada y construye (🪙)', at: () => info.build, skip: () => !info.build,
      done: (ev, x) => ev === 'order' && x.a === 'build' },
    { text: '🔬 Abre las tecnologías y compra una', at: () => null, glow: 'techs',
      done: (ev, x) => ev === 'order' && x.a === 'tech' },
    { text: '⏭️ Pasa el turno', at: () => null, glow: 'end',
      done: (ev, x) => ev === 'order' && x.a === 'end' },
    { text: '⚔️ Mete una tropa en la ciudad enemiga y espera un turno dentro', at: () => info.enemyCity,
      done: (ev) => ev === 'win' },
  ];

  // Prepara la partida: tus tropas (miliciano, arquero, jinete), un enemigo débil al lado del arquero y su ciudad vacía.
  function setup(game, map) {
    const g = game;
    g.units = g.units.filter(u => u.owner === 0);
    const me = g.players[0];
    me.gold = 20; me.food = 20;
    const city = g.cities.find(c => c.owner === 0), enemyCity = g.cities.find(c => c.owner === 1);
    const walker = g.units.find(u => u.col === city.col && u.row === city.row) || g.units[0];
    const archer = g.units.find(u => u.type === 'arquero');
    // Enemigo a 2 casillas del arquero, en tierra libre, lejos de tus otras tropas.
    const free = (t) => t && !M.TERRAIN[t.terrain].water && !R.unitAt(g, t.col, t.row) && !R.cityAt(g, t.col, t.row);
    const spot = map.tiles.find(t => free(t) && archer && M.distance(t.col, t.row, archer.col, archer.row) === 2
      && g.units.every(u => u === archer || M.distance(t.col, t.row, u.col, u.row) >= 2));
    let foe = null;
    if (spot) {
      foe = { id: g.nextId++, type: 'miliciano', owner: 1, col: spot.col, row: spot.row, hp: 1, moved: false, acted: false, kills: 0, home: null };
      g.units.push(foe);
    }
    // Una casilla de tu territorio donde se pueda construir ya (sin tecnología).
    g.turn = 0;
    const build = map.tiles.find(t => { const o = R.buildOption(g, map, t); return o && !o.problem && R.ownerOfTile(g, t.col, t.row) === city; });
    info = { walker: { id: walker.id, col: walker.col, row: walker.row }, foe, city, enemyCity, build };
    g.tutorial = true;
    return g;
  }

  function show() {
    let s = STEPS[step];
    while (s && s.skip && s.skip()) { step++; s = STEPS[step]; }
    const box = $('tuto');
    document.querySelectorAll('.tuto-glow').forEach(el => el.classList.remove('tuto-glow'));
    if (G()) G().clearPoint();
    if (!s) return;
    box.hidden = false;
    $('tuto-text').textContent = s.text;
    $('tuto-step').textContent = `${step + 1}/${STEPS.length}`;
    if (s.glow) $(s.glow).classList.add('tuto-glow');
    const at = s.at && s.at();
    if (at && G()) {
      // Si apunta a una tropa, sigue a la tropa aunque se haya movido.
      const u = at.id !== undefined ? R.unitById(S().game, at.id) : null;
      G().pointAt(u ? u.col : at.col, u ? u.row : at.row);
    }
  }

  // Lo llama el juego cuando pasa algo (tocar tropa, orden hecha, victoria...).
  function event(ev, x) {
    if (!S().tutorial) return;
    const s = STEPS[step];
    if (ev === 'turn') { show(); return; } // al volver tu turno, se recoloca la flecha
    if (!s || !s.done(ev, x)) return;
    step++;
    if (window.PESound) window.PESound.play('elegir', 0.3);
    if (step >= STEPS.length) { finish(); return; }
    setTimeout(show, 350);
  }

  function finish() {
    $('tuto').hidden = true;
    if (G()) G().clearPoint();
    document.querySelectorAll('.tuto-glow').forEach(el => el.classList.remove('tuto-glow'));
    if (window.PESound) window.PESound.play('victoria');
    window.PEUI.overlay('🎓 ¡Tutorial completado!', '🏰 ⚔️ 🌾 🪙 🔬\n¡Ya sabes lo básico!', 'Volver al menú', '#2f7a3a', () => leave());
  }
  function leave() {
    $('tuto').hidden = true;
    if (G()) G().clearPoint();
    document.querySelectorAll('.tuto-glow').forEach(el => el.classList.remove('tuto-glow'));
    S().tutorial = false;
    if (keep) Object.assign(S(), keep); // el mapa que tenías elegido
    G().startLocal();
    window.PEUI.showMenu();
  }

  function start() {
    step = 0;
    const st = S();
    keep = { size: st.size, type: st.type, abundance: st.abundance, armies: st.armies, fog: st.fog };
    $('overlay').hidden = true; // por si había una ventana de la otra partida
    G().startGame({ seed: SEED, tutorial: true });
    show();
  }

  window.addEventListener('load', () => { $('tuto-exit').onclick = () => leave(); });
  window.PETutorial = { start, setup, event, show, leave, SEED };
})();
