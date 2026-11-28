// Pixel Enemies - el bot: un rival que maneja la máquina en las partidas en el móvil.
// No hace trampas: juega con las mismas reglas (R.perform) y solo sabe lo que vería un jugador
// (lo que ven sus tropas y ciudades ahora, y las casillas que ya descubrió).
// No depende de Phaser: se puede probar con node (ver servidor/prueba-bot.js).
// Barcos: si no llega andando a ningún enemigo, saca un muelle y carabelas (y algún galeón), explora el mar,
// lleva tropas a otras islas y las baja lo más cerca posible de la ciudad objetivo.
(function (root) {
  'use strict';
  const M = root.PEMap || (typeof require !== 'undefined' ? require('./map.js') : null);
  const R = root.PERules || (typeof require !== 'undefined' ? require('./rules.js') : null);
  const K = R.key, U = R.UNITS;

  // Niveles: todos con las mismas reglas; cambia lo bien que juegan.
  const LEVELS = {
    facil: { label: 'Fácil', attackRound: 14, armyToAttack: 5, cities: 3, armyPerCity: 1, minAttack: 3, misses: 3, strongAt: 1.5, pushFrom: 45, maxArmyPerCity: 1.5,
      safety: false, moveToAttack: false, roads: false, expand: false, keepFood: 3 },
    normal: { label: 'Normal', attackRound: 8, armyToAttack: 4, cities: 5, armyPerCity: 2, minAttack: 0.5, misses: 5, strongAt: 1.2, pushFrom: 35, maxArmyPerCity: 3,
      safety: true, moveToAttack: true, roads: true, expand: false, keepFood: 0, clearCities: true },
    dificil: { label: 'Difícil', attackRound: 5, armyToAttack: 3, cities: 8, armyPerCity: 2.5, minAttack: 0, misses: 0, strongAt: 0.9, pushFrom: 22, maxArmyPerCity: 9,
      safety: true, moveToAttack: true, roads: true, expand: true, keepFood: 0, focus: true, clearCities: true, counters: true },
  };
  // Orden en el que investiga (se salta las que aún no puede). No usa murallas.
  // Si tiene que cruzar el mar, antes va a por Pesca y Astilleros (y Armada, si no es Fácil): ver seaTechs.
  const TECH_PLAN = ['caza', 'lenadores', 'arqueria', 'equitacion', 'mineria', 'molinos', 'escritura', 'fortificacion', 'caballeria',
    'forja', 'gremios', 'monasterios', 'montaneros', 'polvora', 'ingenieria', 'pesca', 'comercio', 'tala', 'mitos', 'leyendas'];
  const NO_RECRUIT = ['colono', 'monje']; // (el colono va aparte)
  // Barcos que usa: para llevar tropas (y explorar) y para pelear en el mar.
  const TRANSPORTS = ['carabela', 'galeote'];
  const WARSHIPS = ['galeon'];
  // Cuántos barcos quiere cuando tiene que cruzar el mar: para llevar tropas y de guerra.
  const FLEET = { facil: { transports: 1, warships: 0 }, normal: { transports: 2, warships: 1 }, dificil: { transports: 3, warships: 1 } };

  // Juega el turno entero del jugador que tiene el turno. No toca la partida que se le da:
  // trabaja sobre una copia y devuelve las órdenes (la última es pasar turno) y cómo queda todo.
  function playTurn(game0, map0) {
    const game = JSON.parse(JSON.stringify(game0));
    const map = Object.assign({}, map0, { tiles: map0.tiles.map(t => Object.assign({}, t)) });
    R.applyCleared(game, map);
    const me = game.turn, level = LEVELS[game.players[me].bot] || LEVELS.normal;
    const orders = [];
    const ctx = { game, map, me, level, orders, fields: new Map(), seaFields: new Map(), claimed: new Set(), shipClaims: new Map() };
    ctx.do = (o) => { const r = R.perform(game, map, o); if (r) orders.push(o); return r; };
    try {
      look(ctx);
      diplomacy(ctx);
      economy(ctx);
      units(ctx);
      economy(ctx); // lo que sobre después de moverse (por si una tropa ha salido de una casilla)
      recruitAll(ctx);
    } catch (e) {
      if (typeof console !== 'undefined') console.error('Bot:', e); // si algo falla, pasa turno igualmente
    }
    look(ctx);
    if (game.winner === null) { R.perform(game, map, { a: 'end' }); orders.push({ a: 'end' }); }
    return { orders, game, explored: game.explored[me] };
  }

  // --- Alianzas -------------------------------------------------------------------
  // La máquina no ofrece alianzas, pero acepta las que le ofrecen si ese jugador no la está atacando
  // y no es el más fuerte de la partida (para no ayudar al que va ganando). El Fácil acepta siempre.
  function diplomacy(ctx) {
    const { game, me, level } = ctx;
    const offers = Object.keys(game.offers || {}).map(k => k.split('>').map(Number)).filter(([a, b]) => b === me);
    if (!offers.length) return;
    const power = (i) => game.cities.filter(c => c.owner === i).reduce((s, c) => s + c.level, 0) + game.units.filter(u => u.owner === i).length;
    const alive = game.players.map((p, i) => i).filter(i => game.players[i].alive);
    for (const [from] of offers) {
      const others = alive.filter(i => i !== from);
      const avg = others.reduce((s, i) => s + power(i), 0) / Math.max(1, others.length);
      const leader = power(from) > avg * 1.3; // va claramente por delante
      const attacking = game.units.some(u => u.owner === from && (() => { const o = R.ownerOfTile(game, u.col, u.row); return o && o.owner === me; })());
      if (level === LEVELS.facil || (!attacking && !leader)) ctx.do({ a: 'alianza', p: from });
    }
  }

  // --- Lo que sabe ------------------------------------------------------------
  function look(ctx) {
    const { game, map, me } = ctx;
    ctx.seen = R.visibleTo(game, map, me);
    R.markExplored(game, map, me, ctx.seen);
    ctx.enemies = game.units.filter(u => R.foe(game, u.owner, me) && !u.aboard && ctx.seen.has(K(u.col, u.row)));
    ctx.knownCities = game.cities.filter(c => R.foe(game, c.owner, me) && explored(ctx, c.col, c.row));
    ctx.myCities = game.cities.filter(c => c.owner === me);
  }
  function explored(ctx, col, row) {
    const i = ctx.map.index[row * ctx.map.cols + col];
    return i >= 0 && R.isExplored(ctx.game, ctx.me, i);
  }
  const tile = (ctx, col, row) => M.tileAt(ctx.map, col, row);
  const dist = (a, b) => M.distance(a.col, a.row, b.col, b.row);
  const walkable = (t) => !!t && R.GROUND[t.terrain] && R.GROUND[t.terrain].walk;
  // Distancia andando hasta una casilla (sin contar tropas); se guarda durante el turno.
  function field(ctx, target) {
    const k = K(target.col, target.row);
    if (ctx.fields.has(k)) return ctx.fields.get(k);
    const map = ctx.map, d = new Map([[k, 0]]), queue = [target];
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi], n = d.get(K(cur.col, cur.row));
      for (const [c, r] of M.neighbors(cur.col, cur.row, map.cols, map.rows)) {
        const t = M.tileAt(map, c, r), kk = K(c, r);
        if (!walkable(t) || d.has(kk)) continue;
        d.set(kk, n + 1); queue.push(t);
      }
    }
    ctx.fields.set(k, d);
    return d;
  }
  // "Azar" fijo (sin azar de verdad: sale siempre igual), para que el Fácil se despiste a veces.
  function hash(a, b, c) { let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791); h = (h ^ (h >>> 13)) * 1274126177; return Math.abs(h ^ (h >>> 16)); }

  // --- Economía: subir de nivel, construir, investigar, caminos -----------------
  function economy(ctx) {
    const { game, map, me, level } = ctx;
    const p = game.players[me];
    for (let guard = 0; guard < 60; guard++) {
      look(ctx);
      // 1) Subir de nivel siempre que se pueda (más oro, más comida y más tropas).
      const up = ctx.myCities.slice().sort((a, b) => a.level - b.level).find(c => !R.levelUpProblem(game, map, c));
      if (up) { ctx.do({ a: 'nivel', city: up.id }); continue; }
      // 2) Fortificar las ciudades con enemigos cerca.
      const danger = ctx.myCities.find(c => !R.fortProblem(game, map, c) && ctx.enemies.some(e => dist(e, c) <= 3));
      if (danger) { ctx.do({ a: 'fortificar', city: danger.id }); continue; }
      // 3) Lo demás, por puntos: lo que más da por cada oro.
      // Si una ciudad ya tiene los edificios para subir y solo le falta oro, se guarda ese oro.
      const reserve = ctx.myCities.reduce((m, c) => {
        if (c.level >= R.ECON.maxLevel) return m;
        const have = R.cityTiles(game, map, c).filter(t => game.buildings[K(t.col, t.row)]).length;
        return have >= R.levelNeedsFor(game, c) ? Math.min(m, R.ECON.levelCost(c.level)) : m;
      }, Infinity);
      const keep = reserve === Infinity ? 0 : reserve;
      const options = [];
      for (const c of ctx.myCities) buildOptions(ctx, c, options);
      techOption(ctx, options);
      if (level.roads) roadOption(ctx, options);
      if (level.expand) expandOption(ctx, options);
      dockOption(ctx, options);
      const ok = options.filter(o => o.cost <= p.gold && (o.cost <= p.gold - keep || o.helpsLevel) && o.score > 0)
        .sort((a, b) => b.score - a.score);
      if (!ok.length) break;
      if (!ctx.do(ok[0].o)) break;
    }
  }
  function buildOptions(ctx, city, out) {
    const { game, map } = ctx;
    const tiles = R.cityTiles(game, map, city);
    const have = tiles.filter(t => game.buildings[K(t.col, t.row)]).length;
    const short = have < R.levelNeedsFor(game, city) && city.level < R.ECON.maxLevel;
    for (const t of tiles) {
      const opt = R.buildOption(game, map, t);
      if (opt && !opt.problem && opt.type !== 'muelle') {
        const g = R.BUILDINGS[opt.type].gives, value = (g.oro || 0) + (g.comida || 0) + (R.BUILDINGS[opt.type].forestBonus ? 0.5 : 0);
        out.push({ score: (value * 10) / opt.cost + (short ? 3 : 0), cost: opt.cost, helpsLevel: short, o: { a: 'build', col: t.col, row: t.row } });
      }
      for (const b of R.bigOptions(game, map, t)) {
        if (b.problem || b.type === 'santuario' || !b.near) continue;
        out.push({ score: (b.near * 10) / b.cost + (short ? 3 : 0), cost: b.cost, helpsLevel: short, o: { a: 'build', col: t.col, row: t.row, type: b.type } });
      }
    }
  }
  function techOption(ctx, out) {
    const { game, map, me } = ctx;
    const can = (k) => { const pr = R.techProblem(game, me, k); return !pr || pr.startsWith('Te falta oro'); };
    // Para cruzar el mar: primero lo que deja sacar barcos.
    const sea = seaTechs(ctx).find(can);
    if (sea) { const cost = R.techCost(game, me, sea); out.push({ score: 40 / cost, cost, o: { a: 'tech', id: sea } }); }
    const id = TECH_PLAN.find(k => can(k) && k !== sea);
    if (!id) return;
    // Vale más si deja construir algo que ya hay en su territorio.
    let unlocks = 0;
    for (const c of ctx.myCities) for (const t of R.cityTiles(game, map, c)) {
      const b = R.buildingFor(t);
      if (b && R.BUILDINGS[b].tech === id && !game.buildings[K(t.col, t.row)] && !R.cityAt(game, t.col, t.row)) unlocks += 1;
    }
    const military = Object.keys(U).some(k => U[k].tech === id && !U[k].sea && !NO_RECRUIT.includes(k));
    const war = ctx.enemies.length > 0 || game.round >= ctx.level.attackRound;
    const cost = R.techCost(game, me, id);
    out.push({ score: (unlocks * 12 + (military ? (war ? 14 : 6) : 4)) / cost, cost, o: { a: 'tech', id } });
  }
  // Caminos: unir cada ciudad con la capital (+1 oro para cada una).
  function roadOption(ctx, out) {
    const { game, map, me } = ctx;
    if (!R.hasTech(game, me, 'caza')) return;
    const cap = ctx.myCities.find(c => c.capital);
    if (!cap) return;
    const linked = R.connectedCities(game, map, me);
    for (const c of ctx.myCities) {
      if (c === cap || linked.includes(c)) continue;
      const path = landPath(ctx, c, cap);
      if (!path) continue;
      const missing = path.filter(t => !R.hasRoad(game, t.col, t.row));
      const next = missing.find(t => !R.roadProblem(game, map, t));
      if (!next || missing.length > 6) continue;
      const cost = R.roadCost(game, me);
      out.push({ score: 10 / (missing.length * cost), cost, o: { a: 'road', col: next.col, row: next.row } });
    }
  }
  // Camino por tierra propia o neutral entre dos casillas (el más corto).
  function landPath(ctx, a, b) {
    const { game, map, me } = ctx;
    const start = K(a.col, a.row), goal = K(b.col, b.row), prev = new Map([[start, null]]), queue = [a];
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi], ck = K(cur.col, cur.row);
      if (ck === goal) {
        const path = [];
        for (let k = goal; k; k = prev.get(k)) { const [c, r] = k.split(',').map(Number); path.unshift(M.tileAt(map, c, r)); }
        return path;
      }
      for (const [c, r] of M.neighbors(cur.col, cur.row, map.cols, map.rows)) {
        const t = M.tileAt(map, c, r), k = K(c, r);
        if (prev.has(k) || !walkable(t)) continue;
        const o = R.ownerOfTile(game, c, r);
        if (o && o.owner !== me) continue;
        prev.set(k, ck); queue.push(t);
      }
    }
    return null;
  }
  function expandOption(ctx, out) {
    const { game, map } = ctx;
    for (const c of ctx.myCities) {
      if (R.expandProblem(game, map, c) && !String(R.expandProblem(game, map, c)).startsWith('Te falta oro')) continue;
      const good = R.expandTiles(game, map, c).filter(t => R.buildingFor(t) && R.buildingFor(t) !== 'muelle').length;
      if (good >= 2) out.push({ score: good * 1.2, cost: R.ECON.expandCost, o: { a: 'ampliar', city: c.id } });
    }
  }

  // --- Tropas ---------------------------------------------------------------
  function units(ctx) {
    const { game, me } = ctx;
    // Primero las que disparan de lejos, luego el resto, y los colonos al final.
    const order = (u) => (U[u.type].skills.includes('civil') ? 2 : U[u.type].range > 1 ? 0 : 1);
    const mine = game.units.filter(u => u.owner === me && !R.isShip(u) && !u.aboard).sort((a, b) => order(a) - order(b) || a.id - b.id);
    ctx.plan = warPlan(ctx);
    // Barcos: primero los que llevan tropas hacia la costa enemiga, y que bajen las tropas que han llegado.
    ships(ctx, 0);
    unload(ctx);
    // Dos vueltas: en la segunda, las que aún pueden moverse aprovechan lo que han abierto las demás
    // (por ejemplo, entrar en una ciudad enemiga que se ha quedado vacía).
    for (let pass = 0; pass < 2; pass++) for (const u of mine) {
      const x = R.unitById(game, u.id);
      if (!x || game.winner !== null || (pass && x.moved && x.acted)) continue;
      look(ctx);
      if (x.type === 'colono') { if (!pass) settler(ctx, x); }
      else if (!U[x.type].skills.includes('civil')) soldier(ctx, x);
    }
    // Y otra vez los barcos: los que se acaban de llenar salen ya.
    ships(ctx, 1);
  }
  // ¿Atacamos ya? A qué ciudad enemiga vamos todos juntos.
  function warPlan(ctx) {
    const { game, me, level } = ctx;
    const army = game.units.filter(u => u.owner === me && !U[u.type].skills.includes('civil') && !R.isShip(u));
    const cap = ctx.myCities.find(c => c.capital) || ctx.myCities[0];
    const invaded = ctx.enemies.some(e => { const o = R.ownerOfTile(game, e.col, e.row); return o && o.owner === me; });
    const go = invaded || (game.round >= level.attackRound && army.length >= level.armyToAttack);
    let target = null, sea = false;
    const byLand = cap ? ctx.knownCities.filter(c => field(ctx, cap).has(K(c.col, c.row))) : [];
    if (go && cap && byLand.length) {
      const f = field(ctx, cap);
      target = byLand.sort((a, b) => f.get(K(a.col, a.row)) - f.get(K(b.col, b.row)))[0];
    }
    // Si no se llega andando a ninguna, hay que ir en barco a la más cercana (en línea recta).
    let seaTarget = cap && !byLand.length && ctx.knownCities.length
      ? ctx.knownCities.slice().sort((a, b) => dist(a, cap) - dist(b, cap) || a.id - b.id)[0] : null;
    // Sin ciudades enemigas a la vista y con su isla ya vista: a explorar la tierra de otra isla
    // (desde el barco no se ven las ciudades de tierra adentro).
    if (!seaTarget && cap && !byLand.length && frontier(ctx, cap) === null) seaTarget = foreignFrontier(ctx, cap);
    if (go && !target && seaTarget) { target = seaTarget; sea = true; }
    // ¿Somos más? Entonces no importa tanto perder alguna tropa: hay que romper el frente.
    const foes = ctx.enemies.filter(e => !U[e.type].skills.includes('civil')).length;
    // Con el tiempo se vuelve más atrevido (si no, dos ejércitos iguales se quedan mirándose para siempre).
    const late = Math.max(0.4, 1 - Math.max(0, game.round - level.pushFrom) / 30);
    const strong = go && army.length >= Math.max(3, foes * ctx.level.strongAt * late);
    return { go, target, sea, seaTarget, army: army.length, strong };
  }

  function attackScore(ctx, u, d) {
    const { game, map, me } = ctx;
    const p = R.preview(game, map, u, d);
    let s = p.dealt - p.back * 0.8;
    if (p.kills) s += 6 + U[d.type].cost / 2;
    if (p.dies) s -= 10 + U[u.type].cost / 2;
    const c = R.cityAt(game, d.col, d.row);
    if (c && c.owner === me) s += 8;           // echarlo de mi ciudad
    else if (c) s += ctx.plan && ctx.plan.go ? 6 : 2; // vaciar una ciudad enemiga (todos a por el que la defiende)
    if (ctx.level.focus && R.weak(d)) s += 2;  // rematar a los heridos
    for (const b of p.burns) s += b.dealt * 0.6;
    return s;
  }
  function bestTarget(ctx, u) {
    const list = R.targets(ctx.game, u).filter(d => ctx.seen.has(K(d.col, d.row)));
    let best = null;
    for (const d of list) { const s = attackScore(ctx, u, d); if (!best || s > best.s) best = { d, s, p: R.preview(ctx.game, ctx.map, u, d) }; }
    return best;
  }
  function wantsAttack(ctx, u, best) {
    // Si somos muchos más, vale la pena cambiar golpes (sin tirar tropas a morir para nada).
    const min = ctx.plan && ctx.plan.strong ? Math.min(ctx.level.minAttack, -3) : ctx.level.minAttack;
    if (!best || best.s <= min || (best.p.dies && !best.p.kills && ctx.plan && ctx.plan.strong && best.s < 0)) return false;
    if (ctx.level.misses && hash(ctx.game.round, u.id, best.d.id) % ctx.level.misses === 0) return false; // el Fácil a veces no ve la ocasión
    return true;
  }
  function attackNow(ctx, u) {
    for (let k = 0; k < 3; k++) { // el caballero puede repetir si mata
      look(ctx);
      const me = R.unitById(ctx.game, u.id);
      if (!me) return;
      const best = bestTarget(ctx, me);
      if (!wantsAttack(ctx, me, best)) return;
      if (!ctx.do({ a: 'attack', u: me.id, t: best.d.id })) return;
      if (me.acted) return;
    }
  }
  // Daño que podrían hacerle los enemigos que se ven si se queda en esta casilla (aproximado).
  function threat(ctx, u, col, row) {
    const { game, map } = ctx;
    const oc = u.col, or = u.row;
    u.col = col; u.row = row;
    let sum = 0;
    for (const e of ctx.enemies) {
      if (U[e.type].skills.includes('civil')) continue;
      const reach = (U[e.type].move || 1) + U[e.type].range;
      if (M.distance(e.col, e.row, col, row) > reach) continue;
      sum += R.preview(game, map, e, u).dealt;
    }
    u.col = oc; u.row = or;
    return sum;
  }

  function soldier(ctx, u) {
    const { game, map, me, level } = ctx;
    const onEnemyCity = () => { const c = R.cityAt(game, u.col, u.row); return c && R.foe(game, c.owner, me); };
    // Curarse si está muy herido y no hay nada que hacer cerca.
    if (R.weak(u) && !u.moved && !u.acted && !onEnemyCity() && !R.healProblem(game, map, u)) {
      const best = bestTarget(ctx, u);
      if (!wantsAttack(ctx, u, best)) {
        const inCity = R.cityAt(game, u.col, u.row);
        if ((inCity && inCity.owner === me) || threat(ctx, u, u.col, u.row) < u.hp) { ctx.do({ a: 'heal', u: u.id }); return; }
      }
    }
    // 1) Atacar desde donde está.
    attackNow(ctx, u);
    if (!R.unitById(game, u.id)) return;
    if (onEnemyCity()) return; // se queda para conquistarla al empezar mi próximo turno
    // 2) Moverse: conquistar, atacar, defender, avanzar o explorar.
    look(ctx);
    if (needsRide(ctx, u) && rideShip(ctx, u)) return;
    const reach = [...R.reachable(game, map, u).values()].filter(d => !d.embark);
    if (!reach.length) return;
    const dest = chooseMove(ctx, u, reach);
    if (dest && ctx.do({ a: 'move', u: u.id, col: dest.col, row: dest.row })) {
      look(ctx);
      if (R.unitById(game, u.id)) attackNow(ctx, u);
      // El jinete, después de atacar, puede volver atrás.
      const x = R.unitById(game, u.id);
      if (x && x.acted && U[x.type].skills.includes('hostigador') && !onEnemyCity()) {
        const back = [...R.reachable(game, map, x).values()].filter(d => !d.embark);
        if (back.length && level.safety) {
          const safest = back.map(d => ({ d, t: threat(ctx, x, d.col, d.row) })).sort((a, b) => a.t - b.t)[0];
          if (safest.t < threat(ctx, x, x.col, x.row)) ctx.do({ a: 'move', u: x.id, col: safest.d.col, row: safest.d.row });
        }
      }
    }
  }
  function chooseMove(ctx, u, reach) {
    const { game, map, me, level } = ctx;
    const here = { col: u.col, row: u.row, stay: true };
    const all = reach.concat([here]);
    // a) Una ciudad enemiga vacía a su alcance: entrar.
    const grab = reach.filter(d => { const c = R.cityAt(game, d.col, d.row); return c && R.foe(game, c.owner, me); })
      .map(d => ({ d, t: threat(ctx, u, d.col, d.row) })).sort((a, b) => a.t - b.t)[0];
    if (grab && (ctx.plan.go || grab.t < u.hp)) return grab.d;
    // b) Moverse para atacar (no las tropas pesadas: si se mueven, no disparan).
    if (level.moveToAttack && !u.acted && !U[u.type].skills.includes('pesada')) {
      let best = null;
      for (const d of reach) {
        const oc = u.col, or = u.row;
        u.col = d.col; u.row = d.row; u.moved = true;
        const b = bestTarget(ctx, u);
        u.col = oc; u.row = or; u.moved = false;
        if (!b || b.s <= level.minAttack) continue;
        let s = b.s;
        if (level.safety && !ctx.plan.strong) { const t = threat(ctx, u, d.col, d.row); if (t >= u.hp) s -= 6; }
        s += R.terrainDef(map, u, d.col, d.row, game) * 0.5;
        if (!best || s > best.s) best = { d, s };
      }
      if (best && best.s > 0 && !(bestTarget(ctx, u) && bestTarget(ctx, u).s >= best.s)) return best.d;
    }
    // c) Defender: una ciudad mía con enemigos cerca y nadie dentro.
    const threatened = ctx.myCities.filter(c => !R.unitAt(game, c.col, c.row) && ctx.enemies.some(e => !U[e.type].skills.includes('civil') && dist(e, c) <= 3));
    for (const c of threatened.sort((a, b) => dist(a, u) - dist(b, u))) {
      if (reach.some(d => d.col === c.col && d.row === c.row) && dist(u, c) <= 3) return { col: c.col, row: c.row };
    }
    // d) Ir hacia el objetivo de guerra, o explorar, o esperar cerca de casa.
    let goal = null;
    if (needsRide(ctx, u)) goal = pickupGoal(ctx, u); // ir a la costa, donde espera el barco
    else if (ctx.plan.go && ctx.plan.target) goal = ctx.plan.target;
    else if (ctx.plan.go || isScout(ctx, u)) goal = frontier(ctx, u, level.focus);
    if (!goal) {
      // En paz: no quedarse en la casilla de la ciudad (para poder reclutar), pero cerca.
      const c = R.cityAt(game, u.col, u.row);
      if (c && c.owner === me && !ctx.enemies.some(e => dist(e, c) <= 3)) {
        const near = reach.filter(d => { const o = R.ownerOfTile(game, d.col, d.row); return o && o.owner === me && dist(d, c) === 1; });
        if (near.length) return near.sort((a, b) => R.terrainDef(map, u, b.col, b.row, game) - R.terrainDef(map, u, a.col, a.row, game))[0];
      }
      return null;
    }
    const f = field(ctx, goal);
    let best = null;
    for (const d of all) {
      const k = K(d.col, d.row), n = f.has(k) ? f.get(k) : 999;
      let s = -n * 3 + R.terrainDef(map, u, d.col, d.row, game) * 0.5;
      if (level.safety) {
        const t = threat(ctx, u, d.col, d.row);
        if (ctx.plan.strong) s -= t * 0.1;
        else if (t >= u.hp) s -= 8; else s -= t * 0.3;
      }
      if (d.stay) s -= 0.1;
      if (!best || s > best.s) best = { d, s };
    }
    return best && !best.d.stay ? best.d : null;
  }
  // Una tropa rápida (o la primera) explora mientras hay paz.
  function isScout(ctx, u) {
    const { game, me } = ctx;
    const army = game.units.filter(x => x.owner === me && !U[x.type].skills.includes('civil') && !R.isShip(x)).sort((a, b) => U[b.type].move - U[a.type].move || a.id - b.id);
    // Difícil: explora desde el principio con su primera tropa (antes esperaba a tener dos).
    return (army.length > 1 || (ctx.level.focus && game.round >= 2)) && army[0].id === u.id;
  }
  // La casilla descubierta más cercana que toca otra sin descubrir (para explorar).
  // far (Difícil): prefiere la frontera que se aleja de casa (los enemigos empiezan lejos), no la más cercana.
  function frontier(ctx, u, far) {
    const { map } = ctx;
    const f = field(ctx, { col: u.col, row: u.row });
    const home = far && (ctx.myCities.find(c => c.capital) || ctx.myCities[0]);
    let best = null;
    for (const [k, n] of f) {
      if (n === 0) continue;
      const [c, r] = k.split(',').map(Number);
      const score = home ? n - 0.8 * M.distance(c, r, home.col, home.row) : n;
      if (best && score >= best.score) continue;
      if (!explored(ctx, c, r)) continue;
      if (M.neighbors(c, r, map.cols, map.rows).some(([a, b]) => M.tileAt(map, a, b) && !explored(ctx, a, b))) best = { col: c, row: r, n, score };
    }
    return best;
  }

  // La tierra ya vista de otra isla que toca casillas sin descubrir (la más cercana a la capital).
  function foreignFrontier(ctx, cap) {
    const { map } = ctx, home = field(ctx, cap);
    let best = null;
    for (const t of map.tiles) {
      const k = K(t.col, t.row);
      if (!walkable(t) || home.has(k) || !explored(ctx, t.col, t.row)) continue;
      if (!M.neighbors(t.col, t.row, map.cols, map.rows).some(([a, b]) => M.tileAt(map, a, b) && !explored(ctx, a, b))) continue;
      const d = dist(t, cap);
      if (!best || d < best.d) best = { col: t.col, row: t.row, d, explore: true };
    }
    return best;
  }

  // --- Colonos -----------------------------------------------------------------
  function settler(ctx, u) {
    const { game, map } = ctx;
    if (!R.foundProblem(game, map, u)) { ctx.do({ a: 'found', u: u.id }); return; }
    const spot = bestSpot(ctx, u);
    if (!spot) { // no sabe de ningún sitio: explora
      const goal = frontier(ctx, u);
      if (goal) stepToward(ctx, u, goal);
      return;
    }
    ctx.claimed.add(K(spot.col, spot.row));
    if (spot.col === u.col && spot.row === u.row) return; // ya está (fundará en cuanto pueda)
    stepToward(ctx, u, spot);
    const x = R.unitById(game, u.id);
    if (x && !R.foundProblem(game, map, x)) ctx.do({ a: 'found', u: x.id });
  }
  function stepToward(ctx, u, goal) {
    const { game, map } = ctx;
    const reach = [...R.reachable(game, map, u).values()].filter(d => !d.embark);
    if (!reach.length) return;
    const f = field(ctx, goal);
    let best = null;
    for (const d of reach) {
      const n = f.has(K(d.col, d.row)) ? f.get(K(d.col, d.row)) : 999;
      const s = -n * 3 - threat(ctx, u, d.col, d.row);
      if (!best || s > best.s) best = { d, s };
    }
    if (best) ctx.do({ a: 'move', u: u.id, col: best.d.col, row: best.d.row });
  }
  // El mejor sitio conocido para fundar: con recursos alrededor y no muy lejos.
  function bestSpot(ctx, u) {
    const { game, map, me } = ctx;
    const f = field(ctx, { col: u.col, row: u.row });
    let best = null;
    for (const t of map.tiles) {
      const k = K(t.col, t.row);
      if (!f.has(k) || !R.ECON.foundOn.includes(t.terrain) || game.territory[k] || !explored(ctx, t.col, t.row)) continue;
      if (ctx.claimed.has(k) || R.structAt(game, t.col, t.row)) continue;
      const other = R.unitAt(game, t.col, t.row);
      if (other && other.owner !== me) continue;
      let ok = true;
      for (const c of game.cities) {
        if (c.owner !== me && !explored(ctx, c.col, c.row)) continue; // las que no ha visto, no las sabe
        const d = dist(c, t);
        if ((c.owner === me && d < R.ECON.ownGap) || (c.owner !== me && d < R.ECON.enemyGap + 1)) { ok = false; break; }
      }
      if (!ok) continue;
      for (const k2 of ctx.claimed) { const [c, r] = k2.split(',').map(Number); if (M.distance(c, r, t.col, t.row) < R.ECON.ownGap) { ok = false; break; } }
      if (!ok || ctx.enemies.some(e => dist(e, t) <= 1 && !U[e.type].skills.includes('civil'))) continue;
      let value = 0;
      for (const [c, r] of M.neighbors(t.col, t.row, map.cols, map.rows)) {
        const x = M.tileAt(map, c, r);
        if (!x || game.territory[K(c, r)]) continue;
        value += x.resource ? 2 : walkable(x) ? 0.5 : 0.2;
      }
      const s = value - f.get(k) * 0.8;
      if (!best || s > best.s) best = { col: t.col, row: t.row, s };
    }
    return best && best.s > -4 ? best : null;
  }

  // --- Barcos: cruzar el mar ---------------------------------------------------
  // ¿Hace falta el mar? Si no llega andando a ninguna ciudad enemiga que conozca
  // y ya ha visto toda su isla (o sabe de ciudades enemigas al otro lado del agua).
  function seaWanted(ctx) {
    const cap = ctx.myCities.find(c => c.capital) || ctx.myCities[0];
    if (!cap) return false;
    const f = field(ctx, cap);
    if (ctx.knownCities.some(c => f.has(K(c.col, c.row)))) return false;
    if (ctx.knownCities.length) return true;
    // Aún no ha visto ningún enemigo y ya es hora de atacar: un barco para buscarlo por la costa.
    return frontier(ctx, cap) === null || ctx.game.round >= ctx.level.attackRound + 6;
  }
  function seaTechs(ctx) {
    if (!seaWanted(ctx)) return [];
    return ctx.level === LEVELS.facil ? ['pesca', 'astilleros'] : ['pesca', 'astilleros', 'armada'];
  }
  // Casillas de agua unidas al mar abierto (como en las reglas: de ahí salen carabelas y galeones).
  function openSea(map) {
    if (map._botSea) return map._botSea;
    const out = new Set(), queue = map.tiles.filter(t => t.terrain === 'mar');
    queue.forEach(t => out.add(K(t.col, t.row)));
    for (let qi = 0; qi < queue.length; qi++) for (const [c, r] of M.neighbors(queue[qi].col, queue[qi].row, map.cols, map.rows)) {
      const t = M.tileAt(map, c, r);
      if (t && (t.terrain === 'costa' || t.terrain === 'mar') && !out.has(K(c, r))) { out.add(K(c, r)); queue.push(t); }
    }
    map._botSea = out;
    return out;
  }
  // Construir un muelle en la costa (que dé al mar) si aún no tiene ninguno.
  function dockOption(ctx, out) {
    const { game, map, me } = ctx;
    if (!R.hasTech(game, me, 'pesca') || !seaWanted(ctx)) return;
    // (si la ciudad del muelle ya está llena de tropas y faltan barcos, hace falta otro muelle en otra ciudad)
    const missing = shipsMissing(ctx);
    if (ctx.myCities.some(c => R.cityDocks(game, map, c, 'carabela').length && (!missing || R.cityUnits(game, c).length < R.cityCapacity(game, map, c)))) return;
    const sea = openSea(map), cap = ctx.myCities.find(c => c.capital) || ctx.myCities[0];
    let best = null;
    for (const c of ctx.myCities) for (const t of R.cityTiles(game, map, c)) {
      if (t.terrain !== 'costa' || !sea.has(K(t.col, t.row)) || R.cityDocks(game, map, c, 'carabela').length) continue;
      const opt = R.buildOption(game, map, t);
      if (!opt || opt.type !== 'muelle' || (opt.problem && !opt.problem.startsWith('Te falta oro'))) continue;
      const s = 50 / opt.cost - dist(c, cap) * 0.1;
      if (!best || s > best.score) best = { score: s, cost: opt.cost, helpsLevel: true, o: { a: 'build', col: t.col, row: t.row } };
    }
    if (best) { out.push(best); return; }
    // Ninguna ciudad toca el mar: ampliar el territorio de una hasta la costa.
    for (const c of ctx.myCities) {
      if (R.cityDocks(game, map, c, 'carabela').length) continue;
      const pr = R.expandProblem(game, map, c);
      if (pr && !String(pr).startsWith('Te falta oro')) continue;
      if (R.expandTiles(game, map, c).some(t => t.terrain === 'costa' && sea.has(K(t.col, t.row)) && !t.resource))
        { out.push({ score: 50 / R.ECON.expandCost, cost: R.ECON.expandCost, helpsLevel: true, o: { a: 'ampliar', city: c.id } }); return; }
    }
  }
  const myShips = (ctx) => ctx.game.units.filter(u => u.owner === ctx.me && R.isShip(u)).sort((a, b) => a.id - b.id);
  const carries = (u) => (U[u.type].carry || 0) > 0;
  // Reclutar barcos: uno para explorar, o los que hagan falta para llevar tropas, y alguno de guerra.
  function recruitShip(ctx) {
    const { game, map, me, level } = ctx;
    if (!seaWanted(ctx)) return false;
    const army = game.units.filter(u => u.owner === me && !U[u.type].skills.includes('civil') && !R.isShip(u)).length;
    if (army < 2) return false;
    const fleet = FLEET[Object.keys(LEVELS).find(k => LEVELS[k] === level)] || FLEET.normal;
    const ships = myShips(ctx);
    const wantT = ctx.knownCities.length ? Math.min(fleet.transports, Math.ceil(army / 3)) : Math.min(fleet.transports, 2);
    let types = [];
    if (ships.filter(carries).length < wantT) types = TRANSPORTS;
    else if (ctx.knownCities.length && ships.filter(u => !carries(u)).length < fleet.warships) types = WARSHIPS;
    const p = game.players[me];
    for (const type of types) for (const c of ctx.myCities) {
      if (R.recruitProblem(game, map, c, type) || R.unitCost(game, me, type) > p.food) continue;
      if (ctx.do({ a: 'recruit', city: c.id, type })) return true;
    }
    return false;
  }
  function shipsMissing(ctx) {
    if (!seaWanted(ctx)) return false;
    const fleet = FLEET[Object.keys(LEVELS).find(k => LEVELS[k] === ctx.level)] || FLEET.normal;
    return myShips(ctx).filter(carries).length < (ctx.knownCities.length ? fleet.transports : Math.min(fleet.transports, 2));
  }
  // Distancia por agua (para este barco) hasta unas casillas; se guarda durante el turno.
  function seaField(ctx, ship, goals) {
    const k = ship.type + ':' + goals.map(g => K(g.col, g.row)).join(';');
    if (ctx.seaFields.has(k)) return ctx.seaFields.get(k);
    const map = ctx.map, d = new Map(), queue = [];
    for (const g of goals) { d.set(K(g.col, g.row), 0); queue.push(g); }
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi], n = d.get(K(cur.col, cur.row));
      for (const [c, r] of M.neighbors(cur.col, cur.row, map.cols, map.rows)) {
        const t = M.tileAt(map, c, r), kk = K(c, r);
        if (!R.sails(ship, t) || d.has(kk)) continue;
        d.set(kk, n + 1); queue.push(t);
      }
    }
    ctx.seaFields.set(k, d);
    return d;
  }
  const landFree = (ctx, c, r) => {
    const t = tile(ctx, c, r), st = R.structAt(ctx.game, c, r);
    return walkable(t) && !R.unitAt(ctx.game, c, r) && !(st && st.owner !== ctx.me);
  };
  // Dónde dejar a las tropas: el agua junto a la tierra más cercana a la ciudad objetivo (y no muy lejos del barco).
  function landingFor(ctx, ship, dest) {
    const { map } = ctx;
    const f = field(ctx, dest), from = seaField(ctx, ship, [ship]), move = U[ship.type].move;
    let best = null;
    for (const [k, n] of from) {
      const [c, r] = k.split(',').map(Number), other = R.unitAt(ctx.game, c, r);
      if (other && other.id !== ship.id) continue;
      let land = Infinity;
      for (const [a, b] of M.neighbors(c, r, map.cols, map.rows)) {
        const lk = K(a, b);
        if (f.has(lk) && landFree(ctx, a, b)) land = Math.min(land, f.get(lk));
      }
      if (land === Infinity) continue;
      const s = land * 2 + n / move;
      if (!best || s < best.s) best = { col: c, row: r, s, land };
    }
    return best;
  }
  function atLanding(ctx, ship, dest) {
    const f = field(ctx, dest);
    return M.neighbors(ship.col, ship.row, ctx.map.cols, ctx.map.rows).some(([a, b]) => f.has(K(a, b)) && landFree(ctx, a, b));
  }
  // Dónde esperan los barcos vacíos a las tropas: junto a la costa de su isla, cerca de la capital.
  function pickupFor(ctx, ship) {
    const { game, map, me } = ctx;
    const cap = ctx.myCities.find(c => c.capital) || ctx.myCities[0];
    if (!cap) return null;
    const home = field(ctx, cap), from = seaField(ctx, ship, [ship]);
    // Si ya hay tropas esperando barco, lo más cerca posible de ellas (pueden estar en otra isla suya).
    const riders = game.units.filter(u => u.owner === me && !R.isShip(u) && !u.aboard && needsRide(ctx, u)).map(u => field(ctx, { col: u.col, row: u.row }));
    let best = null;
    for (const [k, n] of from) {
      const [c, r] = k.split(',').map(Number), other = R.unitAt(game, c, r);
      if ((other && other.id !== ship.id) || game.buildings[k] || (ctx.shipClaims.has(k) && ctx.shipClaims.get(k) !== ship.id)) continue; // el muelle, libre para sacar más
      let land = Infinity;
      for (const [a, b] of M.neighbors(c, r, map.cols, map.rows)) {
        const o = R.ownerOfTile(game, a, b), lk = K(a, b);
        if (!walkable(tile(ctx, a, b))) continue;
        if (riders.length) { for (const f of riders) if (f.has(lk)) land = Math.min(land, f.get(lk)); }
        else if (home.has(lk) && o && o.owner === me) land = Math.min(land, home.get(lk));
      }
      if (land === Infinity) continue;
      const s = land + n * 0.3 - (n === 0 ? 1 : 0); // si ya está en un buen sitio, se queda
      if (!best || s < best.s) best = { col: c, row: r, s };
    }
    if (best) ctx.shipClaims.set(K(best.col, best.row), ship.id);
    return best;
  }
  // El agua ya vista más cercana que toca agua sin descubrir (para explorar en barco).
  function seaFrontier(ctx, ship) {
    const { map } = ctx, move = U[ship.type].move, sight = R.visionOf(map, ship);
    let best = null;
    for (const [k, n] of seaField(ctx, ship, [ship])) {
      if (n === 0) continue;
      const [c, r] = k.split(',').map(Number);
      if (!explored(ctx, c, r) || R.unitAt(ctx.game, c, r)) continue;
      // Cuántas casillas nuevas vería desde allí, por cada turno de viaje.
      let fresh = 0;
      for (const t of ring(map, c, r, sight)) if (!explored(ctx, t.col, t.row)) fresh++;
      if (!fresh) continue;
      const s = fresh / Math.ceil(n / move) - n * 0.01;
      if (!best || s > best.s) best = { col: c, row: r, s };
    }
    return best;
  }
  // Las casillas a esta distancia o menos.
  function ring(map, col, row, d) {
    const out = [];
    for (let r = row - d; r <= row + d; r++) for (let c = col - d; c <= col + d; c++) {
      const t = M.tileAt(map, c, r);
      if (t && M.distance(c, r, col, row) <= d) out.push(t);
    }
    return out;
  }
  // Mover el barco hacia una casilla de agua, sin meterse donde lo hundirían (sobre todo si lleva tropas).
  function sail(ctx, ship, goal) {
    const { game, map } = ctx;
    if (!goal || (goal.col === ship.col && goal.row === ship.row)) return false;
    const f = seaField(ctx, ship, [goal]), loaded = R.passengers(game, ship).length > 0;
    const reach = [...R.reachable(game, map, ship).values()].concat([{ col: ship.col, row: ship.row, stay: true }]);
    let best = null;
    for (const d of reach) {
      const n = f.has(K(d.col, d.row)) ? f.get(K(d.col, d.row)) : 999;
      let s = -n * 3;
      const t = threat(ctx, ship, d.col, d.row);
      if (t >= ship.hp) s -= loaded ? 30 : (ctx.plan.strong ? 4 : 12); else s -= t * (loaded ? 0.8 : 0.3);
      if (d.stay) s -= 0.1;
      if (!best || s > best.s) best = { d, s };
    }
    if (!best || best.d.stay) return false;
    return !!ctx.do({ a: 'move', u: ship.id, col: best.d.col, row: best.d.row });
  }
  // ¿Esta tropa tiene que subir a un barco para llegar a la ciudad objetivo?
  function needsRide(ctx, u) {
    const p = ctx.plan;
    if (!p || !p.go || !p.sea || !p.target || u.aboard || U[u.type].skills.includes('legendaria')) return false;
    return !field(ctx, p.target).has(K(u.col, u.row));
  }
  // Subirse a un barco que tenga sitio y esté a su alcance.
  function rideShip(ctx, u) {
    const { game, map } = ctx;
    const opts = [...R.reachable(game, map, u).values()].filter(d => {
      const s = d.embark && R.unitById(game, d.embark);
      return s && carries(s) && !s.moved;
    });
    if (!opts.length) return false;
    opts.sort((a, b) => R.shipRoom(game, R.unitById(game, a.embark)) - R.shipRoom(game, R.unitById(game, b.embark)) || a.embark - b.embark);
    return !!ctx.do({ a: 'move', u: u.id, col: opts[0].col, row: opts[0].row });
  }
  // A dónde van andando las tropas que esperan barco: al barco con sitio más cercano, o al muelle.
  function pickupGoal(ctx, u) {
    const { game, map } = ctx;
    const home = field(ctx, { col: u.col, row: u.row });
    const touches = (s) => M.neighbors(s.col, s.row, map.cols, map.rows).some(([c, r]) => home.has(K(c, r)));
    // Solo los barcos que están en la costa de su tierra (no los que andan por ahí).
    const ships = myShips(ctx).filter(s => carries(s) && R.shipRoom(game, s) > 0 && !s.moved && touches(s));
    if (ships.length) return ships.sort((a, b) => dist(a, u) - dist(b, u))[0];
    const docks = ctx.myCities.flatMap(c => R.cityDocks(game, map, c, 'carabela')).filter(touches);
    return docks.sort((a, b) => dist(a, u) - dist(b, u))[0] || null;
  }
  // ¿Siguen viniendo tropas a este barco? (si hay alguna cerca que espera barco, la espera)
  function waiting(ctx, ship) {
    const f = field(ctx, ship);
    return ctx.game.units.some(u => u.owner === ctx.me && !R.isShip(u) && !u.aboard && needsRide(ctx, u) && (f.get(K(u.col, u.row)) ?? 99) <= 3);
  }
  function ships(ctx, pass) {
    const { game } = ctx;
    for (const s0 of myShips(ctx)) {
      const s = R.unitById(game, s0.id);
      if (!s || game.winner !== null || (s.moved && s.acted)) continue;
      look(ctx);
      const plan = ctx.plan, loaded = R.passengers(game, s).length;
      if (loaded) {
        // Con tropas a bordo: a la costa del objetivo (o de vuelta a casa si ya no hay a dónde ir).
        const dest = plan.seaTarget || plan.target;
        if (!s.moved && dest && !atLanding(ctx, s, dest)) {
          if (R.shipRoom(game, s) > 0 && waiting(ctx, s)) continue; // aún suben más
          const l = landingFor(ctx, s, dest);
          if (l) sail(ctx, s, l);
        } else if (!s.moved && !dest) sail(ctx, s, !ctx.knownCities.length && seaWanted(ctx) ? seaFrontier(ctx, s) : pickupFor(ctx, s));
        continue;
      }
      let goal = null;
      // Sin saber dónde está el enemigo, el primer barco explora el mar; los demás llevan tropas a explorar tierra.
      const scout = carries(s) && !ctx.knownCities.length && seaWanted(ctx) && myShips(ctx).find(carries).id === s.id;
      if (scout) goal = seaFrontier(ctx, s);
      if (!goal && carries(s) && plan.seaTarget && plan.go) goal = pickupFor(ctx, s);       // a recoger tropas (antes que pelear)
      if (!pass && !(goal && carries(s) && plan.seaTarget)) attackNow(ctx, s);
      const x = R.unitById(game, s.id);
      if (!x || x.moved || x.acted) continue;
      if (!carries(x) && plan.go && plan.seaTarget) goal = landingFor(ctx, x, plan.seaTarget); // escolta: a la costa enemiga
      if (goal) sail(ctx, x, goal);
      if (R.unitById(game, x.id)) attackNow(ctx, x);
    }
  }
  // Las tropas que han llegado en barco bajan a tierra, lo más cerca posible del objetivo.
  function unload(ctx) {
    const { game, map, me } = ctx;
    const dest = ctx.plan.seaTarget || ctx.plan.target;
    if (!dest) return;
    const f = field(ctx, dest);
    for (const u0 of game.units.filter(u => u.owner === me && u.aboard)) {
      const u = R.unitById(game, u0.id);
      if (!u || u.moved || !u.aboard) continue;
      look(ctx);
      const opts = [...R.reachable(game, map, u).values()].filter(d => f.has(K(d.col, d.row)));
      if (!opts.length) continue;
      const score = (d) => { const c = R.cityAt(game, d.col, d.row); return (c && c.owner !== me ? -20 : 0) + f.get(K(d.col, d.row)) * 2 + threat(ctx, u, d.col, d.row) * 0.3 - R.terrainDef(map, u, d.col, d.row, game) * 0.5; };
      opts.sort((a, b) => score(a) - score(b));
      ctx.do({ a: 'move', u: u.id, col: opts[0].col, row: opts[0].row });
    }
  }

  // --- Reclutar ---------------------------------------------------------------
  function recruitAll(ctx) {
    const { game, map, me, level } = ctx;
    const p = game.players[me];
    for (let guard = 0; guard < 20; guard++) {
      look(ctx);
      const cities = ctx.myCities.filter(c => !R.unitAt(game, c.col, c.row));
      const army = game.units.filter(u => u.owner === me && !U[u.type].skills.includes('civil') && !R.isShip(u)).length;
      const settlers = game.units.filter(u => u.owner === me && u.type === 'colono').length;
      // Con comida de sobra, llena las plazas de sus ciudades.
      const wantArmy = p.food > 15 + level.keepFood * 3 ? Math.ceil(ctx.myCities.length * level.maxArmyPerCity) : Math.ceil(ctx.myCities.length * level.armyPerCity + (ctx.plan && ctx.plan.go ? 2 : 0));
      const underAttack = ctx.myCities.some(c => ctx.enemies.some(e => dist(e, c) <= 3 && !U[e.type].skills.includes('civil')));
      if (level.clearCities) clearCities(ctx);
      let done = !underAttack && recruitShip(ctx);
      // Colonos: si quiere más ciudades, sabe dónde ponerlas y no hay peligro.
      if (!done && cities.length && !underAttack && settlers === 0 && ctx.myCities.length < level.cities && army >= Math.min(2, ctx.myCities.length)) {
        const c = cities.find(x => !R.recruitProblem(game, map, x, 'colono'));
        if (c && hasSpotNear(ctx, c)) done = !!ctx.do({ a: 'recruit', city: c.id, type: 'colono' });
      }
      if (!done && cities.length && (army < wantArmy || underAttack)) {
        const types = Object.keys(U).filter(k => !U[k].sea && !NO_RECRUIT.includes(k));
        const keepFood = underAttack ? 0 : level.keepFood;
        const keepDock = shipsMissing(ctx); // deja sitio en las ciudades con muelle para sacar barcos
        for (const c of cities.sort((a, b) => b.level - a.level)) {
          if (keepDock && R.cityDocks(game, map, c, 'carabela').length && !underAttack) continue;
          const ok = types.filter(k => !R.recruitProblem(game, map, c, k) && R.unitCost(game, me, k) <= p.food - keepFood);
          if (!ok.length) continue;
          const ranged = game.units.filter(u => u.owner === me && U[u.type].range > 1).length;
          // Difícil, ya avanzada la partida: más tropas que disparan de lejos (rompen los frentes atascados y disparan por encima del agua).
          const late = level.counters && game.round >= level.pushFrom && ranged * 2 < army;
          const val = (k) => unitValue(k, ranged, army) + (level.counters ? counterValue(ctx, c, k) : 0) + (late && U[k].range > 1 ? 4 : 0);
          ok.sort((a, b) => val(b) - val(a));
          done = !!ctx.do({ a: 'recruit', city: c.id, type: ok[0] });
          if (done) break;
        }
      }
      if (!done) return;
    }
  }
  // Normal y Difícil: si una tropa suya está parada en una ciudad que podría reclutar y no hay enemigos cerca,
  // se aparta a una casilla de al lado para dejar sitio (antes se quedaban sin reclutar con comida de sobra).
  function clearCities(ctx) {
    const { game, map, me } = ctx;
    for (const c of ctx.myCities) {
      const u = R.unitAt(game, c.col, c.row);
      if (!u || u.owner !== me || u.moved || R.isShip(u)) continue;
      if (R.cityUnits(game, c).length >= R.cityCapacity(game, map, c)) continue;
      if (ctx.enemies.some(e => !U[e.type].skills.includes('civil') && dist(e, c) <= 2)) continue;
      const near = [...R.reachable(game, map, u).values()].filter(d => !d.embark && dist(d, c) === 1 && !R.cityAt(game, d.col, d.row));
      if (!near.length) continue;
      near.sort((a, b) => R.terrainDef(map, u, b.col, b.row, game) - R.terrainDef(map, u, a.col, a.row, game));
      ctx.do({ a: 'move', u: u.id, col: near[0].col, row: near[0].row });
    }
  }
  // Difícil: elige la tropa que mejor sirve contra las tropas enemigas que ve (piedra, papel o tijera).
  function counterValue(ctx, city, k) {
    const { game, map, me } = ctx;
    const foes = ctx.enemies.filter(e => !U[e.type].skills.includes('civil') && !R.isShip(e));
    if (!foes.length) return 0;
    const types = [...new Set(foes.map(e => e.type))];
    const mine = { id: -5, type: k, owner: me, col: city.col, row: city.row, hp: U[k].hp };
    let sum = 0;
    for (const t of types) {
      const n = foes.filter(e => e.type === t).length;
      const foe = { id: -6, type: t, owner: foes.find(e => e.type === t).owner, col: city.col, row: city.row, hp: U[t].hp };
      const a = R.preview(game, map, mine, foe), b = R.preview(game, map, foe, mine);
      // lo que hago yo menos lo que me hacen, en proporción a la vida de cada uno
      sum += n * ((a.dealt - a.back) / U[t].hp - (b.dealt - b.back) / U[k].hp);
    }
    return 4 * sum / foes.length;
  }
  function unitValue(k, ranged, army) {
    const u = U[k];
    let v = u.atk * 3 + u.def * 1.5 + u.hp / 5 + (u.move - 1) * 1.5 + (u.range - 1) * 1.5;
    if (u.range > 1 && ranged * 3 < army) v += 2; // que haya alguno que dispare
    if (u.skills.includes('pesada')) v -= 1;
    return v;
  }
  function hasSpotNear(ctx, c) {
    const fake = { id: -1, col: c.col, row: c.row, type: 'colono', owner: ctx.me };
    const s = bestSpot(ctx, fake);
    return !!s && dist(s, c) <= 6;
  }

  const api = { LEVELS, playTurn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PEBot = api;
})(this);
