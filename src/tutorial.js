// Pixel Enemies - partida tutorial: lo importante, paso a paso, con una flecha y una línea de texto.
// Mapa fijo pequeño contra una máquina que no hace nada. No se guarda (no pisa tu partida).
// Los textos llevan iconos: {oro}, {comida}... (ver src/icons.js).
(function () {
  'use strict';
  const R = window.PERules, M = window.PEMap;
  const $ = (id) => document.getElementById(id);
  const G = () => window.PEGame, S = () => window.PEState;
  const SEED = 'TUTO2';
  let step = 0, info = {}, keep = null;
  const own = (t) => { const c = R.ownerOfTile(S().game, t.col, t.row); return c && c.owner === 0; };
  // Una casilla tuya donde ya se puede hacer un camino (para el paso del camino).
  const roadSpot = () => S().map.tiles.find(t => own(t) && R.canOfferRoad(S().game, S().map, t) && !R.roadProblem(S().game, S().map, t));

  // Cada paso: texto corto, a qué apunta la flecha (o qué botón brilla) y qué lo completa.
  // ok: paso de solo leer, con botón "Vale".
  const STEPS = [
    { text: '{ciudad} Gana quien conquiste todas las ciudades enemigas. ¡Vamos a aprender!', ok: true },
    { text: '{dedo} Toca tu tropa', at: () => info.walker, done: (ev, x) => ev === 'unit' && x.id === info.walker.id },
    { text: '{mover} Muévela a una casilla azul', done: (ev, x) => ev === 'order' && x.a === 'move' && x.u === info.walker.id },
    { text: '{alcance} Toca tu arquero y ataca al enemigo en rojo {enemigo}', at: () => info.foe, skip: () => !info.foe,
      done: (ev, x) => ev === 'order' && x.a === 'attack' },
    { text: '{vida} El número rojo es el daño que harás. Mira antes de atacar.', ok: true },
    { text: '{vida} Tu jinete está herido: tócalo y cúralo', at: () => info.rider, skip: () => !info.rider,
      done: (ev, x) => ev === 'order' && x.a === 'heal' },
    { text: '{ciudad} Toca tu ciudad y recluta una tropa. Cuestan {comida}', at: () => info.city,
      done: (ev, x) => ev === 'order' && x.a === 'recruit' },
    { text: '{construir} Toca el trigo y construye una granja. Cuesta {oro}', at: () => info.build, skip: () => !info.build,
      done: (ev, x) => ev === 'order' && x.a === 'build' },
    { text: '{nivel} Con edificios, la ciudad sube de nivel: tócala y pulsa {subir}', at: () => info.city,
      done: (ev, x) => ev === 'order' && x.a === 'nivel' },
    { text: '{tecnologia} Abre las tecnologías y compra Caza y caminos', glow: 'techs',
      done: (ev, x) => ev === 'order' && x.a === 'tech' && x.id === 'caza' },
    { text: '{camino} Toca la casilla marcada y haz un camino', at: () => roadSpot(), skip: () => !roadSpot(),
      done: (ev, x) => ev === 'order' && x.a === 'road' },
    { text: '{camino} Cada ciudad unida a la capital con caminos da +1 {oro}', ok: true },
    { text: '{bandera} Toca el colono y funda una ciudad nueva', at: () => info.settler, skip: () => !info.settler,
      done: (ev, x) => ev === 'order' && x.a === 'found' },
    { text: '{info} ¿Dudas? Toca {info} abajo para leer la explicación de lo que tocas', ok: true },
    { text: '{pasar} Pasa el turno. Al volver cobrarás {oro} y {comida}', glow: 'end',
      done: (ev, x) => ev === 'order' && x.a === 'end' },
    { text: '{ataque} Mete una tropa en la ciudad enemiga y espera un turno dentro', at: () => info.enemyCity,
      done: (ev) => ev === 'win' },
  ];

  // Prepara la partida: tus tropas (miliciano, arquero, jinete herido y un colono), un enemigo débil
  // al lado del arquero y su ciudad vacía.
  function setup(game, map) {
    const g = game;
    g.units = g.units.filter(u => u.owner === 0);
    const me = g.players[0];
    me.gold = 40; me.food = 30;
    const city = g.cities.find(c => c.owner === 0), enemyCity = g.cities.find(c => c.owner === 1);
    const walker = g.units.find(u => u.col === city.col && u.row === city.row) || g.units[0];
    const archer = g.units.find(u => u.type === 'arquero'), rider = g.units.find(u => u.type === 'jinete');
    if (rider) rider.hp = 5;
    const free = (t) => t && !M.TERRAIN[t.terrain].water && !R.unitAt(g, t.col, t.row) && !R.cityAt(g, t.col, t.row);
    // Enemigo a 2 casillas del arquero, lejos de tus otras tropas (con 1 de vida: cae de un golpe).
    const spot = archer && map.tiles.find(t => free(t) && M.distance(t.col, t.row, archer.col, archer.row) === 2
      && g.units.every(u => u === archer || M.distance(t.col, t.row, u.col, u.row) >= 2));
    let foe = null;
    if (spot) {
      foe = { id: g.nextId++, type: 'miliciano', owner: 1, col: spot.col, row: spot.row, hp: 1, moved: false, acted: false, kills: 0, home: null };
      g.units.push(foe);
    }
    // Un colono en un sitio donde ya se puede fundar (y que no tape el camino del enemigo).
    g.turn = 0;
    let settler = null;
    const place = map.tiles.find(t => free(t) && !R.foundProblem(g, map, { type: 'colono', owner: 0, col: t.col, row: t.row })
      && M.distance(t.col, t.row, city.col, city.row) <= 4 && (!foe || M.distance(t.col, t.row, foe.col, foe.row) >= 2));
    if (place) {
      settler = { id: g.nextId++, type: 'colono', owner: 0, col: place.col, row: place.row, hp: R.UNITS.colono.hp, moved: false, acted: false, kills: 0, home: null };
      g.units.push(settler);
    }
    // Una casilla de tu territorio donde se pueda construir ya (sin tecnología).
    const build = map.tiles.find(t => { const o = R.buildOption(g, map, t); return o && !o.problem && R.ownerOfTile(g, t.col, t.row) === city; });
    info = { walker: { id: walker.id }, foe: foe && { id: foe.id }, rider: rider && { id: rider.id }, settler: settler && { id: settler.id }, city, enemyCity, build };
    g.tutorial = true;
    return g;
  }

  function show() {
    let s = STEPS[step];
    while (s && s.skip && s.skip()) { step++; s = STEPS[step]; }
    document.querySelectorAll('.tuto-glow').forEach(el => el.classList.remove('tuto-glow'));
    if (G()) G().clearPoint();
    if (!s) return;
    $('tuto').hidden = false;
    $('tuto-text').innerHTML = window.PEIcons.rich(s.text);
    $('tuto-step').textContent = `${step + 1}/${STEPS.length}`;
    $('tuto-ok').hidden = !s.ok;
    if (s.glow) $(s.glow).classList.add('tuto-glow');
    const at = s.at && s.at();
    if (at && G()) {
      // Si apunta a una tropa, sigue a la tropa aunque se haya movido.
      const u = at.id !== undefined && !at.level ? R.unitById(S().game, at.id) : null;
      const c = at.level !== undefined ? R.cityById(S().game, at.id) : null; // ciudad: dónde está ahora
      const p = u || c || at;
      if (p) G().pointAt(p.col, p.row);
    }
  }
  function next() {
    step++;
    if (window.PESound) window.PESound.play('elegir', 0.3);
    if (step >= STEPS.length) { finish(); return; }
    setTimeout(show, 350);
  }

  // Lo llama el juego cuando pasa algo (tocar tropa, orden hecha, victoria...).
  function event(ev, x) {
    if (!S().tutorial) return;
    if (ev === 'turn') { show(); return; } // al volver tu turno, se recoloca la flecha
    const s = STEPS[step];
    if (!s || s.ok || !s.done(ev, x)) return;
    next();
  }

  function clear() {
    $('tuto').hidden = true;
    if (G()) G().clearPoint();
    document.querySelectorAll('.tuto-glow').forEach(el => el.classList.remove('tuto-glow'));
  }
  function finish() {
    clear();
    if (window.PESound) window.PESound.play('victoria');
    window.PEUI.overlay('¡Tutorial completado!', 'Ya sabes lo básico. ¡A conquistar!', 'Volver al menú', '#2f7a3a', () => leave());
  }
  function leave() {
    clear();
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

  window.addEventListener('load', () => {
    $('tuto-exit').onclick = () => leave();
    $('tuto-ok').onclick = () => { const s = STEPS[step]; if (s && s.ok) next(); };
  });
  window.PETutorial = { start, setup, event, show, leave, SEED };
})();
