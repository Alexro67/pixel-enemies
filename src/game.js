// Pixel Enemies - pantalla de juego (Phaser 3): mapa, ciudades, tropas y turnos.
(function () {
  'use strict';
  const T = window.PETiles, M = window.PEMap, R = window.PERules, U = window.PEUnits;
  const FACTION_COLORS = R.FACTIONS.map(f => f.color);
  const FACTION_NAMES = R.FACTIONS.map(f => f.name);
  // Facciones de la partida en un solo móvil (se eligen al empezar una nueva).
  let PLAYERS = (localGet('pe.players', '0,1').split(',').map(Number).filter(n => n >= 0 && n < 6));
  if (PLAYERS.length < 2) PLAYERS = [0, 1];
  // Quién maneja cada jugador: '' = una persona; 'facil', 'normal' o 'dificil' = la máquina (el bot).
  let BOTS = localGet('pe.bots', '').split(',').map(b => (['facil', 'normal', 'dificil'].includes(b) ? b : ''));
  const RELIEF = true;          // casillas con un poco de relieve, como una maqueta
  const DPR = Math.min(3, window.devicePixelRatio || 1); // más resolución en pantallas nítidas
  const SAVE_KEY = 'pe.partida3'; // (v2: con ciudades; las partidas guardadas de antes no sirven)

  const state = {
    size: localGet('pe.size', 'pequeno'),
    type: localGet('pe.type', 'costas'),
    abundance: localGet('pe.abundance', 'normal'),
    armies: 'real', // (el modo Prueba se quitó: Alex. Solo lo usa el tutorial por dentro)
    fog: localGet('pe.fog2', '1') === '1', // niebla puesta por defecto (clave nueva para no heredar el 'no' de antes)
    map: null,
    game: null,
    me: null,      // en partidas online: qué jugador eres tú (null = todos en el mismo móvil)
    orders: [],    // órdenes hechas en este turno
  };
  window.PEState = state; // para pruebas desde la consola
  function localGet(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function localSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin guardado */ } }
  // Animaciones pequeñas (polvo, brillos, tropas que respiran...). Se pueden quitar en Ajustes.
  const REDUCE = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  function FX() { return localGet('pe.anim', REDUCE ? '0' : '1') === '1'; }
  const hexColor = (c) => Phaser.Display.Color.HexStringToColor(c).color;
  const factionOf = (owner) => state.game.players[owner].faction;
  const nameOf = (owner) => FACTION_NAMES[factionOf(owner)];
  const sc0 = () => window.PEGame || {};
  // Sonido y vibración (src/sound.js). Si no hay, no pasa nada.
  const snd = (n, d) => { if (window.PESound) window.PESound.play(n, d); };
  const unitName = (u) => `${R.UNITS[u.type].label} de ${nameOf(u.owner)}`;
  // La capital se llama como la facción; las demás llevan un número (Irun 2, Irun 3...).
  const isBot = (owner) => !!(state.game && state.game.players[owner] && state.game.players[owner].bot);
  const humans = () => state.game.players.map((p, i) => i).filter(i => !state.game.players[i].bot);
  // Nombre para los carteles: "Irun (máquina)" si lo lleva el bot.
  // Iconos: lo que da un edificio ({oro}+2 {comida}+1) y el dibujo de una tropa para los botones.
  const ICON = { oro: '{oro}', comida: '{comida}' };
  const givesIcons = (g) => Object.entries(g).map(([k, v]) => `${ICON[k] || k}+${v}`).join(' ');
  const RES_ICON = { caza: '{caza}', pesca: '{pesca}', trigo: '{comida}', mineral: '{mineral}', lena: '{lena}' };
  // Ventaja de cada facción en corto, con dibujos.
  const PERK_SHORT = ['{muralla} Murallas y torres {oro}-1', '{camino} Caminos {oro}-1', '{barco} Barcos {comida}-1', '{caza} Puesto de caza {oro}-1', '{defensa} Fortificar {oro}-2', '{lena} Aserradero {oro}-1'];
  const flagPic = (f) => {
    const sc = window.PEGame, k = `flag_${f}`;
    return sc && sc.textures && sc.textures.exists(k) ? sc.textures.get(k).getSourceImage().toDataURL() : '';
  };
  const unitPic = (type, owner) => {
    const sc = window.PEGame, k = `u_${type}_${factionOf(owner)}`;
    return sc && sc.textures && sc.textures.exists(k) ? sc.textures.get(k).getSourceImage().toDataURL() : '';
  };
  // Fichas cortas de tecnologías (Alex: menos texto, más dibujos). Cada edificio: su dibujo y lo que da.
  const BUILD_ICON = { caza: '{caza}', mina: '{mineral}', aserradero: '{lena}', puerto: '{pesca}', muelle: '{barco}', mercado: '{oro}',
    taller: '{construir}', templo: '{sanar}', molino: '{comida}', santuario: '{nivel}' };
  const BUILD_TIP = {
    caza: 'En {caza} · +2{comida}', mina: 'En {mineral} · +2{oro}', aserradero: 'En {lena} · +1{oro} (+1 con otro bosque)',
    puerto: 'En {pesca} · +1{comida} +1{oro} · saca barcas', muelle: 'Costa o río · de aquí salen los barcos',
    mercado: '+1{oro} por edificio al lado · cambia 4 {comida} por 1 {oro}', taller: '+1{oro} por mina, cantera o aserradero al lado · edificios {oro}-1',
    templo: '+1{comida} por granja, caza o puerto al lado · cura {vida}2', molino: '+1{comida} por plantación al lado · varios por ciudad',
    santuario: 'Ciudad {nivel}4 · aquí salen las legendarias',
  };
  function techTips(g, who, id) {
    const E = R.ECON;
    return ({
      caza: [`{camino} Caminos y puentes {oro}${R.roadCost(g, who)} · medio paso · ciudad unida a la capital +1{oro}`, `{ampliar} Ampliar territorio {oro}${E.expandCost}`],
      fortificacion: [`{defensa} Fortificar ciudad {oro}${R.fortCost(g, who)} · +${E.fortDefense}{defensa}`],
      murallas: [`{muralla} Muralla {oro}${R.structCost(g, who, 'muralla')} · {vida}${E.wallHp} · nadie pasa · +2{defensa}`, `{torre} Torre {oro}${R.structCost(g, who, 'torre')} · {vida}${E.towerHp} · ve a 3`],
      gremios: ['{subir} Subir de nivel: 1 edificio menos'],
      comercio: ['{oro} Toca el mercado: 4 {comida} ⇄ 1 {oro}, 3 veces por turno'],
      lenadores: ['{defensa} +1 a tu infantería en el bosque'],
      tala: [`{talar} Talar bosque {oro}${E.fellCost} · queda llanura`],
      forja: ['{construir} Con taller: edificios {oro}-1 en esa ciudad'],
      montaneros: ['{defensa} +1 a tus tropas en la montaña'],
      astilleros: ['{barco} Sale de un muelle de costa'],
      armada: ['{barco} Sale de un muelle de costa'],
      escritura: ['{tecnologia} Las demás te cuestan {oro}-1'],
      monasterios: ['{sanar} Cerca de un templo, tus tropas se curan {vida}2 solas'],
      mitos: ['{nivel} Legendarias: 1 de cada a la vez'],
    })[id] || [];
  }
  // La persona que mira el móvil: en online tú; contra la máquina, la única persona; si sois varios en el mismo móvil, nadie en concreto.
  const viewer = () => (state.me !== null ? state.me : state.game && humans().length === 1 ? humans()[0] : null);
  const label = (owner) => nameOf(owner) + (isBot(owner) ? ' (máquina)' : '');
  const cityName = (c) => FACTION_NAMES[state.game.players[c.origin].faction] + (c.number > 1 ? ' ' + c.number : '');
  // Números del daño que vas a hacer: con fondo oscuro, para que se lean encima de cualquier cosa.
  const PXFONT = '"Pixelify Sans", monospace'; // letra pixel art en todo (Alex)
  const DMG_STYLE = { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '11px', color: '#fff4ee', backgroundColor: '#7a1410', padding: { x: 3, y: 1 } };
  const citySize = (lvl) => (lvl <= 2 ? 1 : lvl <= 4 ? 2 : 3);
  // Vecinos en el orden E, O, NO, NE, SO, SE (el mismo que usan los dibujos).
  function roadMask(t) {
    let mask = 0;
    sideNeighbors(t.col, t.row).forEach(([c, r], i) => { if (R.hasRoad(state.game, c, r)) mask |= 1 << i; });
    return mask;
  }
  // Casilla con edificio y camino: suelo, luego el camino, y encima lo que el edificio cambia del suelo.
  function roadUnder(ground, built, road) {
    const w = built.width, h = built.height, cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const read = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const g = read(ground), b = read(built);
    ctx.drawImage(ground, 0, 0); ctx.drawImage(road, 0, 0);
    const out = ctx.getImageData(0, 0, w, h), d = out.data;
    for (let i = 0; i < d.length; i += 4) {
      if (g[i] === b[i] && g[i + 1] === b[i + 1] && g[i + 2] === b[i + 2] && g[i + 3] === b[i + 3]) continue;
      d[i] = b[i]; d[i + 1] = b[i + 1]; d[i + 2] = b[i + 2]; d[i + 3] = b[i + 3];
    }
    ctx.putImageData(out, 0, 0);
    return cv;
  }
  function sideNeighbors(col, row) {
    const odd = row & 1;
    const dirs = odd ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]] : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
    return dirs.map(([dc, dr]) => [col + dc, row + dr]);
  }

  class MapScene extends Phaser.Scene {
    constructor() { super('map'); }

    create() {
      this.makeTextures();
      this.cameras.main.setBackgroundColor('#1b2f4f');
      this.input.addPointer(2);
      this.setupControls();
      window.addEventListener('resize', () => {
        this.scale.resize(window.innerWidth * DPR, window.innerHeight * DPR);
        this.scale.setZoom(1 / DPR);
        this.fitCamera();
      });
      window.PEGame = this;
      if (window.PEOnline && window.PEOnline.boot()) return; // enlace de partida online
      this.startLocal();
      ui.showMenu();
    }
    // Partida en un solo móvil: la guardada, o una nueva.
    startLocal() {
      state.tutorial = false;
      const asked = new URLSearchParams(location.search).get('mapa');
      const saved = loadGame();
      if (saved && (!asked || asked === saved.seed)) this.startGame(saved);
      else this.startGame({ seed: asked || undefined });
    }

    makeTextures() {
      const combos = { llanura: ['trigo'], bosque: ['caza', 'lena'], montana: ['mineral'],
        costa: ['pesca'], rio: ['pesca'], mar: [] };
      for (const terrain of Object.keys(M.TERRAIN).filter(k => k !== 'rio'))
        for (const res of [null, ...combos[terrain]])
          for (let v = 0; v < T.VARIANTS; v++)
            this.addTex(`t_${terrain}_${res || 'nada'}_${v}`, T.makeTerrainCanvas(terrain, res, v));
      FACTION_COLORS.forEach((c, i) => {
        this.addTex(`flag_${i}`, T.makeFlagCanvas(c, R.FACTIONS[i].emblem));
        U.TYPES.forEach(type => this.addTex(`u_${type}_${i}`, U.makeUnitCanvas(type, c, i)));
      });
      this.addTex('fog', T.makeFogCanvas());
      this.addTex('select', T.makeOutlineCanvas('#fff6c8'));
      this.addTex('hl_move', T.makeFillCanvas('#dff4ff', 120, '#bfe8ff'));
      this.addTex('hl_attack', T.makeFillCanvas('#ff4a3a', 120, '#ff3b2e'));
      const arrow = new T.Pix(12, 3);
      arrow.rect(0, 1, 9, 1, '#6b4426'); arrow.rect(9, 0, 2, 3, '#c9ced6'); arrow.set(11, 1, '#e4e8ee');
      arrow.set(0, 0, '#f4f0e0'); arrow.set(0, 2, '#f4f0e0');
      this.addTex('arrow', arrow.done());
      const ball = new T.Pix(6, 6);
      ball.ellipse(3, 3, 2.8, 2.8, null, (u, v) => (u + v < -0.4 ? '#c9ced6' : '#4a4e56'));
      this.addTex('ball', ball.done());
      const px = new T.Pix(2, 2);
      px.rect(0, 0, 2, 2, '#ffffff');
      this.addTex('px', px.done()); // un puntito para el polvo y los brillos
    }
    // Al alejar el zoom, suaviza (se ve mejor); al acercar, píxeles nítidos.
    addTex(key, canvas) {
      const tex = this.textures.addCanvas(key, canvas);
      const gl = this.renderer.gl, glt = tex && tex.source[0].glTexture;
      if (gl && glt) {
        gl.bindTexture(gl.TEXTURE_2D, glt.webGLTexture || glt);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }

    // --- Partida -------------------------------------------------------------
    // saved: { seed, size, type, abundance, armies, game } o solo { seed } para una nueva.
    startGame(saved) {
      const online = !!saved.online, tuto = !!saved.tutorial;
      state.tutorial = tuto;
      if (tuto) saved = { seed: window.PETutorial.SEED, size: 'mini', type: 'continente', abundance: 'normal', armies: 'prueba', fog: false, players: [0, 1], game: null, tutorial: true };
      state.me = online ? saved.me : null;
      state.names = online ? saved.names : null;
      state.orders = saved.orders || [];
      document.body.classList.toggle('online', online);
      if (online) state.fog = true; // en online la niebla va siempre puesta
      const players = saved.players || (saved.game ? saved.game.players.map(p => p.faction) : PLAYERS);
      if (saved.game || online || tuto) {
        state.size = saved.size; state.type = saved.type; state.abundance = saved.abundance; state.armies = ({ cerca: 'prueba', lejos: 'real' })[saved.armies] || saved.armies;
        if (!online) state.fog = !!saved.fog;
      }
      // gen: versión del generador de mapas (2 = costas con bahías). Las partidas guardadas antes siguen con su mapa de siempre.
      state.gen = saved.game || online ? (saved.gen || 1) : M.GEN;
      const map = M.generate({ seed: saved.seed, size: state.size, type: state.type, abundance: state.abundance, players: players.length, gen: state.gen });
      state.map = map;
      state.game = saved.game || R.newGame({ map, players, close: state.armies === 'prueba', army: state.armies });
      if (tuto) { window.PETutorial.setup(state.game, map); state.game.players[1].bot = 'tutorial'; }
      else if (!saved.game && !online) state.game.players.forEach((p, i) => { if (BOTS[i]) p.bot = BOTS[i]; });
      state.viewer = null;
      R.applyCleared(state.game, map);
      this.drawMap();
      this.drawUnits();
      this.applyFog();
      this.fitCamera();
      this.news(true);
      ui.onMap(map);
      if (online) { if (state.game.winner !== null) ui.showWinner(); return; }
      saveGame();
      if (tuto) { ui.onTurn(); this.focusPlayer(); return; }
      if (state.game.winner !== null) ui.showWinner();
      else if (isBot(state.game.turn) && !saved.game) ui.showStart(() => this.runBots());
      else if (isBot(state.game.turn)) this.runBots();
      else ui.showHandover(!saved.game);
    }
    // Juegan los bots que tengan el turno, uno detrás de otro, y se ve lo que hacen.
    async runBots() {
      if (this.botsRunning) return;
      this.botsRunning = true;
      const g0 = state.game;
      // Se ve con los ojos de la persona que jugó la última (o la primera, si aún no ha jugado nadie).
      if (state.viewer === null || state.viewer === undefined || isBot(state.viewer)) state.viewer = humans()[0];
      while (state.game.winner === null && isBot(state.game.turn)) {
        if (!humans().some(i => state.game.players[i].alive)) break;
        const who = state.game.turn;
        ui.onTurn();
        ui.say(`{maquina} ${FACTION_NAMES[factionOf(who)]}...`);
        await this.wait(250);
        const start = JSON.parse(JSON.stringify(state.game));
        const res = state.game.players[who].bot === 'tutorial' ? this.passTurn() : window.PEBot.playTurn(state.game, state.map);
        $('bot-skip').hidden = false;
        await this.replay(start, res.orders, 1.6);
        $('bot-skip').hidden = true;
        // Por si se ha saltado: la partida queda tal cual la dejó el bot.
        state.game = res.game;
        R.applyCleared(state.game, state.map);
        if (this.skip) this.drawMap();
        this.drawUnits(); this.applyFog();
        this.news(); // si se ha saltado, aquí suenan las conquistas
        saveGame();
      }
      this.botsRunning = false;
      if (g0 && state.game.winner !== null) { ui.showWinner(); return; }
      if (!humans().some(i => state.game.players[i].alive)) { ui.showLost(); return; }
      this.drawUnits(); this.applyFog();
      if (state.tutorial) { ui.onTurn(); this.focusPlayer(); window.PETutorial.event('turn'); return; }
      ui.showHandover(false);
    }
    // La máquina del tutorial no hace nada: solo pasa turno.
    passTurn() {
      const game = JSON.parse(JSON.stringify(state.game));
      R.perform(game, state.map, { a: 'end' });
      return { orders: [{ a: 'end' }], game };
    }
    // Tutorial: una flecha que bota encima de una casilla.
    pointAt(col, row) {
      this.clearPoint();
      const p = this.unitPos(col, row);
      const g = this.add.graphics().setDepth(9998);
      g.fillStyle(0xffe14a, 1).lineStyle(3, 0x120c18, 1);
      g.beginPath(); g.moveTo(-11, -16); g.lineTo(11, -16); g.lineTo(0, 0); g.closePath(); g.fillPath(); g.strokePath();
      g.fillRect(-4, -30, 8, 15); g.strokeRect(-4, -30, 8, 15);
      g.x = p.x; g.y = p.y - 34;
      this.layer.add(g);
      this.pointer = g;
      this.pointTween = this.tweens.add({ targets: g, y: g.y - 10, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.panTo(col, row);
    }
    clearPoint() {
      if (this.pointTween) this.pointTween.stop();
      if (this.pointer) this.pointer.destroy();
      this.pointer = null; this.pointTween = null;
    }

    drawMap() {
      const map = state.map;
      if (this.selPulse) { this.selPulse.stop(); this.selPulse = null; }
      if (this.layer) this.layer.destroy(true);
      this.selected = null;
      this.layer = this.add.container(0, 0);
      this.tileImgs = [];
      this.decor = [];
      const variant = (t) => (t.col * 7 + t.row * 13) % T.VARIANTS;
      // bare: sin edificio (lo que se ve de una casilla descubierta que ahora no ves).
      const tex = (t, bare) => {
        const b = bare ? null : state.game.buildings[R.key(t.col, t.row)];
        if (b && t.terrain !== 'rio') {
          const key = `t_${t.terrain}_${t.resource || 'nada'}_${variant(t)}_${b}`;
          if (!this.textures.exists(key)) this.addTex(key, T.makeTerrainCanvas(t.terrain, t.resource, variant(t), 0, b));
          if (!state.game.roads[R.key(t.col, t.row)]) return key;
          // Con camino: el camino va por el suelo y el edificio se dibuja encima (así no lo tapa).
          const mask = roadMask(t), rkey = `${key}_r${mask}`;
          if (!this.textures.exists(rkey)) {
            const ground = this.textures.get(`t_${t.terrain}_${t.resource || 'nada'}_${variant(t)}`).getSourceImage();
            this.addTex(rkey, roadUnder(ground, this.textures.get(key).getSourceImage(), T.makeRoadCanvas(mask, false)));
          }
          return rkey;
        }
        if (t.terrain !== 'rio') return `t_${t.terrain}_${t.resource || 'nada'}_${variant(t)}`;
        // Los ríos se dibujan según hacia dónde siguen (otro río o el mar).
        const odd = t.row & 1;
        const dirs = odd ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
                         : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
        let open = 0;
        dirs.forEach(([dc, dr], i) => {
          const n = M.tileAt(map, t.col + dc, t.row + dr);
          if (n && (n.terrain === 'rio' || M.TERRAIN[n.terrain].water)) open |= 1 << i;
        });
        const key = `t_rio_${t.resource || 'nada'}_${variant(t)}_${open}` + (b ? '_' + b : '');
        if (!this.textures.exists(key)) this.addTex(key, T.makeTerrainCanvas('rio', t.resource, variant(t), open, b));
        return key;
      };

      for (const t of map.tiles) {
        const o = T.tileOrigin(t.col, t.row);
        const img = this.add.image(o.x, o.y, tex(t)).setOrigin(0, 0);
        // El agua va siempre por debajo, así se ve el borde de la tierra sobre ella.
        img.setDepth(M.TERRAIN[t.terrain].water ? t.row - 1000 : t.row);
        this.layer.add(img);
        this.tileImgs.push(img);
        this.decor.push([]);
      }
      this.hlLayer = [];
      this.selectImg = this.add.image(0, 0, 'select').setOrigin(0, 0).setVisible(false).setDepth(999);
      this.layer.add(this.selectImg);
      // La casilla elegida late despacito.
      if (FX()) this.selPulse = this.tweens.add({ targets: this.selectImg, alpha: 0.55, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.unitViews = new Map();
      this.cityObjs = [];
      this.layer.sort('depth');

      this.texOf = tex;
      this.worldW = map.cols * T.COL_STEP + T.COL_STEP / 2;
      this.worldH = (map.rows - 1) * T.ROW_STEP + T.TH;
    }

    // --- Ciudades y territorio en pantalla ---------------------------------
    drawCities() {
      const game = state.game, map = state.map;
      this.cityObjs.forEach(o => o.destroy());
      this.cityObjs = [];
      this.cityImgs = new Map(); this.structImgs = new Map(); // para animarlas (aparecer, saltito)
      // Territorio: velo y borde del color del dueño en las casillas que son suyas.
      for (const t of map.tiles) {
        if (t.hidden) continue;
        const city = R.ownerOfTile(game, t.col, t.row);
        if (!city) continue;
        let mask = 0;
        sideNeighbors(t.col, t.row).forEach(([c, r], i) => {
          const other = R.ownerOfTile(game, c, r);
          if (!other || other.owner !== city.owner) mask |= 1 << i;
        });
        const f = factionOf(city.owner), key = `border_${f}_${mask}`;
        if (!this.textures.exists(key)) this.addTex(key, T.makeBorderCanvas(FACTION_COLORS[f], mask));
        const water = M.TERRAIN[t.terrain].water;
        const img = this.add.image(T.tileOrigin(t.col, t.row).x, this.tileY(t), key).setOrigin(0, 0)
          .setDepth(water ? t.row - 1000 + 0.3 : t.row + 0.3);
        this.layer.add(img); this.cityObjs.push(img);
      }
      // Caminos (en el río, puentes).
      for (const t of map.tiles) {
        if (t.hidden || !game.roads[R.key(t.col, t.row)]) continue;
        if (game.buildings[R.key(t.col, t.row)] && t.terrain !== 'rio') continue; // ya va dibujado debajo del edificio
        const mask = roadMask(t);
        const bridge = t.terrain === 'rio' ? 1 : 0, key = `road_${mask}_${bridge}`;
        if (!this.textures.exists(key)) this.addTex(key, T.makeRoadCanvas(mask, !!bridge));
        const img = this.add.image(T.tileOrigin(t.col, t.row).x, T.tileOrigin(t.col, t.row).y, key).setOrigin(0, 0).setDepth(t.row + 0.25);
        this.layer.add(img); this.cityObjs.push(img);
      }
      // Murallas (unidas con las de al lado) y torres, con la vida si están dañadas.
      const hpTag = (x, y, hp, depth) => {
        const txt = this.add.text(x, y, String(hp), { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '10px', color: '#ffe08a',
          stroke: '#1a1420', strokeThickness: 3 }).setResolution(6).setOrigin(0.5, 0.5).setDepth(depth);
        this.layer.add(txt); this.cityObjs.push(txt);
      };
      for (const t of map.tiles) {
        const st = R.structAt(game, t.col, t.row);
        if (t.hidden || !st) continue;
        const f = factionOf(st.owner), hurt = st.hp < st.max ? 1 : 0, o = T.tileOrigin(t.col, t.row);
        let key;
        if (st.kind === 'muralla') {
          let mask = 0;
          sideNeighbors(t.col, t.row).forEach(([c, r], i) => { if (R.structAt(game, c, r) || R.cityAt(game, c, r)) mask |= 1 << i; });
          const gate = game.roads[R.key(t.col, t.row)] ? 1 : 0; // un camino que la cruza: se dibuja una puerta
          key = `wall_${f}_${mask}_${hurt}_${gate}`;
          if (!this.textures.exists(key)) this.addTex(key, T.makeWallCanvas(FACTION_COLORS[f], mask, !!hurt, !!gate));
        } else {
          key = `tower_${f}_${hurt}`;
          if (!this.textures.exists(key)) this.addTex(key, T.makeTowerCanvas(FACTION_COLORS[f], !!hurt));
        }
        const img = this.add.image(o.x, o.y, key).setOrigin(0, 0).setDepth(t.row + 0.6);
        this.layer.add(img); this.cityObjs.push(img); this.structImgs.set(R.key(t.col, t.row), img);
        if (hurt) hpTag(o.x + T.W / 2 + 12, o.y + T.TOP + 8, st.hp, t.row + 0.95);
      }
      for (const c of game.cities) {
        const t = M.tileAt(map, c.col, c.row);
        if (t.hidden) continue;
        const o = T.tileOrigin(c.col, c.row), lvl = R.cityLevel(game, map, c), f = factionOf(c.owner);
        const ckey = `city_${f}_${citySize(lvl)}_${c.capital ? 1 : 0}_${c.fort ? 1 : 0}`;
        if (!this.textures.exists(ckey)) this.addTex(ckey, T.makeCityCanvas(FACTION_COLORS[f], citySize(lvl), c.capital, c.fort, R.FACTIONS[f].emblem));
        const img = this.add.image(o.x, o.y, ckey).setOrigin(0, 0).setDepth(c.row + 0.6);
        const label = this.add.text(o.x + T.W / 2, o.y + T.TOP + T.H + 2, `${cityName(c)} · Nv ${lvl}`,
          { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '9px', color: f === 1 ? '#2b1d3a' : '#ffffff',
            backgroundColor: FACTION_COLORS[f], padding: { x: 2, y: 0 } }).setResolution(6).setOrigin(0.5, 0.5).setDepth(c.row + 1.7); // por encima del terreno de abajo, pero las tropas de abajo se ven por encima (revisión)
        this.layer.add([img, label]); this.cityObjs.push(img, label); this.cityImgs.set(c.id, img);
      }
      this.layer.sort('depth');
    }

    // --- Tropas en pantalla -------------------------------------------------
    unitPos(col, row) {
      const o = T.tileOrigin(col, row), t = M.tileAt(state.map, col, row);
      const sea = t && (t.terrain === 'costa' || t.terrain === 'mar') && RELIEF ? T.WATER_DROP : 0; // en el mar, un poco más abajo
      return { x: o.x + T.W / 2, y: o.y + T.TOP + T.H / 2 + 9 + sea };
    }
    drawUnits() {
      const game = state.game, alive = new Set(game.units.map(u => u.id));
      for (const [id, v] of this.unitViews) if (!alive.has(id)) { v.destroy(); this.unitViews.delete(id); }
      for (const u of game.units) {
        let v = this.unitViews.get(u.id);
        if (!v) {
          v = this.add.container(0, 0);
          const img = this.add.image(0, 0, `u_${u.type}_${factionOf(u.owner)}`).setOrigin(0.5, 1);
          img.setFlipX(u.owner % 2 === 1); // los de Irun miran a la izquierda
          const hp = this.add.text(11, -33, '', { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '11px',
            color: '#ffffff', stroke: '#1a1420', strokeThickness: 3 }).setResolution(6).setOrigin(0.5, 0.5);
          const ring = this.add.ellipse(0, -2, 26, 9).setStrokeStyle(2, Phaser.Display.Color.HexStringToColor(FACTION_COLORS[factionOf(u.owner)]).color, 0.95);
          const charm = this.add.text(-12, -36, '💫', { fontSize: '11px' }).setResolution(6).setOrigin(0.5, 0.5).setVisible(false);
          v.add([ring, img, hp, charm]);
          v.img = img; v.hp = hp; v.charm = charm;
          if (R.isShip(u)) { // cuántas tropas lleva a bordo
            v.cargo = this.add.text(-14, -30, '', { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '10px', color: '#ffffff',
              backgroundColor: '#3a2a1a', padding: { x: 2, y: 0 } }).setResolution(6).setOrigin(0.5, 0.5);
            v.add(v.cargo);
          }
          this.layer.add(v);
          this.unitViews.set(u.id, v);
        }
        const p = this.unitPos(u.col, u.row);
        v.setPosition(p.x, p.y).setDepth(u.row + 0.8);
        this.refreshUnit(u);
      }
      this.layer.sort('depth');
    }
    refreshUnit(u) {
      const v = this.unitViews.get(u.id), game = state.game;
      if (!v) return;
      // Las tropas que van en un barco no se ven: el barco enseña cuántas lleva.
      if (u.aboard) { const p = this.unitPos(u.col, u.row); v.setPosition(p.x, p.y).setVisible(false); return; }
      if (v.cargo) { const n = R.passengers(game, u).length; v.cargo.setText(n ? `👤${n}` : '').setVisible(n > 0); }
      v.hp.setText(String(u.hp));
      if (v.charm) v.charm.setVisible(!!u.charmed); // encantada por una lamia
      v.hp.setColor(R.weak(u) ? '#ff7a6a' : u.hp < R.UNITS[u.type].hp ? '#ffe08a' : '#ffffff');
      // Las tropas del jugador que ya no pueden hacer nada se ven apagadas.
      const tired = u.owner === game.turn && !R.canDoSomething(game, state.map, u);
      v.img.setTint(tired ? 0xb4b4b4 : 0xffffff);
      v.setAlpha(tired ? 0.75 : 1);
      v.setVisible(!this.isHidden(u.col, u.row));
    }
    refreshAll() { state.game.units.forEach(u => this.refreshUnit(u)); }

    // --- Niebla: solo se ve lo que ven tus tropas (1 casilla; 2 si exploran o están en montaña) ---
    isHidden(col, row) {
      const t = M.tileAt(state.map, col, row);
      return !!(t && t.hidden);
    }
    applyFog() {
      const map = state.map, game = state.game;
      // En online, ves lo tuyo aunque no sea tu turno; con bots, mientras juegan ves lo que ve la persona.
      const me = state.me !== null ? state.me : isBot(game.turn) && state.viewer !== null && state.viewer !== undefined ? state.viewer : game.turn;
      const seen = R.visibleTo(game, map, me);
      if (!this.replaying) R.markExplored(game, map, me, seen); // lo que ves ahora queda descubierto para siempre
      map.tiles.forEach((t, i) => {
        const hidden = state.fog && !seen.has(R.key(t.col, t.row));
        // Negra solo si nunca se ha visto; si ya se descubrió, se ve el terreno (sin tropas ni edificios), más oscuro.
        const black = hidden && !R.isExplored(game, me, i);
        this.tileImgs[i].setTexture(black ? 'fog' : this.texOf(t, hidden));
        if (hidden && !black) this.tileImgs[i].setTint(0x6a6a84); else this.tileImgs[i].clearTint();
        this.tileImgs[i].setDepth(M.TERRAIN[t.terrain].water && !black ? t.row - 1000 : t.row);
        this.decor[i].forEach(d => d.setVisible(!hidden));
        t.hidden = hidden; t.black = black;
      });
      this.drawCities();
      this.refreshAll();
      this.layer.sort('depth');
    }

    // --- Seleccionar, mover y atacar -----------------------------------------
    clearHighlights() {
      this.hlLayer.forEach(o => o.destroy());
      this.hlLayer = [];
    }
    tileY(t) { return T.tileOrigin(t.col, t.row).y + (M.TERRAIN[t.terrain].water && RELIEF ? T.WATER_DROP : 0); }
    selectTile(t) {
      if (!t) { this.selectImg.setVisible(false); return; }
      this.selectImg.setPosition(T.tileOrigin(t.col, t.row).x, this.tileY(t)).setVisible(true);
    }
    selectUnit(u) {
      this.clearHighlights();
      this.selected = u;
      if (!u) { this.selectTile(null); ui.onTile(null); return; }
      this.selectTile(M.tileAt(state.map, u.col, u.row));
      const game = state.game, map = state.map;
      if (u.owner === game.turn) {
        if (!this.replaying) { snd('elegir'); if (state.tutorial && window.PETutorial) window.PETutorial.event('unit', u); }
        this.moves = R.reachable(game, map, u);
        for (const m of this.moves.values()) {
          const o = T.tileOrigin(m.col, m.row);
          const img = this.add.image(o.x, this.tileY(M.tileAt(map, m.col, m.row)), 'hl_move').setOrigin(0, 0).setDepth(m.row + 0.5);
          this.layer.add(img); this.hlLayer.push(img);
          this.fadeIn(img, 25 * M.distance(u.col, u.row, m.col, m.row));
        }
        // Colono: una banderita en las casillas azules donde podría fundar.
        this.foundSpots = 0;
        if (u.type === 'colono') for (const m of this.moves.values()) {
          if (R.foundProblem(game, map, Object.assign({}, u, { col: m.col, row: m.row, acted: false }))) continue;
          this.foundSpots++;
          const o = T.tileOrigin(m.col, m.row);
          const f = this.add.image(o.x + T.W / 2 + 4, o.y + T.TOP + T.H / 2 - 6, `flag_${factionOf(u.owner)}`).setDepth(m.row + 0.55);
          this.layer.add(f); this.hlLayer.push(f);
        }
        this.targets = R.targets(game, u).filter(e => !this.isHidden(e.col, e.row));
        for (const e of this.targets) {
          const o = T.tileOrigin(e.col, e.row), pv = R.preview(game, map, u, e);
          const img = this.add.image(o.x, this.tileY(M.tileAt(map, e.col, e.row)), 'hl_attack').setOrigin(0, 0).setDepth(e.row + 0.5);
          // Cuánto le quitarías (y cuánto te devolvería), antes de atacar.
          const txt = this.add.text(o.x + T.W / 2 - 14, o.y + T.TOP + T.H - 12, `-${pv.dealt}` + (pv.back ? ` ↩${pv.back}` : '') + (pv.burns.length ? ` ${pv.splash ? '💥' : '🔥'}${pv.burns.length}` : ''),
            DMG_STYLE).setResolution(6).setOrigin(0.5, 0.5).setDepth(995); // por encima de todo, para que siempre se lea
          this.layer.add([img, txt]); this.hlLayer.push(img, txt);
          this.fadeIn(img, 60); this.fadeIn(txt, 60);
        }
        // Murallas y torres enemigas que puede golpear.
        this.structTargets = R.structTargets(game, u).filter(s => !this.isHidden(s.col, s.row));
        for (const s of this.structTargets) {
          const o = T.tileOrigin(s.col, s.row);
          const img = this.add.image(o.x, o.y, 'hl_attack').setOrigin(0, 0).setDepth(s.row + 0.5);
          const txt = this.add.text(o.x + T.W / 2 - 14, o.y + T.TOP + T.H - 12, `-${Math.min(s.hp, R.structDamage(u))}`,
            DMG_STYLE).setResolution(6).setOrigin(0.5, 0.5).setDepth(995);
          this.layer.add([img, txt]); this.hlLayer.push(img, txt);
        }
      } else { this.moves = new Map(); this.targets = []; this.structTargets = []; }
      this.layer.sort('depth');
      ui.onUnit(u);
    }

    async doMove(u, dest) {
      this.busy = true;
      this.clearHighlights();
      this.selectTile(null);
      const path = this.order({ a: 'move', u: u.id, col: dest.col, row: dest.row });
      if (!path) { this.busy = false; return; }
      const v = this.unitViews.get(u.id);
      if (v.visible || !this.isHidden(dest.col, dest.row)) snd(R.isShip(u) ? 'barco' : 'mover');
      if (!u.aboard && !v.visible && !this.isHidden(path[0].col, path[0].row)) v.setVisible(true); // baja del barco
      if (dest.cave) { // guardián de las cuevas: se mete en la roca y sale en la otra montaña
        const p = this.unitPos(dest.col, dest.row);
        await this.tween({ targets: v, alpha: 0, y: v.y + 8, duration: 220 });
        v.x = p.x; v.y = p.y + 8; v.setDepth(dest.row + 0.8); this.layer.sort('depth');
        await this.tween({ targets: v, alpha: 1, y: p.y, duration: 260 });
      }
      for (const step of (dest.cave ? [] : path)) {
        const p = this.unitPos(step.col, step.row);
        if (p.x !== v.x) v.img.setFlipX(p.x < v.x);
        const fromRow = Math.round(v.depth - 0.8);
        v.setDepth(Math.max(fromRow, step.row) + 0.8); this.layer.sort('depth');
        // Cada paso, un saltito; al pisar, un poco de polvo (o agua).
        if (FX() && !R.isShip(u) && v.visible) this.tweens.add({ targets: v.img, y: -4, duration: 75, yoyo: true, ease: 'Quad.easeOut' });
        await this.tween({ targets: v, x: p.x, y: p.y, duration: 150, ease: 'Sine.easeInOut' });
        if (v.visible) this.dust(step.col, step.row, p, 3);
        v.setDepth(step.row + 0.8); this.layer.sort('depth');
      }
      v.img.y = 0;
      v.setDepth(u.row + 0.8);
      this.applyFog();
      saveGame();
      this.busy = false;
      const ship = R.shipOf(state.game, u);
      if (ship) { this.drawUnits(); this.refreshAll(); }
      if (this.replaying) return;
      if (ship) { this.selectUnit(null); return; }
      if (u.landed && !this.isHidden(u.col, u.row)) { this.selectUnit(null); return; }
      // Si después de moverse puede atacar, se queda seleccionada.
      if (R.targets(state.game, u).some(e => !this.isHidden(e.col, e.row))) this.selectUnit(u);
      else this.selectUnit(null);
    }

    async doAttack(att, def) {
      this.busy = true;
      this.clearHighlights();
      this.selectTile(null);
      const ranged = R.UNITS[att.type].range > 1 && M.distance(att.col, att.row, def.col, def.row) > 1;
      const counterRanged = R.UNITS[def.type].range > 1 && M.distance(att.col, att.row, def.col, def.row) > 1;
      const result = this.order({ a: 'attack', u: att.id, t: def.id });
      if (!result) { this.busy = false; return; }
      const va = this.unitViews.get(att.id), vd = this.unitViews.get(def.id);
      va.img.setFlipX(vd.x < va.x);
      const burnViews = (result.burns || []).map(b => ({ b, v: this.unitViews.get(b.id) })).filter(x => x.v);
      await this.strike(va, vd, ranged, result.dealt);
      // Fuego del dragón: también quema a los de al lado.
      if (burnViews.length && !result.splash) snd('fuego');
      if (burnViews.length) await Promise.all(burnViews.map(({ b, v }) => (result.splash ? this.splashHit(v, b.dealt) : this.burn(va, v, b.dealt))));
      if (result.back > 0) {
        vd.img.setFlipX(va.x < vd.x);
        await this.strike(vd, va, counterRanged, result.back);
      }
      const dead = [[def, vd], [att, va]].filter(([u]) => u.hp <= 0)
        .concat(burnViews.filter(({ b }) => !R.unitById(state.game, b.id)).map(({ v }) => [{ hp: 0 }, v]));
      if (dead.length) snd(dead.some(([u]) => u.type && R.isShip(u)) ? 'hundir' : 'muere');
      await Promise.all(dead.map(([u, v]) => this.dieFx(v, u.type && R.isShip(u))));
      if (result.advanced) { // avanza a la casilla del que ha matado
        const p = this.unitPos(result.advanced.col, result.advanced.row);
        va.setDepth(Math.max(va.depth, result.advanced.row + 0.8)); this.layer.sort('depth');
        await this.tween({ targets: va, x: p.x, y: p.y, duration: 180, ease: 'Sine.easeInOut' });
      }
      this.drawUnits();
      this.refreshAll();
      saveGame();
      this.busy = false;
      // Un hostigador que aún no se ha movido puede irse después de atacar.
      const canLeave = !this.replaying && att.hp > 0 && state.game.winner === null && R.reachable(state.game, state.map, att).size > 0;
      const again = !this.replaying && att.hp > 0 && state.game.winner === null && result.kills && R.targets(state.game, att).some(e => !this.isHidden(e.col, e.row));
      this.selectUnit(canLeave || again ? att : null);
      if (state.game.winner !== null && !this.replaying) ui.showWinner();
    }
    // Un golpe: el atacante se lanza (o dispara una flecha) y sale el daño flotando.
    async strike(from, to, ranged, dmg) {
      const type = this.unitTypeOf(from) || 'miliciano';
      if (ranged) {
        const ball = R.UNITS[type].cls === 'maquina' || type === 'galeon';
        snd(ball ? 'canon' : 'flecha');
        const a = this.add.image(from.x, from.y - 18, ball ? 'ball' : 'arrow').setDepth(9999);
        a.setRotation(Math.atan2(to.y - from.y, to.x - from.x));
        this.layer.add(a);
        await this.tween({ targets: a, x: to.x, y: to.y - 16, duration: 260, ease: 'Quad.easeIn' });
        a.destroy();
      } else {
        const bx = from.x, by = from.y;
        await this.tween({ targets: from, x: bx + (to.x - bx) * 0.45, y: by + (to.y - by) * 0.45, duration: 110, ease: 'Quad.easeIn' });
        this.tween({ targets: from, x: bx, y: by, duration: 160, ease: 'Quad.easeOut' });
      }
      if (!ranged) snd(type === 'dragon' ? 'fuego' : 'espada'); else snd('golpe');
      to.img.setTintFill(0xffffff);
      this.time.delayedCall(90, () => to.img.clearTint());
      this.knock(to, from);
      const t = this.add.text(to.x, to.y - 40, `-${dmg}`, { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '14px',
        color: '#ff5040', stroke: '#1a0a08', strokeThickness: 4 }).setResolution(6).setOrigin(0.5).setDepth(9999);
      this.layer.add(t);
      this.tween({ targets: t, y: t.y - 16, alpha: 0, delay: 350, duration: 500 }).then(() => t.destroy());
      await this.wait(260);
    }
    // Llamarada: bolas de fuego desde el dragón hasta la tropa, y sale el daño.
    async burn(from, to, dmg) {
      const n = 5, flames = [];
      for (let k = 0; k < n; k++) {
        const f = this.add.circle(from.x + 10, from.y - 24, 4 - k * 0.4, k % 2 ? 0xffd040 : 0xff6a20).setDepth(9999);
        this.layer.add(f); flames.push(f);
      }
      await Promise.all(flames.map((f, k) => this.tween({ targets: f, x: to.x + (k - 2) * 3, y: to.y - 14 + (k % 3) * 3, alpha: 0.4, delay: k * 30, duration: 240 })));
      flames.forEach(f => f.destroy());
      to.img.setTint(0xff8a40);
      this.time.delayedCall(220, () => to.img.clearTint());
      const t = this.add.text(to.x, to.y - 40, `-${dmg}🔥`, { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '13px',
        color: '#ffb040', stroke: '#1a0a08', strokeThickness: 4 }).setResolution(6).setOrigin(0.5).setDepth(9999);
      this.layer.add(t);
      this.tween({ targets: t, y: t.y - 16, alpha: 0, delay: 350, duration: 500 }).then(() => t.destroy());
      await this.wait(200);
    }
    // Salpicadura (cañón, galeón): golpe pequeño en los de al lado del objetivo.
    async splashHit(to, dmg) {
      to.img.setTint(0xffb060);
      this.time.delayedCall(220, () => to.img.clearTint());
      const t = this.add.text(to.x, to.y - 40, `-${dmg}💥`, { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '13px',
        color: '#ffd080', stroke: '#1a0a08', strokeThickness: 4 }).setResolution(6).setOrigin(0.5).setDepth(9999);
      this.layer.add(t);
      this.tween({ targets: t, y: t.y - 16, alpha: 0, delay: 350, duration: 500 }).then(() => t.destroy());
      await this.wait(200);
    }
    unitTypeOf(view) { for (const [id, v] of this.unitViews) if (v === view) { const u = R.unitById(state.game, id); return u && u.type; } return null; }
    tween(cfg) { return new Promise(res => this.tweens.add({ ...cfg, onComplete: () => res() })); }
    wait(ms) { return new Promise(res => this.time.delayedCall(ms, res)); }

    // --- Animaciones pequeñas -------------------------------------------------
    // Puntitos que salen hacia los lados y se apagan (polvo, humo, hojas, agua).
    puff(x, y, color, n, up) {
      if (!FX() || !this.layer) return;
      n = n || 6;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.random() * 0.6, d = 6 + Math.random() * 6;
        const p = this.add.image(x, y, 'px').setTint(color).setDepth(9990).setScale(1 + Math.random() * 0.8);
        this.layer.add(p);
        this.tweens.add({ targets: p, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.45 - (up === undefined ? 3 : up), alpha: 0, scale: 0.4,
          duration: 380 + Math.random() * 180, ease: 'Quad.easeOut', onComplete: () => p.destroy() });
      }
    }
    // Brillos que suben despacio (subir de nivel, curar, conquistar).
    sparkle(x, y, color, n) {
      if (!FX() || !this.layer) return;
      n = n || 8;
      for (let k = 0; k < n; k++) {
        const p = this.add.image(x + (Math.random() - 0.5) * 22, y - Math.random() * 10, 'px').setTint(k % 3 ? color : 0xffffff).setDepth(9991).setScale(1.5);
        this.layer.add(p);
        this.tweens.add({ targets: p, y: p.y - 18 - Math.random() * 10, alpha: 0, scale: 0.5, delay: k * 45,
          duration: 650 + Math.random() * 250, ease: 'Sine.easeOut', onComplete: () => p.destroy() });
      }
    }
    // Polvo al pisar una casilla (en el agua, salpicadura blanca).
    dust(col, row, p, n) {
      const t = M.tileAt(state.map, col, row);
      this.puff(p.x, p.y - 1, t && M.TERRAIN[t.terrain].water ? 0xe8f4ff : 0xc8b48a, n || 5, 2);
    }
    // Algo que se acaba de hacer da un botecito (cae desde un poco más arriba).
    pop(obj, dy) {
      if (!FX() || !obj) return;
      const y0 = obj.y;
      obj.y = y0 - (dy || 5);
      this.tweens.add({ targets: obj, y: y0, duration: 360, ease: 'Bounce.Out' });
    }
    // Algo que sale de la tierra (ciudad nueva, muralla).
    rise(obj) {
      if (!FX() || !obj) return;
      const y0 = obj.y;
      obj.y = y0 + 8; obj.setAlpha(0);
      this.tweens.add({ targets: obj, y: y0, alpha: 1, duration: 420, ease: 'Back.Out' });
    }
    fadeIn(obj, delay) {
      if (!FX() || this.replaying) return;
      obj.setAlpha(0);
      this.tweens.add({ targets: obj, alpha: 1, duration: 140, delay: delay || 0 });
    }
    // El que recibe el golpe se echa un poco hacia atrás.
    knock(to, from) {
      if (!FX() || !to.active) return;
      const x0 = to.x, dx = Math.sign(to.x - from.x) || 1;
      this.tweens.add({ targets: to, x: x0 + dx * 2, duration: 60, yoyo: true, ease: 'Quad.easeOut', onComplete: () => { if (to.active) to.x = x0; } });
    }
    // Morir: se apaga inclinándose un poco hacia atrás (un barco se hunde).
    dieFx(v, ship) {
      if (!FX()) return this.tween({ targets: v, alpha: 0, y: v.y + 6, duration: 380 });
      const dir = v.img.flipX ? 1 : -1;
      return this.tween({ targets: v, angle: (ship ? 8 : 20) * dir, y: v.y + (ship ? 10 : 6), alpha: 0, duration: 420, ease: 'Quad.easeIn' });
    }
    tileFx(t, color, n) { // polvo + botecito en una casilla (construir, camino...)
      if (!t || t.hidden) return;
      const i = state.map.tiles.indexOf(t), p = this.unitPos(t.col, t.row);
      if (i >= 0) this.pop(this.tileImgs[i], 4);
      this.puff(p.x, p.y - 4, color || 0xc8b48a, n || 7, 4);
    }
    cityFx(c, how) {
      if (!c || this.isHidden(c.col, c.row)) return;
      const img = this.cityImgs && this.cityImgs.get(c.id), p = this.unitPos(c.col, c.row);
      if (how === 'rise') { this.rise(img); this.puff(p.x, p.y - 4, 0xc8b48a, 9, 4); }
      else this.pop(img, 6);
      if (how === 'nivel') this.sparkle(p.x, p.y - 10, 0xffd84a, 12);
      if (how === 'conquista') this.sparkle(p.x, p.y - 10, hexColor(FACTION_COLORS[factionOf(c.owner)]), 12);
    }

    endTurn(sure) {
      if (this.busy || state.game.winner !== null || !this.myTurn()) return;
      if (!sure && !state.tutorial && localGet('pe.warnEnd', '1') === '1') {
        const w = this.leftovers();
        if (w) {
          snd('aviso');
          ui.overlay('¿Pasar el turno?', w.text + ' ¿Pasar igualmente?', 'Pasar turno', '#2f7a3a', () => this.endTurn(true), true, {
            cancel: 'Seguir jugando', onCancel: () => { if (w.unit) { this.panTo(w.unit.col, w.unit.row); this.selectUnit(w.unit); } },
            extra: 'Pasar y no volver a avisar', onExtra: () => { localSet('pe.warnEnd', '0'); this.endTurn(true); } });
          return;
        }
      }
      snd('toque');
      if (state.me === null) state.viewer = state.game.turn; // mientras juegan los bots, se ve lo que ve esta persona
      this.order({ a: 'end' });
      if (state.me !== null) { // online: se manda el turno y los demás lo verán
        this.selectUnit(null); this.drawUnits(); this.applyFog(); ui.onTurn();
        window.PEOnline.endTurn();
        return;
      }
      this.selectUnit(null);
      this.drawUnits(); // las tropas de un jugador eliminado desaparecen
      this.applyFog();
      saveGame();
      if (state.game.winner !== null) ui.showWinner();
      else if (isBot(state.game.turn)) this.runBots();
      else ui.showHandover(false);
    }

    // Lo que te queda por hacer antes de pasar turno (null si nada).
    leftovers() {
      const g = state.game, map = state.map, me = g.turn;
      const idle = g.units.filter(u => u.owner === me && !u.moved && !u.acted && !u.aboard && R.canDoSomething(g, map, u) && !this.isHidden(u.col, u.row));
      const recruit = g.cities.filter(c => c.owner === me && Object.keys(R.UNITS).some(t => !R.recruitProblem(g, map, c, t)));
      if (!idle.length && !recruit.length) return null;
      const bits = [];
      if (idle.length) bits.push(idle.length === 1 ? 'Te queda 1 tropa que aún puede hacer algo' : `Te quedan ${idle.length} tropas que aún pueden hacer algo`);
      if (recruit.length) bits.push(`${bits.length ? 'y tienes' : 'Tienes'} comida para reclutar en ${recruit.slice(0, 2).map(cityName).join(' y ')}${recruit.length > 2 ? ' y más' : ''}`);
      return { text: bits.join(' ') + '.', unit: idle[0] };
    }

    // --- Acciones de ciudad y de tropa (botones de abajo) -------------------
    doFound(u) {
      const problem = R.foundProblem(state.game, state.map, u);
      if (problem) { ui.say(`{aviso} ${problem}`); return; }
      const city = this.order({ a: 'found', u: u.id });
      if (!city) return;
      snd('fundar');
      this.drawUnits(); this.applyFog(); saveGame(); ui.refreshRes();
      this.cityFx(city, 'rise');
      this.showTile(M.tileAt(state.map, city.col, city.row));
    }
    // Golpear una muralla o torre enemiga.
    async doHit(u, s) {
      this.busy = true;
      this.clearHighlights(); this.selectTile(null);
      const ranged = R.UNITS[u.type].range > 1 && M.distance(u.col, u.row, s.col, s.row) > 1;
      const r = this.order({ a: 'golpe', u: u.id, col: s.col, row: s.row });
      if (!r) { this.busy = false; return; }
      const va = this.unitViews.get(u.id), to = this.unitPos(s.col, s.row);
      if (va) {
        va.img.setFlipX(to.x < va.x);
        snd(ranged ? (R.UNITS[u.type].cls === 'maquina' || u.type === 'galeon' ? 'canon' : 'flecha') : 'espada');
        if (ranged) {
          const a = this.add.image(va.x, va.y - 18, R.UNITS[u.type].cls === 'maquina' ? 'ball' : 'arrow').setDepth(9999);
          a.setRotation(Math.atan2(to.y - va.y, to.x - va.x)); this.layer.add(a);
          await this.tween({ targets: a, x: to.x, y: to.y - 16, duration: 260, ease: 'Quad.easeIn' });
          a.destroy();
        } else {
          const bx = va.x, by = va.y;
          await this.tween({ targets: va, x: bx + (to.x - bx) * 0.45, y: by + (to.y - by) * 0.45, duration: 110, ease: 'Quad.easeIn' });
          this.tween({ targets: va, x: bx, y: by, duration: 160, ease: 'Quad.easeOut' });
        }
      }
      snd('muro');
      const st = this.structImgs.get(R.key(s.col, s.row));
      if (FX() && st) { const x0 = st.x; this.tweens.add({ targets: st, x: x0 + 2, duration: 50, yoyo: true, repeat: 1, onComplete: () => { if (st.active) st.x = x0; } }); }
      this.puff(to.x, to.y - 10, 0x9a9aa6, 6, 5);
      const t = this.add.text(to.x, to.y - 40, `-${r.dealt}`, { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '14px',
        color: '#ff5040', stroke: '#1a0a08', strokeThickness: 4 }).setResolution(6).setOrigin(0.5).setDepth(9999);
      this.layer.add(t);
      this.tween({ targets: t, y: t.y - 16, alpha: 0, delay: 350, duration: 500 }).then(() => t.destroy());
      await this.wait(300);
      this.applyFog(); saveGame();
      this.busy = false;
      const what = r.kind === 'muralla' ? 'la muralla' : 'la torre';
      const canLeave = !this.replaying && R.reachable(state.game, state.map, u).size > 0;
      this.selectUnit(canLeave ? u : null);
    }
    // Derribar algo tuyo (con pregunta antes) y despedir tropas.
    askDemolish(t, d) {
      ui.overlay(`¿Derribar ${d.label.toLowerCase()}?`, `Cuesta ${R.ECON.demolishCost} de oro y no se devuelve nada.`, 'Sí, derribar', '#b0402f',
        () => this.doDemolish(t, d.what), true, { cancel: 'No' });
    }
    doDemolish(t, what) {
      if (!this.order({ a: 'derribar', col: t.col, row: t.row, what })) return;
      snd('muro');
      if (!t.hidden) { const p = this.unitPos(t.col, t.row); this.puff(p.x, p.y - 8, 0x9a9aa6, 10, 6); }
      this.applyFog(); saveGame(); ui.refreshRes();
      this.showTile(t);
    }
    askDismiss(u) {
      ui.overlay(`¿Despedir ${R.UNITS[u.type].label.toLowerCase()}?`, 'Desaparece del mapa y deja libre su plaza en la ciudad. No recibes nada a cambio.', 'Sí, despedir', '#b0402f',
        () => this.doDismiss(u), true, { cancel: 'No' });
    }
    doDismiss(u) {
      const name = unitName(u);
      if (R.isShip(u) && R.passengers(state.game, u).length) { ui.say('{aviso} Primero baja a tierra a las tropas que lleva.'); return; }
      const dv = this.unitViews.get(u.id), dp = dv && dv.visible ? { x: dv.x, y: dv.y } : null;
      if (!this.order({ a: 'despedir', u: u.id })) return;
      if (dp) this.puff(dp.x, dp.y - 10, 0xe9dab4, 8, 6);
      this.drawUnits(); this.applyFog(); saveGame();
      this.selectUnit(null);
    }
    doStruct(t, kind) {
      if (!this.order({ a: kind === 'muralla' ? 'muro' : 'torre', col: t.col, row: t.row })) return;
      snd('construir');
      this.applyFog(); saveGame(); ui.refreshRes();
      if (!t.hidden) { this.rise(this.structImgs.get(R.key(t.col, t.row))); const p = this.unitPos(t.col, t.row); this.puff(p.x, p.y - 4, 0xc8b48a, 8, 4); }
      this.showTile(t);
    }
    doRepair(t) {
      if (!this.order({ a: 'reparar', col: t.col, row: t.row })) return;
      snd('construir');
      this.applyFog(); saveGame(); ui.refreshRes();
      if (!t.hidden) { this.pop(this.structImgs.get(R.key(t.col, t.row)), 3); const p = this.unitPos(t.col, t.row); this.puff(p.x, p.y - 6, 0xc8b48a, 6, 4); }
      this.showTile(t);
    }
    doTrade(city, to, at) {
      if (!this.order({ a: 'cambiar', city: city.id, to })) return;
      snd('oro');
      saveGame(); ui.refreshRes();
      if (!this.isHidden(city.col, city.row)) { const p = this.unitPos(city.col, city.row); this.sparkle(p.x, p.y - 8, 0xffd84a, 7); }
      if (this.replaying) return;
      this.showTile(at || M.tileAt(state.map, city.col, city.row));
      const n = R.ECON.tradeRate;
    }
    doBuild(t, big) {
      const type = this.order(big ? { a: 'build', col: t.col, row: t.row, type: big } : { a: 'build', col: t.col, row: t.row });
      if (!type) return;
      snd('construir');
      this.applyFog(); saveGame(); ui.refreshRes();
      this.tileFx(t);
      this.showTile(t);
      const city = R.ownerOfTile(state.game, t.col, t.row), b = R.BUILDINGS[type];
      const can = !R.levelUpProblem(state.game, state.map, city);
    }
    doFell(t) {
      if (!this.order({ a: 'talar', col: t.col, row: t.row })) return;
      snd('construir');
      this.drawMap(); this.drawUnits(); this.applyFog(); saveGame(); ui.refreshRes();
      this.tileFx(t, 0x4e8a3a, 9); // hojas
      if (this.replaying) return;
      this.showTile(t);
    }
    doRoad(t) {
      if (!this.order({ a: 'road', col: t.col, row: t.row })) return;
      snd('construir');
      this.applyFog(); saveGame(); ui.refreshRes();
      this.tileFx(t, 0xc8b48a, 5);
      this.showTile(t);
      const n = R.connectedCities(state.game, state.map, state.game.turn).length;
    }
    doCity(city, what) {
      const g = state.game, map = state.map;
      const ok = this.order({ a: what, city: city.id });
      if (!ok) return;
      snd(what === 'nivel' ? 'nivel' : 'construir');
      this.applyFog(); saveGame(); ui.refreshRes();
      this.cityFx(city, what === 'nivel' ? 'nivel' : 'pop');
      this.showTile(M.tileAt(map, city.col, city.row));
    }
    // Barcos con varios muelles libres: primero se elige en cuál sale (tocándolo en el mapa).
    askDock(city, type) {
      const docks = R.freeDocks(state.game, state.map, city, type);
      if (docks.length < 2) return this.doRecruit(city, type);
      this.selectUnit(null); this.selectTile(null);
      this.clearHighlights();
      for (const d of docks) {
        const img = this.add.image(T.tileOrigin(d.col, d.row).x, this.tileY(d), 'hl_move').setOrigin(0, 0).setDepth(d.row + 0.5);
        this.layer.add(img); this.hlLayer.push(img);
      }
      this.layer.sort('depth');
      this.pickDock = { city, type, docks };
      ui.setActions([{ label: 'Cancelar', onClick: () => { this.pickDock = null; this.clearHighlights(); this.showTile(M.tileAt(state.map, city.col, city.row)); } }]);
      ui.say('{barco} ¿En qué muelle? {dedo}');
    }
    doRecruit(city, type, dock) {
      this.pickDock = null;
      const u = this.order(dock ? { a: 'recruit', city: city.id, type, col: dock.col, row: dock.row } : { a: 'recruit', city: city.id, type });
      if (!u) return;
      const legend = R.UNITS[type].skills.includes('legendaria');
      snd(legend ? 'legendaria' : 'reclutar');
      // (antes un "if" sin terminar dejaba sin dibujar la tropa nueva hasta el turno siguiente)
      this.drawUnits(); this.applyFog(); saveGame(); ui.refreshRes();
      this.selectUnit(null);
      // La tropa nueva aparece con un saltito, para que se note que ya está.
      const v = this.unitViews.get(u.id);
      if (v && !(this.replaying && this.isHidden(u.col, u.row))) {
        v.setScale(0.2);
        this.tweens.add({ targets: v, scale: 1, duration: legend ? 500 : 280, ease: 'Back.Out' });
        this.dust(u.col, u.row, v, legend ? 10 : 6);
        if (legend) this.sparkle(v.x, v.y - 14, 0xd86aff, 14);
      }
    }
    // Monje: cura a las tropas de al lado.
    async doBless(u) {
      const healed = this.order({ a: 'sanar', u: u.id });
      if (!healed) return;
      snd('curar');
      for (const h of healed) {
        const x = R.unitById(state.game, h.id), v = this.unitViews.get(h.id);
        if (!x || !v) continue;
        this.refreshUnit(x);
        if (v.visible) this.sparkle(v.x, v.y - 12, 0x7dff8a, 7);
        const t = this.add.text(v.x, v.y - 40, `+${h.n}`, { fontFamily: PXFONT, fontStyle: 'bold', fontSize: '14px',
          color: '#7dff8a', stroke: '#0a1a08', strokeThickness: 4 }).setResolution(6).setOrigin(0.5).setDepth(9999);
        this.layer.add(t);
        this.tween({ targets: t, y: t.y - 16, alpha: 0, delay: 350, duration: 500 }).then(() => t.destroy());
      }
      this.refreshUnit(u); saveGame();
      this.selectUnit(null);
      await this.wait(300);
    }
    doTech(id) {
      if (!this.order({ a: 'tech', id })) return false;
      snd('tecnologia');
      saveGame(); ui.refreshRes();
      return true;
    }
    doHeal(u) {
      const n = this.order({ a: 'heal', u: u.id });
      if (!n) return;
      snd('curar');
      this.refreshUnit(u); saveGame(); ui.refreshRes();
      const hv = this.unitViews.get(u.id);
      if (hv && hv.visible) this.sparkle(hv.x, hv.y - 12, 0x7dff8a, 8);
      this.selectUnit(null);
    }
    // Hace una orden (ver R.perform) y la apunta en las órdenes de este turno.
    order(o) {
      const r = R.perform(state.game, state.map, o);
      if (r && !this.replaying) { state.orders.push(o); if (window.PEOnline) window.PEOnline.onOrder(o); }
      if (r) this.news();
      if (r && state.tutorial && !this.replaying && window.PETutorial) window.PETutorial.event('order', o);
      return r;
    }
    // Sonido cuando cambia algo importante: una ciudad cambia de dueño o alguien queda eliminado.
    // quiet: solo apuntar cómo está todo (al cargar una partida).
    news(quiet) {
      const g = state.game, owners = {}, alive = g.players.map(p => p.alive);
      g.cities.forEach(c => { owners[c.id] = c.owner; });
      if (!quiet && this.replaying && this.skip) return; // se ha saltado: suena al final
      const before = this.seenOwners, aliveBefore = this.seenAlive;
      this.seenOwners = owners; this.seenAlive = alive;
      if (quiet || !before) return;
      const v = viewer();
      for (const c of g.cities) {
        const from = before[c.id];
        if (from === undefined || from === c.owner) continue;
        const mine = v !== null ? c.owner === v : !isBot(c.owner), lost = v !== null ? from === v : !isBot(from) && isBot(c.owner);
        if (!mine && !lost && this.isHidden(c.col, c.row)) continue;
        snd(lost ? 'perdida' : 'conquista');
        this.time.delayedCall(0, () => this.cityFx(c, 'conquista')); // cuando ya está dibujada con su nuevo dueño
      }
      alive.forEach((a, i) => {
        if (aliveBefore && aliveBefore[i] && !a) snd('perdida', 0.6);
      });
    }
    // ¿Puede tocar cosas el que tiene el móvil? (en online, solo en tu turno)
    myTurn() { return !this.replaying && !this.botsRunning && (state.me === null ? !isBot(state.game.turn) : state.game.turn === state.me); }
    // Repite lo que hizo otro jugador: desde la partida como estaba, con sus órdenes,
    // moviendo la cámara a cada cosa que pasa (si la ves; con niebla, lo oculto no se enseña).
    async replay(start, orders, speed) {
      this.replaying = true; this.busy = true; this.skip = false;
      let seen = 0; // cuántas cosas se han visto (las que pasan en la niebla no se enseñan)
      ui.setActions([]);
      state.game = JSON.parse(JSON.stringify(start));
      R.applyCleared(state.game, state.map);
      this.drawMap(); this.drawUnits(); this.applyFog();
      for (const o of orders) {
        if (this.skip) break;
        const g = state.game, u = o.u !== undefined ? R.unitById(g, o.u) : null, c = o.city !== undefined ? R.cityById(g, o.city) : null;
        const at = o.col !== undefined && o.a !== 'move' ? o : u || c;
        if (at && !this.isHidden(at.col, at.row)) { seen++; await this.panTo(at.col, at.row); await this.wait(250 / (speed || 1)); }
        this.busy = false;
        if (o.a === 'move' && u) await this.doMove(u, { col: o.col, row: o.row });
        else if (o.a === 'attack' && u) await this.doAttack(u, R.unitById(g, o.t));
        else if (o.a === 'found' && u) this.doFound(u);
        else if (o.a === 'build') this.doBuild(M.tileAt(state.map, o.col, o.row), o.type);
        else if (o.a === 'muro' || o.a === 'torre') this.doStruct(M.tileAt(state.map, o.col, o.row), o.a === 'muro' ? 'muralla' : 'torre');
        else if (o.a === 'reparar') this.doRepair(M.tileAt(state.map, o.col, o.row));
        else if (o.a === 'golpe' && u) { const s = R.structAt(g, o.col, o.row); if (s) await this.doHit(u, s); }
        else if (o.a === 'cambiar' && c) this.doTrade(c, o.to);
        else if (o.a === 'derribar') this.doDemolish(M.tileAt(state.map, o.col, o.row), o.what);
        else if (o.a === 'despedir' && u) this.doDismiss(u);
        else if (o.a === 'road') this.doRoad(M.tileAt(state.map, o.col, o.row));
        else if (o.a === 'talar') this.doFell(M.tileAt(state.map, o.col, o.row));
        else if (o.a === 'recruit' && c) this.doRecruit(c, o.type, o.col !== undefined ? o : null);
        else if (o.a === 'heal' && u) this.doHeal(u);
        else if (o.a === 'sanar' && u) await this.doBless(u);
        else if (o.a === 'tech') this.order(o); // las tecnologías de los demás no se ven
        else if (c) this.doCity(c, o.a);
        else if (o.a === 'alianza' || o.a === 'romper') this.order(o);
        else if (o.a === 'rendirse') { this.order(o); this.drawUnits(); }
        else if (o.a === 'end') this.order(o);
        this.busy = true;
        if (at && !this.isHidden(at.col, at.row)) await this.wait(550 / (speed || 1));
      }
      this.selectUnit(null); this.selectTile(null);
      this.replaying = false; this.busy = false;
      this.drawUnits(); this.applyFog();
      return seen;
    }
    panTo(col, row) {
      const p = this.unitPos(col, row), cam = this.cameras.main;
      const zoom = Phaser.Math.Clamp(Math.max(cam.zoom, 1.3 * DPR), this.minZoom, this.maxZoom);
      const shift = (ui.topHeight() - ui.bottomHeight()) * DPR / 2 / zoom;
      return this.tween({ targets: cam, zoom, scrollX: p.x - cam.width / 2, scrollY: p.y - 20 - shift - cam.height / 2,
        duration: 420, ease: 'Sine.easeInOut' });
    }
    showTile(t) {
      this.selectUnit(null);
      this.selected = { tile: t };
      this.selectTile(t);
      ui.onTile(t);
    }
    // Al empezar un turno, la cámara va hacia las tropas del jugador.
    focusPlayer() {
      const mine = state.game.units.filter(u => u.owner === state.game.turn)
        .concat(state.game.cities.filter(c => c.owner === state.game.turn));
      if (!mine.length) return;
      const ps = mine.map(u => this.unitPos(u.col, u.row));
      const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length - 20;
      const cam = this.cameras.main;
      const zoom = Phaser.Math.Clamp(Math.max(cam.zoom, 1.15 * DPR), this.minZoom, this.maxZoom);
      const shift = (ui.topHeight() - ui.bottomHeight()) * DPR / 2 / zoom;
      this.tweens.add({ targets: cam, zoom, scrollX: cx - cam.width / 2, scrollY: cy - shift - cam.height / 2,
        duration: 450, ease: 'Sine.easeInOut', onComplete: () => this.clampCamera() });
    }

    // --- Cámara: mover con un dedo, zoom con dos dedos o la rueda ---------
    fitCamera() {
      const cam = this.cameras.main;
      const top = ui.topHeight() * DPR, bottom = ui.bottomHeight() * DPR;
      const w = this.scale.width, h = this.scale.height - top - bottom;
      this.minZoom = Math.min(w / this.worldW, h / (this.worldH - T.TOP)) * 0.96;
      this.maxZoom = Math.max(3 * DPR, this.minZoom * 4);
      cam.setZoom(this.minZoom);
      cam.centerOn(this.worldW / 2, (this.worldH + T.TOP) / 2 + (top - bottom) / 2 / this.minZoom);
    }
    worldAt(sx, sy) {
      const cam = this.cameras.main;
      return { x: cam.scrollX + cam.width / 2 + (sx - cam.width / 2) / cam.zoom,
               y: cam.scrollY + cam.height / 2 + (sy - cam.height / 2) / cam.zoom };
    }
    zoomAround(sx, sy, newZoom) {
      const cam = this.cameras.main;
      newZoom = Phaser.Math.Clamp(newZoom, this.minZoom * 0.8, this.maxZoom);
      const before = this.worldAt(sx, sy);
      cam.zoom = newZoom;
      const after = this.worldAt(sx, sy);
      cam.scrollX += before.x - after.x;
      cam.scrollY += before.y - after.y;
      this.clampCamera();
    }
    clampCamera() {
      const cam = this.cameras.main;
      const vw = cam.width / cam.zoom, vh = cam.height / cam.zoom;
      const cx = cam.scrollX + cam.width / 2, cy = cam.scrollY + cam.height / 2; // centro visible
      const mx = Math.max(0, (vw - this.worldW) / 2) + vw * 0.3, my = Math.max(0, (vh - this.worldH) / 2) + vh * 0.3;
      const ncx = Phaser.Math.Clamp(cx, -mx + vw / 2, this.worldW + mx - vw / 2);
      const ncy = Phaser.Math.Clamp(cy, -my + vh / 2, this.worldH + my - vh / 2);
      cam.scrollX += ncx - cx; cam.scrollY += ncy - cy;
    }

    setupControls() {
      const pointers = new Map();
      let pinch = null, tapStart = null;
      const active = () => [...pointers.values()];

      this.input.on('pointerdown', (p) => {
        pointers.set(p.id, { x: p.x, y: p.y });
        if (pointers.size === 1) tapStart = { x: p.x, y: p.y, t: Date.now() };
        else { tapStart = null; pinch = null; }
      });
      this.input.on('pointermove', (p) => {
        const prev = pointers.get(p.id);
        if (!prev || !p.isDown) return;
        const cam = this.cameras.main;
        if (pointers.size === 1) {
          cam.scrollX -= (p.x - prev.x) / cam.zoom;
          cam.scrollY -= (p.y - prev.y) / cam.zoom;
          this.clampCamera();
          if (tapStart && Math.hypot(p.x - tapStart.x, p.y - tapStart.y) > 10 * DPR) tapStart = null;
        }
        prev.x = p.x; prev.y = p.y;
        if (pointers.size >= 2) {
          const [a, b] = active();
          const dist = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (pinch) {
            cam.scrollX -= (mid.x - pinch.mid.x) / cam.zoom;
            cam.scrollY -= (mid.y - pinch.mid.y) / cam.zoom;
            this.zoomAround(mid.x, mid.y, cam.zoom * dist / pinch.dist);
          }
          pinch = { dist: Math.max(dist, 1), mid };
        }
      });
      const up = (p) => {
        pointers.delete(p.id);
        if (pointers.size < 2) pinch = null;
        if (tapStart && pointers.size === 0 && Date.now() - tapStart.t < 500) this.tap(p.x, p.y);
        tapStart = null;
      };
      this.input.on('pointerup', up);
      this.input.on('pointerupoutside', up);
      this.input.on('wheel', (p, objs, dx, dy) => this.zoomAround(p.x, p.y, this.cameras.main.zoom * (dy > 0 ? 0.88 : 1.14)));
    }

    tileUnder(w) {
      const map = state.map;
      let hit = null;
      for (const t of map.tiles) {
        const o = T.tileOrigin(t.col, t.row);
        const lower = M.TERRAIN[t.terrain].water && RELIEF && !t.black ? T.WATER_DROP : 0;
        if (T.insideHex(Math.floor(w.x - o.x), Math.floor(w.y - o.y - T.TOP - lower))) hit = t;
      }
      return hit;
    }
    // Si se toca el cuerpo de una tropa (que sobresale hacia arriba), cuenta como su casilla.
    unitUnder(w) {
      let best = null;
      for (const u of state.game.units) {
        if (u.aboard || this.isHidden(u.col, u.row)) continue;
        const p = this.unitPos(u.col, u.row);
        if (Math.abs(w.x - p.x) <= 14 && w.y <= p.y + 2 && w.y >= p.y - 34 && (!best || u.row > best.row)) best = u;
      }
      return best;
    }

    tap(sx, sy) {
      if (this.busy || ui.overlayOpen()) return;
      const w = this.worldAt(sx, sy), game = state.game;
      const tile = this.tileUnder(w);
      if (this.pickDock) { // eligiendo muelle para un barco nuevo
        const pd = this.pickDock, d = tile && pd.docks.find(x => x.col === tile.col && x.row === tile.row);
        this.clearHighlights();
        if (d) return this.doRecruit(pd.city, pd.type, d);
        this.pickDock = null; ui.say('');
      }
      const touched = this.unitUnder(w) || (tile && R.unitAt(game, tile.col, tile.row));
      const sel = this.selected;
      if (sel && sel.owner === game.turn && this.myTurn()) {
        if (touched && this.targets.includes(touched)) return this.doAttack(sel, touched);
        const hit = !touched && tile && (this.structTargets || []).find(s => s.col === tile.col && s.row === tile.row);
        if (hit) return this.doHit(sel, hit);
        const dest = tile && this.moves.get(R.key(tile.col, tile.row));
        if (dest && !(touched && touched.owner !== game.turn)) return this.doMove(sel, dest);
      }
      if (touched && touched !== sel && !this.isHidden(touched.col, touched.row)) return this.selectUnit(touched);
      // Tocar otra vez la tropa elegida enseña su casilla (por ejemplo, la ciudad donde está).
      if (sel && touched === sel) return this.showTile(M.tileAt(state.map, sel.col, sel.row));
      this.selectUnit(null);
      if (!tile || (sel && sel.tile === tile)) return;
      this.showTile(tile);
    }
  }

  // --- Guardado en el propio móvil -----------------------------------------
  function saveGame() {
    if (state.me !== null || state.tutorial || (window.PEGame && window.PEGame.replaying)) return; // las online se guardan en el servidor; el tutorial no se guarda
    const m = state.map;
    localSet(SAVE_KEY, JSON.stringify({ seed: m.seed, size: state.size, type: state.type, abundance: state.abundance, gen: state.gen,
      armies: state.armies, fog: state.fog, players: state.game.players.map(p => p.faction), game: state.game }));
  }
  function loadGame() {
    try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.game && s.game.roads && s.seed ? s : null; } catch (e) { return null; }
  }

  // --- Botones y textos (HTML encima del mapa) ----------------------------
  const $ = (id) => document.getElementById(id);
  const ui = {
    topHeight() { return 0; }, // arriba solo está el botón del menú, encima del mapa
    bottomHeight() { return $('bottombar').offsetHeight; },
    overlayOpen() { return !$('ov-box').parentNode.hidden || !$('tech').hidden || !$('setup').hidden || !$('menu').hidden || !$('prefs').hidden; },
    onMap(map) {
      $('code').innerHTML = window.PEIcons.rich(`{mapa} ${map.seed}`);
      ui.onTurn();
      if (state.me === null) try { history.replaceState(null, '', `?mapa=${map.seed}`); } catch (e) { /* nada */ }
    },
    onTurn() {
      const g = state.game, f = factionOf(g.turn);
      const chip = $('turn');
      chip.innerHTML = window.PEIcons.rich(`{ronda}${g.round} ${FACTION_NAMES[f]}` + (isBot(g.turn) ? ' {maquina}' : '') + (state.names ? ` (${state.names[g.turn]})` : ''));
      chip.style.background = FACTION_COLORS[f];
      chip.style.color = f === 1 ? '#2b1d3a' : '#fff';
      ui.refreshRes();
      ui.setActions([]);
      if (state.me !== null && g.turn !== state.me && g.winner === null)
        ui.say(`{ronda} ${state.names[g.turn]}`);
      else ui.say('');
      $('end').disabled = (state.me !== null && g.turn !== state.me) || isBot(g.turn);
    },
    // Oro y comida del jugador que juega, y lo que cobra cada turno.
    refreshRes() {
      const g = state.game, who = state.me !== null ? state.me : isBot(g.turn) && state.viewer !== null && state.viewer !== undefined ? state.viewer : g.turn;
      const p = g.players[who], inc = R.playerIncome(g, state.map, who);
      $('gold').innerHTML = `${window.PEIcons.img('oro')} ${p.gold} <small>+${inc.oro}</small>`;
      $('food').innerHTML = `${window.PEIcons.img('comida')} ${p.food} <small>+${inc.comida}</small>`;
      // Si cambia, el número da un saltito y sale cuánto (verde si sube, rojo si baja).
      const prev = ui.lastRes;
      ui.lastRes = { g, who, gold: p.gold, food: p.food };
      if (!prev || prev.g !== g || prev.who !== who || !FX()) return;
      [['gold', p.gold - prev.gold], ['food', p.food - prev.food]].forEach(([id, d]) => {
        if (!d) return;
        const el = $(id);
        el.classList.remove('up', 'down'); void el.offsetWidth; el.classList.add(d > 0 ? 'up' : 'down');
        const s = document.createElement('span');
        s.className = 'delta ' + (d > 0 ? 'up' : 'down'); s.textContent = (d > 0 ? '+' : '') + d;
        el.appendChild(s);
      });
    },
    // Una línea corta (casi todo iconos). Lo largo queda detrás del botón ℹ️.
    say(text, more) {
      const el = $('info');
      el.innerHTML = window.PEIcons.rich(text);
      if (!more) return;
      const b = document.createElement('button');
      b.className = 'more'; b.innerHTML = window.PEIcons.img('info');
      b.onclick = () => ui.overlay('Detalles', more.replace(/ · /g, '\n'), 'Cerrar', '#8a6a3a', null, true);
      el.appendChild(b);
    },
    // Botones de acción: [{ label, onClick, disabled, main }]
    setActions(list) {
      const box = $('actions');
      if (!window.PEGame || !window.PEGame.myTurn()) list = []; // no es tu turno (o se está repitiendo el de otro)
      box.innerHTML = '';
      box.hidden = !list.length;
      for (const a of list) {
        const b = document.createElement('button');
        if (a.img) { const im = document.createElement('img'); im.src = a.img; im.alt = ''; im.className = 'unit'; b.appendChild(im); }
        const sp = document.createElement('span'); sp.innerHTML = window.PEIcons.rich(a.label); b.appendChild(sp);
        if (a.title) b.title = a.title;
        b.disabled = !!a.disabled;
        if (a.main) b.className = 'main';
        b.onclick = () => { if (!window.PEGame.busy) { snd('toque'); a.onClick(); } };
        box.appendChild(b);
      }
    },
    onUnit(u) {
      const map = state.map, g = state.game, s = R.UNITS[u.type];
      const db = R.defenseBonus(map, u, g);
      const t = M.tileAt(map, u.col, u.row);
      let txt = `${unitName(u)} · Vida ${u.hp}/${s.hp} · Ataque ${s.atk} · Defensa ${R.defenseOf(map, u, g)}`;
      const why = db.why === 'terreno' ? M.TERRAIN[t.terrain].label.toLowerCase() : db.why === 'muralla' ? 'la muralla' : 'la fortificación';
      const bits = [db.best > 0 ? `+${db.best} por ${why}` : '', db.bulwark ? `+${db.bulwark} por baluarte` : '', db.minus ? `${db.minus} por el río` : ''].filter(Boolean);
      if (bits.length) txt += ` (${bits.join(', ')})`;
      const home = u.home && R.cityById(g, u.home);
      txt += home ? ` · Es de ${cityName(home)}` : ' · No ocupa plaza en ninguna ciudad';
      txt += ` · Mueve ${s.move}` + (s.range > 1 ? ` · Alcance ${s.range}` : '');
      txt += ` · Ve a ${R.visionOf(map, u)}`;
      txt += ` · ${R.CLASSES[s.cls].label}` + s.skills.map(k => ` · ${R.SKILLS[k].label}: ${R.SKILLS[k].text}`).join('');
      if (R.weak(u)) txt += ' · Herido: pega y defiende menos';
      if (u.charmed) txt += ' · Encantada por una lamia: este turno no puede moverse';
      if (R.has(u, 'cuevas') && u.owner === g.turn && sc0().moves && [...sc0().moves.values()].some(m => m.cave)) txt += ' · Desde esta montaña puede saltar a las otras montañas de tu territorio';
      if (s.sea) txt += ` · Navega por ${s.sea.map(k => M.TERRAIN[k].label.toLowerCase()).join(' y ')}` + (s.carry ? ` · Lleva ${s.carry} tropa${s.carry > 1 ? 's' : ''}` : ' · No lleva tropas');
      const ship = R.shipOf(g, u), crew = R.isShip(u) ? R.passengers(g, u) : [];
      if (ship) txt = `A bordo de ${R.UNITS[ship.type].label.toLowerCase()}` + (u.owner === g.turn ? (u.moved ? ': podrá bajar a tierra en tu próximo turno' : ': toca una casilla azul de tierra para bajar') : '') + ` · ${txt}`;
      if (crew.length) txt += ` · A bordo: ${crew.map(x => R.UNITS[x.type].label).join(', ')}`;
      const actions = [], sc = window.PEGame;
      // Desde el barco se elige a la tropa de a bordo (para bajarla a tierra o curarla).
      if (u.owner === g.turn) crew.forEach(x => actions.push({ img: unitPic(x.type, x.owner), label: x.moved ? '' : ' {bajar}', title: R.UNITS[x.type].label, main: !x.moved, onClick: () => sc.selectUnit(x) }));
      if (ship && u.owner === g.turn) actions.push({ img: unitPic(ship.type, ship.owner), label: ' {volver}', title: 'Volver al barco', onClick: () => sc.selectUnit(ship) });
      if (u.owner === g.turn) {
        const canMove = sc.moves && sc.moves.size, canHit = sc.targets && sc.targets.length;
        if (canMove && canHit) txt += '. Azul: moverse. Rojo: atacar.';
        else if (canMove && !ship) txt += '. Toca una casilla azul para moverte.';
        else if (canHit || (sc.structTargets && sc.structTargets.length)) txt += '. Toca un enemigo en rojo para atacar.';
        else if (!R.canDoSomething(g, map, u)) txt += '. Ya ha hecho todo este turno.';
        if (u.type === 'colono') {
          const problem = R.foundProblem(g, map, u);
          actions.push({ label: problem ? '{bandera} {aviso}' : '{bandera} Fundar', main: !problem, onClick: () => sc.doFound(u) });
          const where = sc.foundSpots ? ' Las banderitas marcan dónde sí puedes fundar.'
            : sc.moves && sc.moves.size ? ' Aléjate más: hace falta una casilla sin dueño, con 2 casillas libres hasta tus otras ciudades.' : '';
          let head;
          if (!problem) head = 'Este colono puede fundar una ciudad aquí.';
          else if (u.acted) head = 'Este colono acaba de salir: podrá moverse y fundar en tu próximo turno.';
          else head = `Aquí no se puede fundar: ${problem}${where}`;
          txt = `${head} · ${txt}`;
        }
        actions.push({ label: '{despedir}', title: 'Despedir', onClick: () => sc.askDismiss(u) });
        if (R.has(u, 'sanador')) {
          const problem = R.blessProblem(g, map, u);
          actions.push({ label: '{sanar} {vida}', title: 'Curar a los de al lado', main: !problem, disabled: !!problem, onClick: () => sc.doBless(u) });
          if (problem && !u.acted) txt += ` · ${problem}`;
        }
        if (u.hp < s.hp) {
          const problem = R.healProblem(g, map, u);
          actions.push({ label: `{vida}+${R.healAmount(g, u)} {comida}${R.ECON.healCost}`, title: 'Curar', disabled: !!problem, onClick: () => sc.doHeal(u) });
          if (problem && !u.moved && !u.acted) txt += ` · ${problem}`;
        }
      }
      const c = R.cityAt(g, u.col, u.row);
      if (c) txt += ` · Está en ${cityName(c)}: toca otra vez para ver la ciudad.`;
      // Despedir va el último (es lo que menos se usa).
      const di = actions.findIndex(a => a.title === 'Despedir');
      if (di >= 0) actions.push(actions.splice(di, 1)[0]);
      ui.setActions(actions);
      let short = `${s.label} {vida}${u.hp}/${s.hp} {ataque}${s.atk} {defensa}${R.defenseOf(map, u, g)} {mueve}${s.move}` + (s.range > 1 ? ` {alcance}${s.range}` : '');
      if (u.charmed) short += ' {sanar}';
      if (ship) short = `{barco} ${short}`;
      if (crew.length) short += ` · {barco}${crew.length}`;
      if (u.owner === g.turn && !R.canDoSomething(g, map, u)) short += ' {hecho}';
      if (u.owner !== g.turn) short += ` · ${nameOf(u.owner)}`;
      ui.say(short, txt);
    },
    onTile(t) {
      ui.setActions([]);
      if (!t) { ui.say(''); return; }
      if (t.black) { ui.say('{niebla}'); return; }
      if (t.hidden) { ui.say(`{niebla} ${M.TERRAIN[t.terrain].label}`, 'Ya la descubriste, pero ahora no la ves: puede haber tropas o edificios que no sabes.'); return; }
      const gm = state.game, map = state.map, city = R.cityAt(gm, t.col, t.row);
      if (city) { ui.onCity(city); return; }
      const g = R.GROUND[t.terrain];
      let txt = M.TERRAIN[t.terrain].label;
      if (!g.walk) txt += t.terrain === 'mar' ? ' · Solo para carabelas y galeones' : ' · Solo para barcos (las tropas de tierra suben a uno tuyo)';
      else {
        if (g.stop) txt += ' · Al entrar se acaba el movimiento';
        if (t.terrain === 'montana') txt += ' · Desde aquí se ve a 2 casillas';
        if (t.terrain === 'rio') txt += ' · Las barcas también navegan por aquí';
        const parts = Object.values(R.CLASSES).map(c => { const b = c.terrain[t.terrain] || 0; return b ? `${c.label} ${b > 0 ? '+' : ''}${b}` : null; }).filter(Boolean);
        if (parts.length) txt += ` · Defensa: ${parts.join(', ')}`;
      }
      const b = gm.buildings[R.key(t.col, t.row)];
      if (gm.roads[R.key(t.col, t.row)]) txt += t.terrain === 'rio' ? ' · Puente' : ' · Camino';
      if (b && !Object.keys(R.BUILDINGS[b].gives).length && !R.BUILDINGS[b].big) txt += ` · ${R.BUILDINGS[b].label}: ${R.BUILDINGS[b].extra}`;
      else if (b) txt += ` · ${R.BUILDINGS[b].label}: ${R.givesText(R.buildingGives(gm, map, t))} por turno` + (R.BUILDINGS[b].dock ? ` (${R.BUILDINGS[b].extra})` : '');
      else if (t.resource) { const r = M.RESOURCE[t.resource]; txt += ` · ${r.label} (${r.kind})`; }
      if (b && R.BUILDINGS[b].big) txt += ` (${R.BUILDINGS[b].extra})`;
      const st = R.structAt(gm, t.col, t.row);
      if (st) txt += ` · ${st.kind === 'muralla' ? 'Muralla' : 'Torre'} de ${nameOf(st.owner)}, vida ${st.hp}/${st.max}`
        + (st.kind === 'muralla' ? ': el enemigo no puede pasar' : `: ve a ${R.ECON.towerVision} casillas`);
      const owner = R.ownerOfTile(gm, t.col, t.row);
      txt += owner ? ` · Territorio de ${cityName(owner)}` : ' · Sin dueño';
      const opt = R.buildOption(gm, map, t), actions = [], sc = window.PEGame;
      const bigs = R.bigOptions(gm, map, t);
      if (opt) {
        const bd = R.BUILDINGS[opt.type];
        const locked = bd.tech && !R.hasTech(gm, gm.turn, bd.tech);
        actions.push({ label: `${bd.label} {oro}${opt.cost}` + (locked ? ' {candado}' : ''), main: !opt.problem, disabled: !!opt.problem, onClick: () => sc.doBuild(t) });
        txt += Object.keys(bd.gives).length ? ` · ${bd.label}: ${R.givesText(bd.gives)} por turno` + (bd.extra ? ` (${bd.extra})` : '') : ` · ${bd.label}: ${bd.extra}`;
        if (opt.problem) txt += ` · ${opt.problem}`;
      } else if (bigs.length) {
        // Edificios grandes: solo se enseñan los que ya puedes investigar o tienes.
        const shown = bigs.filter(x => R.hasTech(gm, gm.turn, R.BUILDINGS[x.type].tech));
        for (const x of shown) {
          const bd = R.BUILDINGS[x.type];
          actions.push({ label: `${bd.label} {oro}${x.cost}`, main: !x.problem, disabled: !!x.problem, onClick: () => sc.doBuild(t, x.type) });
        }
        const first = shown.find(x => !x.problem) || shown[0];
        if (first) txt += ` · ${R.BUILDINGS[first.type].label}: ${R.BUILDINGS[first.type].extra}` + (first.problem ? ` · ${first.problem}` : '');
        // Y por qué no se pueden hacer los demás (así se sabe qué falta).
        for (const x of shown) if (x !== first && x.problem) txt += ` · ${R.BUILDINGS[x.type].label}: ${x.problem}`;
        else txt += ' · Aquí podrás hacer un molino, un mercado, un taller, un templo o el Santuario de las leyendas (con Molinos, Comercio, Forja, Monasterios o Mitos)';
      } else if (!b && !st && owner && owner.owner === gm.turn && !R.buildingFor(t) && t.terrain !== 'mar' && t.terrain !== 'costa') {
        txt += ' · Aquí se puede hacer un camino, una muralla o una torre';
      }
      // Mercado: los cambios se hacen tocándolo a él (Alex), no en la ciudad.
      if (b === 'mercado' && owner && owner.owner === gm.turn) {
        const E = R.ECON, n = E.tradeRate;
        for (const to of ['oro', 'comida'])
          actions.push({ label: to === 'oro' ? `{comida}${n} {flecha} {oro}1` : `{oro}${n} {flecha} {comida}1`, disabled: !!R.tradeProblem(gm, map, owner, to), onClick: () => sc.doTrade(owner, to, t) });
        txt += ` · Te quedan ${E.trades - (owner.trades || 0)} cambios este turno`;
      }
      if (st && st.owner === gm.turn && st.hp < st.max) {
        const problem = R.repairProblem(gm, map, t);
        actions.push({ label: `{construir} {oro}${R.ECON.repairCost}`, title: 'Reparar', main: !problem, disabled: !!problem, onClick: () => sc.doRepair(t) });
      }
      for (const d of R.demolishOptions(gm, map, t)) {
        const problem = R.demolishProblem(gm, map, t, d.what);
        actions.push({ label: `{derribar} ${d.label} {oro}${R.ECON.demolishCost}`, title: 'Derribar', disabled: !!problem, onClick: () => sc.askDemolish(t, d) });
      }
      if (R.canOfferStruct(gm, map, t)) {
        const lock = R.hasTech(gm, gm.turn, 'murallas') ? '' : ' {candado}';
        for (const kind of ['muralla', 'torre']) {
          const problem = R.structProblem(gm, map, t, kind);
          actions.push({ label: `${kind === 'muralla' ? '{muralla}' : '{torre}'} {oro}${R.structCost(gm, gm.turn, kind)}${lock}`, title: R.STRUCTS[kind].label, disabled: !!problem, onClick: () => sc.doStruct(t, kind) });
          if (problem && kind === 'torre' && /una torre/.test(problem)) txt += ` · ${problem}`;
        }
      }
      if (R.canOfferFell(gm, map, t) && R.hasTech(gm, gm.turn, 'tala')) {
        const problem = R.fellProblem(gm, map, t);
        actions.push({ label: `{talar} {oro}${R.ECON.fellCost}`, title: 'Talar bosque', disabled: !!problem, onClick: () => sc.doFell(t) });
        if (problem && !opt) txt += ` · Talar: ${problem}`;
      }
      if (R.canOfferRoad(gm, map, t)) {
        const problem = R.roadProblem(gm, map, t);
        actions.push({ label: `${t.terrain === 'rio' ? '{puente}' : '{camino}'} {oro}${R.roadCost(gm, gm.turn)}` + (R.hasTech(gm, gm.turn, 'caza') ? '' : ' {candado}'), title: t.terrain === 'rio' ? 'Puente' : 'Camino', disabled: !!problem, onClick: () => window.PEGame.doRoad(t) });
        if (problem && !opt) txt += ` · ${problem}`;
      }
      ui.setActions(actions);
      let short = M.TERRAIN[t.terrain].label;
      if (b) short += ` · ${R.BUILDINGS[b].label}` + (Object.keys(R.BUILDINGS[b].gives).length || R.BUILDINGS[b].big ? ` ${givesIcons(R.buildingGives(gm, map, t))}` : '');
      else if (t.resource) short += ` · ${RES_ICON[t.resource] || ''} ${M.RESOURCE[t.resource].label}`;
      if (gm.roads[R.key(t.col, t.row)]) short += t.terrain === 'rio' ? ' {puente}' : ' {camino}';
      if (st) short += ` · ${st.kind === 'muralla' ? '{muralla}' : '{torre}'} {vida}${st.hp}/${st.max}`;
      if (owner) short += ` · ${cityName(owner)}`;
      ui.say(short, txt);
    },
    // Ciudad: nivel, lo que produce y botones para reclutar.
    onCity(c) {
      const g = state.game, map = state.map, lvl = R.cityLevel(g, map, c), inc = R.cityIncome(g, map, c);
      const units = R.cityUnits(g, c).length, cap = R.cityCapacity(g, map, c);
      let txt = `${cityName(c)}${c.capital ? ' (capital)' : ''} de ${nameOf(c.owner)} · Nivel ${lvl}/${R.ECON.maxLevel}`;
      const extras = inc.camino ? `${inc.camino} por el camino a la capital` : '';
      txt += ` · Da ${inc.oro} oro` + (extras ? ` (${extras})` : '') + ` y ${inc.comida} comida por turno · Tropas ${units}/${cap}`;
      const bigHere = R.BIG.filter(k => R.cityHas(g, map, c, k)).map(k => R.BUILDINGS[k].label);
      if (bigHere.length) txt += ` · Con ${bigHere.join(', ').toLowerCase()}`;
      txt += ` · Edificios ${R.cityTiles(g, map, c).filter(t => g.buildings[R.key(t.col, t.row)]).length}`;
      if (c.fort) txt += ` · Fortificada (+${R.ECON.fortDefense} defensa)`;
      const occupier = R.unitAt(g, c.col, c.row);
      if (occupier && occupier.owner !== c.owner) txt += ` · ¡Ocupada por ${unitName(occupier)}! Si sigue aquí al empezar su turno, la conquista.`;
      if (c.owner === g.turn) {
        const sc = window.PEGame, E = R.ECON;
        const lvlProblem = R.levelUpProblem(g, map, c);
        if (lvlProblem && lvl < E.maxLevel) txt += ` · ${lvlProblem}`;
        const upgrades = [];
        if (lvl < E.maxLevel) upgrades.push({ label: `{subir}{nivel}${lvl + 1} {oro}${E.levelCost(lvl)}` + (R.levelFood(g, lvl) ? ` {comida}${R.levelFood(g, lvl)}` : ''), title: 'Subir de nivel', main: !lvlProblem, disabled: !!lvlProblem, onClick: () => sc.doCity(c, 'nivel') });
        if (!c.expanded) upgrades.push({ label: `{ampliar} {oro}${E.expandCost}` + (R.hasTech(g, c.owner, E.expandTech) ? '' : ' {candado}'), title: 'Ampliar territorio', disabled: !!R.expandProblem(g, map, c), onClick: () => sc.doCity(c, 'ampliar') });
        if (!c.fort) upgrades.push({ label: `{defensa} {oro}${R.fortCost(g, c.owner)}` + (R.hasTech(g, c.owner, 'fortificacion') ? '' : ' {candado}'), title: 'Fortificar', disabled: !!R.fortProblem(g, map, c), onClick: () => sc.doCity(c, 'fortificar') });
        // Solo se enseñan las tropas que ya tienes (las demás salen al investigar).
        const list = R.RECRUITABLE.filter(type => (!R.UNITS[type].tech || R.hasTech(g, c.owner, R.UNITS[type].tech)) && !R.factionUnit(g, c.owner, type)).map(type => {
          const problem = R.recruitProblem(g, map, c, type);
          return { img: unitPic(type, c.owner), label: ` {comida}${R.unitCost(g, c.owner, type)}`, title: R.UNITS[type].label, disabled: !!problem, onClick: () => (R.UNITS[type].sea ? sc.askDock(c, type) : sc.doRecruit(c, type)), problem };
        });
        const blocked = list.find(x => x.problem && !/comida|Solo se recluta|muelle/.test(x.problem)) || list.find(x => x.problem && /Solo se recluta/.test(x.problem));
        const dockless = list.find(x => x.problem && /muelle/.test(x.problem));
        if (dockless && !blocked) txt += ` · Barcos: ${dockless.problem}`;
        if (blocked) txt += ` · Reclutar: ${blocked.problem}`;
        ui.setActions(list.concat(upgrades)); // primero las tropas (lo que más se usa)
      }
      let short = `{ciudad} ${cityName(c)} {nivel}${lvl} {oro}+${inc.oro} {comida}+${inc.comida} {tropas}${units}/${cap}` + (c.fort ? ' {defensa}' : '');
      if (occupier && occupier.owner !== c.owner) short += ' {aviso}';
      if (c.owner !== g.turn) short += ` · ${nameOf(c.owner)}`;
      ui.say(short, txt);
    },
    // --- Árbol de tecnologías ---------------------------------------------
    // Ves solo las tuyas. En tu turno puedes investigar; si no, solo mirar.
    // El árbol de tecnologías dibujado como un circuito verde: un tronco abajo que se abre en ramas,
    // con cada tecnología en una punta (Alex, a partir de un dibujo de árbol-circuito).
    techTreeSvg(g, who, selected) {
      const esc = (x) => String(x).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
      // Estrecho para que quepa entero en el móvil: los nombres van en diagonal (revisión: antes se cortaban los lados).
      const COL = 34, ROW = 118, PAD = 22, TRUNK = 60, TOPPAD = 96; // alto: el móvil tiene sitio de sobra hacia arriba
      const pos = {};
      let leaf = 0;
      // Las hojas, en fila de izquierda a derecha; cada tecnología, encima del medio de las suyas.
      const place = (id) => {
        const kids = R.techChildren(id);
        if (!kids.length) pos[id] = { x: PAD + COL * leaf++ };
        else { kids.forEach(place); pos[id] = { x: (pos[kids[0]].x + pos[kids[kids.length - 1]].x) / 2 }; }
      };
      R.BRANCHES.forEach(b => place(b.id));
      const W = PAD * 2 + COL * (leaf - 1) + 60, H = TRUNK + ROW * 3 + TOPPAD;
      const yOf = (lvl) => H - TRUNK - (lvl - 1) * ROW;
      Object.keys(pos).forEach(id => { pos[id].y = yOf(R.TECHS[id].level); });
      const state = (id) => {
        const have = R.hasTech(g, who, id), problem = R.techProblem(g, who, id);
        const poorOnly = problem && /oro/.test(problem) && !/necesitas|antes/i.test(problem);
        return have ? 'have' : (!problem || poorOnly) ? 'can' : 'lock';
      };
      const COLOR = { have: '#1f8a3c', can: '#c98a12', lock: '#9fb59a' };
      // Una pista de circuito: sube, gira a 45 grados, sigue en horizontal y vuelve a subir.
      const trace = (x1, y1, x2, y2, rise) => {
        const dx = x2 - x1, sgn = Math.sign(dx), k = Math.min(Math.abs(dx) / 2, 12), ym = y1 - rise;
        if (!dx) return `M${x1} ${y1}V${y2}`;
        return `M${x1} ${y1}V${ym}L${x1 + sgn * k} ${ym - k}H${x2 - sgn * k}L${x2} ${ym - 2 * k}V${y2}`;
      };
      let lines = '', dots = '', labels = '';
      // El tronco: varias pistas juntas que suben y se abren hacia las 4 raíces.
      const roots = R.BRANCHES.map(b => b.id), mid = W / 2;
      roots.forEach((id, i) => {
        const x0 = mid + (i - (roots.length - 1) / 2) * 7;
        const st = state(id);
        lines += `<path d="${trace(x0, H, pos[id].x, pos[id].y + 7, 26 + i * 4)}" class="tl ${st}"/>`;
      });
      for (const id of Object.keys(R.TECHS)) {
        const t = R.TECHS[id], p = pos[id], st = state(id);
        for (const k of R.techChildren(id)) lines += `<path d="${trace(p.x, p.y - 7, pos[k].x, pos[k].y + 7, 16)}" class="tl ${state(k)}"/>`;
        dots += `<g class="tc ${st}${id === selected ? ' sel' : ''}" data-id="${id}" data-x="${p.x}">`
          + `<g transform="rotate(-50 ${p.x} ${p.y})"><rect x="${p.x - 12}" y="${p.y - 13}" width="${Math.max(80, t.label.length * 9) + 22}" height="26" rx="6" class="hit"/>`
          + `<text x="${p.x + 12}" y="${p.y + 6}" class="tn">${esc(t.label)}</text></g>`
          + (id === selected ? `<circle cx="${p.x}" cy="${p.y}" r="12" class="ring"/>` : '')
          + `<circle cx="${p.x}" cy="${p.y}" r="7" fill="${st === 'lock' ? '#fbf3dc' : COLOR[st]}" stroke="${COLOR[st]}" stroke-width="3"/></g>`;
      }
      return `<div class="tree-wrap"><svg class="ttree" style="width:100%;max-width:${W}px;height:auto" viewBox="0 0 ${W} ${H}">${lines}${dots}${labels}</svg></div>`;
    },
    // Pantalla del árbol: arriba el título y tu oro; tocar una tecnología abre su ficha encima del árbol.
    // La ficha es corta (dibujos y cifras) y al cerrarla se vuelve al árbol (Alex).
    showTechs(selected) {
      const g = state.game, who = state.me === null ? g.turn : state.me, p = g.players[who];
      const rich = (t) => window.PEIcons.rich(t);
      const box = $('tech-box');
      let html = `<div class="th"><h2>{tecnologia}</h2><span class="res">${rich(`{oro} ${p.gold}`)}</span>`
        + `<span class="tcount">${p.techs.length}/${Object.keys(R.TECHS).length}</span><button id="tech-x" aria-label="Cerrar">${rich('{cerrar}')}</button></div>`;
      html = html.replace('<h2>{tecnologia}</h2>', `<h2>${rich('{tecnologia}')} Tecnologías</h2>`);
      html += ui.techTreeSvg(g, who, selected);
      html += '<div class="tlegend"><span><i class="have"></i>Tuya</span><span><i class="can"></i>Puedes</span><span><i class="lock"></i>Bloqueada</span></div>';
      box.innerHTML = html;
      $('tech-x').onclick = () => { $('tech').hidden = true; };
      box.querySelectorAll('.tc').forEach(el => { el.onclick = () => ui.techCard(el.getAttribute('data-id')); });
      $('tech').hidden = false;
      $('tech-card').hidden = true;
      const wrap = box.querySelector('.tree-wrap'), sel = selected && box.querySelector(`.tc[data-id="${selected}"]`);
      if (wrap) wrap.scrollLeft = sel ? Number(sel.getAttribute('data-x')) - wrap.clientWidth / 2 : 0;
    },
    // Ficha corta de una tecnología, encima del árbol.
    techCard(id) {
      const g = state.game, who = state.me === null ? g.turn : state.me;
      const canAct = window.PEGame.myTurn() && g.turn === who && g.winner === null;
      const rich = (t) => window.PEIcons.rich(t);
      const t = R.TECHS[id], have = R.hasTech(g, who, id), problem = R.techProblem(g, who, id), f = factionOf(who), cost = R.techCost(g, who, id);
      let d = `<div class="tch"><b>${rich(t.label)}</b><span class="lv">${rich(`{nivel}${t.level}`)}</span></div>`;
      // Lo que pide (solo si aún no la tienes).
      if (!have) {
        const needs = [];
        if (t.parent) needs.push(`${R.hasTech(g, who, t.parent) ? '{hecho}' : '{candado}'} ${R.TECHS[t.parent].label}`);
        if (t.level > 1) needs.push(`{ciudad} nivel ${t.level}`);
        if (needs.length) d += `<div class="tneeds">${rich(needs.join('   '))}</div>`;
      }
      // Tropas: dibujo y cifras.
      for (const k of Object.keys(R.UNITS)) {
        const u = R.UNITS[k];
        if (u.tech !== id || (u.faction !== undefined && g.factions && u.faction !== f) || (u.faction !== undefined && !g.factions)) continue;
        const pic = unitPic(k, who);
        const skills = u.skills.filter(x => !['barco', 'distancia', 'civil'].includes(x)).map(x => R.SKILLS[x].label);
        if (u.needs) skills.push(`en ${R.BUILDINGS[u.needs].label.toLowerCase()}`);
        if (u.carry) skills.push(`lleva ${u.carry}`);
        d += `<div class="trow">${pic ? `<img class="unit" src="${pic}" alt="">` : ''}<div><b>${rich(u.label)}</b> <span class="cost">${rich(`{comida}${R.unitCost(g, who, k)}`)}</span>`
          + `<div class="stats">${rich(`{vida}${u.hp} {ataque}${u.atk} {defensa}${u.def} {mueve}${u.move}` + (u.range > 1 ? ` {alcance}${u.range}` : ''))}</div>`
          + (skills.length ? `<div class="tags">${skills.map(s => `<span>${rich(s)}</span>`).join('')}</div>` : '') + '</div></div>';
      }
      // Edificios: nombre, precio, dónde y lo que da.
      for (const k of Object.keys(R.BUILDINGS)) {
        const b = R.BUILDINGS[k];
        if (b.tech !== id) continue;
        d += `<div class="trow"><span class="bic">${rich(BUILD_ICON[k] || '{construir}')}</span><div><b>${rich(b.label)}</b> <span class="cost">${rich(`{oro}${b.cost}`)}</span>`
          + `<div class="stats">${rich(BUILD_TIP[k] || givesIcons(b.gives))}</div></div></div>`;
      }
      for (const line of techTips(g, who, id)) d += `<div class="trow"><div class="stats">${rich(line)}</div></div>`;
      const opens = R.techChildren(id).map(k => R.TECHS[k].label);
      if (opens.length) d += `<div class="topens">${rich(`{subir} ${opens.join(', ')}`)}</div>`;
      d += '<div class="row">';
      if (have) d += `<span class="ok">${rich('{hecho} Ya la tienes')}</span>`;
      else if (canAct && !problem) d += `<button class="main" id="tech-go">${rich(`Investigar {oro}${cost}`)}</button>`;
      else d += `<span class="no">${rich(`{candado} ${problem && /necesitas|antes/i.test(problem) ? 'Bloqueada' : problem && (canAct || !/turno/.test(problem)) ? problem : 'En tu turno'}`)}</span>`;
      d += `<button id="tech-back">${rich('{volver} Volver')}</button></div>`;
      const card = $('tech-card');
      card.innerHTML = `<div id="tech-detail">${d}</div>`;
      card.hidden = false;
      card.onclick = (e) => { if (e.target === card) card.hidden = true; }; // tocar fuera de la ficha: volver al árbol
      $('tech-back').onclick = () => { card.hidden = true; };
      if ($('tech-go')) $('tech-go').onclick = () => {
        if (window.PEGame.busy || !window.PEGame.doTech(id)) return;
        ui.showTechs(id);
        ui.techCard(id);
      };
    },
    // Pantalla que tapa el mapa para pasar el móvil al otro jugador.
    showHandover(first) {
      const g = state.game, f = factionOf(g.turn);
      ui.onTurn();
      snd('turno');
      const alone = humans().length === 1; // una sola persona contra la máquina: no hay que pasar el móvil
      const items = first ? [] : ui.turnNews(g, g.turn);
      // Poco texto (Alex): la ventaja de la facción ya no sale aquí; está en Jugadores.
      const text = first ? `{ronda} Ronda 1 · {ciudad} ¡Conquista todas las ciudades!` : `{ronda} Ronda ${g.round}` + (alone ? '' : ` · Pasa el móvil a ${FACTION_NAMES[f]}`);
      ui.overlay(alone ? `Tu turno` : `Turno de ${FACTION_NAMES[f]}`, '', 'Empezar mi turno', FACTION_COLORS[f], () => window.PEGame.focusPlayer(), alone,
        { list: items, rich: text, flag: f }); // solo, no hace falta tapar el mapa
    },
    // Poco texto al empezar el turno: lo que cobras y si hay enemigos dentro de tus ciudades. [[icono, texto], ...]
    turnNews(g, who) {
      const out = [];
      for (const e of g.events || []) {
        if (e.kind === 'conquista' && e.to === who) out.push(['{ciudad}', cityName(R.cityById(g, e.city))]);
        if (e.kind === 'cobro') out.push(['{oro}', `+${e.oro}   {comida} +${e.comida}`]);
      }
      for (const e of g.events || []) if (e.kind === 'sinAlianzas') out.push(['{aviso}', 'Solo quedáis aliados: se acaban las alianzas y tenéis que pelear.']);
      for (const k of Object.keys(g.offers || {})) { const [a, b] = k.split('>').map(Number); if (b === who) out.push(['{bandera}', `${label(a)} te ofrece una alianza (toca Jugadores).`]); }
      const inside = g.cities.filter(c => { const u = c.owner === who && R.unitAt(g, c.col, c.row); return u && u.owner !== who; }).map(cityName);
      if (inside.length) out.push(['{aviso}', `¡Enemigos en ${inside.join(', ')}!`]);
      return out;
    },
    // Partida nueva que empieza un bot: se avisa antes de que juegue.
    showStart(onClose) {
      const g = state.game, f = factionOf(g.turn);
      ui.overlay('Nueva partida', `Empieza ${label(g.turn)}.`, 'Ver su turno', FACTION_COLORS[f], onClose, false, { flag: f });
    },
    // Las personas ya no tienen ciudades, pero quedan varios bots.
    showLost() {
      snd('derrota');
      ui.overlay('Has perdido', 'La máquina ha conquistado todas tus ciudades. ¡Otra vez será!', 'Nueva partida', '#8a7a6a', () => newGame());
    },
    showWinner() {
      const g = state.game;
      const online = state.me !== null, again = online ? () => window.PEOnline.showList() : () => newGame();
      const label = online ? 'Volver a mis partidas' : 'Nueva partida';
      if (state.tutorial) { window.PETutorial.event('win'); return; }
      const v = viewer();
      snd(g.winner >= 0 && (v === null ? !isBot(g.winner) : g.winner === v) ? 'victoria' : 'derrota');
      if (g.winner < 0) { ui.overlay('Empate', 'No queda ninguna ciudad en pie.', label, '#8a7a6a', again); return; }
      const f = factionOf(g.winner);
      ui.overlay(`¡Gana ${online ? FACTION_NAMES[f] : label(g.winner)}${online ? ` (${state.names[g.winner]})` : ''}!`, `Ha conquistado todas las ciudades enemigas en ${g.round} rondas.`,
        label, FACTION_COLORS[f], again, true);
    },
    // Ventana encima del mapa. opts: { cancel: 'texto', onCancel, input: 'valor inicial', keepMap }
    overlay(title, text, button, color, onClose, keepMap, opts = {}) {
      const o = $('ov-box').parentNode, input = $('ov-input'), cancel = $('ov-cancel');
      $('ov-title').textContent = title;
      $('ov-title').style.color = color;
      $('ov-text').textContent = text;
      if (opts.rich) $('ov-text').innerHTML = window.PEIcons.rich(opts.rich);
      $('ov-text').hidden = !text && !opts.rich;
      const fl = $('ov-flag'), flagUrl = opts.flag !== undefined ? flagPic(opts.flag) : '';
      fl.hidden = !flagUrl; if (flagUrl) fl.src = flagUrl;
      const list = $('ov-list');
      list.innerHTML = '';
      list.hidden = !(opts.list && opts.list.length);
      for (const [icon, t] of opts.list || []) {
        const li = document.createElement('li');
        li.innerHTML = window.PEIcons.rich(`${icon} ${t}`); list.appendChild(li);
      }
      const extra = $('ov-extra');
      extra.hidden = !opts.extra;
      extra.textContent = opts.extra || '';
      extra.onclick = () => { o.hidden = true; if (opts.onExtra) opts.onExtra(); };
      $('ov-btn').textContent = button;
      $('ov-btn').style.background = color;
      input.hidden = opts.input === undefined;
      input.value = opts.input || '';
      cancel.hidden = !opts.cancel;
      cancel.textContent = opts.cancel || '';
      o.classList.toggle('see-through', !!keepMap);
      o.hidden = false;
      $('ov-btn').onclick = () => { o.hidden = true; if (onClose) onClose(input.value); };
      cancel.onclick = () => { o.hidden = true; if (opts.onCancel) opts.onCancel(); };
      if (!input.hidden) input.focus();
    },
    // Menú de inicio: sale al abrir el juego y con el botón ☰.
    showMenu() {
      ui.menuArt();
      const c = $('menu-continue').querySelector('span') || $('menu-continue');
      c.textContent = state.me !== null || inProgress() ? 'Continuar' : 'Jugar';
      $('code').innerHTML = window.PEIcons.rich(`{mapa} ${state.map ? state.map.seed : ''}`);
      $('menu').hidden = false;
    },
    // Portada: un trozo de mapa con dos ejércitos frente a frente y un dragón en el cielo.
    menuArt() {
      const cv = $('menu-art');
      if (!cv || cv.dataset.done) return;
      cv.dataset.done = '1';
      const W = 300, H = 150, x = cv.getContext('2d');
      cv.width = W; cv.height = H;
      x.imageSmoothingEnabled = false;
      // Cielo de atardecer, sol y montañas lejanas.
      const sky = x.createLinearGradient(0, 0, 0, 90);
      sky.addColorStop(0, '#f2a65a'); sky.addColorStop(1, '#f8e3b0');
      x.fillStyle = sky; x.fillRect(0, 0, W, H);
      x.fillStyle = '#fff1c2'; x.beginPath(); x.arc(232, 34, 14, 0, 7); x.fill();
      const ridge = (base, amp, step, color, seed) => {
        x.fillStyle = color; x.beginPath(); x.moveTo(0, H);
        for (let i = 0; i <= W; i += step) x.lineTo(i, base - Math.abs(Math.sin(i * 0.05 + seed) * amp) - (i * 7 % 11));
        x.lineTo(W, H); x.fill();
      };
      ridge(58, 22, 6, '#d9a98a', 1); ridge(66, 14, 5, '#b98a72', 3);
      // Dos filas de casillas del juego.
      const tile = (terrain, res, v, px, py) => x.drawImage(T.makeTerrainCanvas(terrain, res, v), px, py);
      const back = ['montana', 'bosque', 'llanura', 'bosque', 'llanura', 'montana'], front = ['llanura', 'llanura', 'bosque', 'llanura', 'llanura', 'costa'];
      const by = 18, fy = by + T.ROW_STEP;
      back.forEach((t, i) => tile(t, null, i % 3, i * T.W - 20, by));
      front.forEach((t, i) => tile(t, i === 2 ? 'caza' : i === 5 ? 'pesca' : null, (i + 1) % 3, i * T.W + T.W / 2 - 20, fy));
      x.drawImage(T.makeCityCanvas(FACTION_COLORS[0], 2, true, false, R.FACTIONS[0].emblem), 2 * T.W - 20, by);
      x.drawImage(T.makeCityCanvas(FACTION_COLORS[1], 2, true, false, R.FACTIONS[1].emblem), 4 * T.W - 20, by);
      // Tropas: los de un color miran a la derecha, los otros a la izquierda.
      const unit = (type, f, cx, footY, flip, scale = 1) => {
        const c = U.makeUnitCanvas(type, FACTION_COLORS[f], f), w = c.width * scale, h = c.height * scale;
        x.save(); x.translate(cx, footY); if (flip) x.scale(-1, 1);
        x.drawImage(c, -w / 2, -h, w, h); x.restore();
      };
      const mid = (row, i) => ({ x: i * T.W + (row ? T.W / 2 : 0) - 20 + T.W / 2, y: (row ? fy : by) + T.TOP + T.H / 2 + 6 });
      [['caballero', 0, 0], ['espadachin', 1, 0], ['arquero', 0, 1]].forEach(([type, i, row]) => { const p = mid(row ? 0 : 1, i); unit(type, 0, p.x, p.y, false); });
      [['lancero', 3, 0], ['jinete', 4, 0], ['canon', 5, 1]].forEach(([type, i, row]) => { const p = mid(row ? 0 : 1, i); unit(type, 1, p.x, p.y, true); });
      unit('gigante', 2, mid(1, 2).x + 4, mid(1, 2).y, true);
      unit('dragon', 0, 70, 52, false, 0.8);
    },
    // Fondo del menú (Alex: que no sea de un solo color): un mundo de casillas del juego que pasa despacio,
    // con ciudades, tropas y nubes. Se dibuja a la mitad de resolución para que se vean los píxeles.
    menuBg() {
      const cv = $('menu-bg'), bg = ui._bg || (ui._bg = {});
      const anyOpen = !$('menu').hidden || !$('setup').hidden || !$('net').hidden;
      cv.hidden = !anyOpen;
      if (!anyOpen) { if (bg.raf) cancelAnimationFrame(bg.raf); bg.raf = 0; return; }
      if (!bg.world) {
        const COLS = 16, ROWS = 22, W = T.COL_STEP, rnd = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
        const world = document.createElement('canvas');
        world.width = COLS * W; world.height = ROWS * T.ROW_STEP + T.TH;
        const x = world.getContext('2d');
        x.imageSmoothingEnabled = false;
        x.fillStyle = '#2a5a8a'; x.fillRect(0, 0, world.width, world.height);
        const TAU = Math.PI * 2;
        // Relieve que se repite a lo ancho (para que el mundo pase sin cortes).
        const height = (c, r) => Math.sin(TAU * c / COLS + 0.7) * 0.6 + Math.sin(TAU * 2 * c / COLS + r * 0.45) * 0.45 + Math.sin(r * 0.38 + 1.3) * 0.5 + Math.cos(TAU * 3 * c / COLS - r * 0.3) * 0.25;
        const cells = [];
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          const h = height(c, r);
          const terrain = h < -0.55 ? 'mar' : h < -0.3 ? 'costa' : h < 0.45 ? 'llanura' : h < 0.95 ? 'bosque' : 'montana';
          const q = rnd();
          const res = terrain === 'llanura' && q < 0.12 ? 'trigo' : terrain === 'bosque' && q < 0.2 ? 'caza' : terrain === 'costa' && q < 0.2 ? 'pesca' : terrain === 'montana' && q < 0.2 ? 'mineral' : null;
          cells.push({ c, r, terrain, res, v: Math.floor(rnd() * 3) });
        }
        const cityAt = {}, unitAt = {};
        // Unas pocas ciudades de varias facciones y tropas por los campos.
        const plains = cells.filter(t => t.terrain === 'llanura' && !t.res);
        let f = 0;
        for (const t of plains) if (rnd() < 0.09 && !Object.keys(cityAt).some(k => { const [c, r] = k.split(',').map(Number); return Math.abs(r - t.r) < 3 && Math.min(Math.abs(c - t.c), COLS - Math.abs(c - t.c)) < 3; })) cityAt[t.c + ',' + t.r] = (f++) % 6;
        const TYPES = ['miliciano', 'arquero', 'jinete', 'espadachin', 'lancero', 'caballero', 'colono', 'canon'];
        for (const t of cells) if (t.terrain !== 'mar' && t.terrain !== 'costa' && !cityAt[t.c + ',' + t.r] && rnd() < 0.07) unitAt[t.c + ',' + t.r] = [TYPES[Math.floor(rnd() * TYPES.length)], Math.floor(rnd() * 6)];
        const pics = {};
        const pic = (k, make) => pics[k] || (pics[k] = make());
        for (let r = 0; r < ROWS; r++) for (let c = -1; c <= COLS; c++) {
          const t = cells[r * COLS + ((c + COLS) % COLS)], o = T.tileOrigin(c, r), key = t.c + ',' + t.r;
          const ty = o.y - T.TOP + 20;
          x.drawImage(pic(`t${t.terrain}${t.res}${t.v}`, () => T.makeTerrainCanvas(t.terrain, t.res, t.v)), o.x, ty);
          if (cityAt[key] !== undefined) { const k = cityAt[key]; x.drawImage(pic(`c${k}`, () => T.makeCityCanvas(FACTION_COLORS[k], 1 + (k % 3), k < 2, false, R.FACTIONS[k].emblem)), o.x, ty); }
          if (unitAt[key]) {
            const [type, k] = unitAt[key], u = pic(`u${type}${k}`, () => U.makeUnitCanvas(type, FACTION_COLORS[k], k));
            x.save(); x.translate(o.x + W / 2, ty + T.TOP + T.H / 2 + 8); if ((t.c + t.r) % 2) x.scale(-1, 1);
            x.drawImage(u, -u.width / 2, -u.height); x.restore();
          }
        }
        bg.world = world;
        bg.clouds = Array.from({ length: 7 }, (_, i) => ({ x: rnd() * world.width, y: 20 + rnd() * 600, s: 1.2 + rnd() * 1.0, v: 4 + rnd() * 5 }));
        bg.t0 = performance.now();
      }
      const draw = (now) => {
        const S = 2, cw = Math.ceil(window.innerWidth / S), ch = Math.ceil(window.innerHeight / S);
        if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
        const x = cv.getContext('2d'), w = bg.world, secs = FX() ? (now - bg.t0) / 1000 : 0;
        x.imageSmoothingEnabled = false;
        const off = Math.floor(secs * 5) % w.width, top = Math.max(0, Math.floor((w.height - ch) / 2));
        for (let px = -off; px < cw; px += w.width) x.drawImage(w, 0, top, w.width, ch, px, 0, w.width, ch);
        // Luz de atardecer arriba y bordes más oscuros para que se lean los botones.
        const sky = x.createLinearGradient(0, 0, 0, ch);
        sky.addColorStop(0, 'rgba(255,150,70,.35)'); sky.addColorStop(0.45, 'rgba(255,200,120,0)'); sky.addColorStop(1, 'rgba(20,10,30,.45)');
        x.fillStyle = sky; x.fillRect(0, 0, cw, ch);
        x.fillStyle = 'rgba(30,18,8,.15)'; x.fillRect(0, 0, cw, ch);
        // Nubes: una mancha blanca de píxeles y su sombra en el suelo, que van algo más deprisa que el mundo.
        for (const c of bg.clouds) {
          const cx = Math.floor(((c.x + secs * c.v) % (cw + 120)) - 60), cy = Math.floor(c.y % (ch + 40)) - 20;
          const CLOUD = [[8, 0, 12, 2], [5, 2, 20, 2], [2, 4, 30, 4], [0, 8, 38, 4], [3, 12, 32, 2]];
          const blob = (dx, dy, color, rows) => { x.fillStyle = color; rows.forEach(([a, b, ww, hh]) => x.fillRect(Math.floor(cx + (a + dx) * c.s), Math.floor(cy + (b + dy) * c.s), Math.ceil(ww * c.s), Math.ceil(hh * c.s))); };
          blob(8, 30, 'rgba(20,30,50,.16)', CLOUD); // sombra en el suelo
          blob(0, 0, '#ffffff', CLOUD);
          blob(0, 0, '#d6e0ee', [[0, 10, 38, 2], [3, 12, 32, 2]]); // panza un poco gris
        }
        const vig = x.createRadialGradient(cw / 2, ch * 0.45, Math.min(cw, ch) * 0.3, cw / 2, ch * 0.45, Math.max(cw, ch) * 0.75);
        vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(20,12,6,.55)');
        x.fillStyle = vig; x.fillRect(0, 0, cw, ch);
      };
      bg.last = 0;
      const loop = (n) => {
        if (cv.hidden) { bg.raf = 0; return; }
        bg.raf = requestAnimationFrame(loop);
        if (n - bg.last >= 45) { bg.last = n; draw(n); } // unas 20 veces por segundo basta
      };
      draw(performance.now());
      if (FX() && !bg.raf) bg.raf = requestAnimationFrame(loop);
    },
    hideMenu() { $('menu').hidden = true; },
    // Ajustes: sonido, música, vibración y avisos.
    // Jugadores: quién es quién, alianzas (ofrecer, aceptar, romper) y rendirse.
    showPlayers() {
      const g = state.game, box = $('prefs'), sc = window.PEGame, online = state.me !== null;
      const esc = (x) => String(x).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
      const me = g.turn, canAct = sc.myTurn() && g.winner === null && !state.tutorial;
      const who = (i) => esc(online ? `${state.names[i]} (${nameOf(i)})` : label(i));
      const rows = g.players.map((p, i) => {
        let st, btn = '';
        const viewerIs = online ? state.me === i : (canAct && i === me);
        if (p.resigned) st = 'se ha rendido';
        else if (!p.alive) st = 'eliminado';
        else if (viewerIs) st = 'tú';
        else if (R.allied(g, me, i)) st = '<b>aliado</b>';
        else if (g.offers && g.offers[i + '>' + me] !== undefined) st = '<b>te ofrece una alianza</b>';
        else if (g.offers && g.offers[me + '>' + i] !== undefined) st = 'le has ofrecido alianza';
        else st = isBot(i) ? 'máquina' : '';
        if (canAct && p.alive && i !== me) {
          if (R.allied(g, me, i) || (g.offers && g.offers[me + '>' + i] !== undefined)) btn = `<button data-break="${i}">${R.allied(g, me, i) ? 'Romper alianza' : 'Retirar oferta'}</button>`;
          else if (!R.allianceProblem(g, i)) btn = `<button class="main" data-ally="${i}">${g.offers[i + '>' + me] !== undefined ? 'Aceptar alianza' : 'Ofrecer alianza'}</button>`;
        }
        if (online && window.PEOnline.canKick(i)) btn += `<button data-kick="${i}">Echar</button>`;
        const f = factionOf(i), F = R.FACTIONS[f], fl = flagPic(f), up = g.factions ? unitPic(F.unit, i) : '';
        // La ventaja y la tropa propia de cada facción, aquí y no en la ventana del turno (Alex).
        const perk = g.factions ? `<span class="perk">${window.PEIcons.rich(PERK_SHORT[f])}${up ? `<img class="pu" src="${up}" alt="" title="${esc(R.UNITS[F.unit].label)}">` : ''}</span>` : '';
        return `<div class="pl">${fl ? `<img class="pf" src="${fl}" alt="">` : `<span class="dot" style="background:${FACTION_COLORS[f]}"></span>`}<span><b>${who(i)}</b>${st ? ` <span class="small">${st}</span>` : ''}${perk}</span><span class="plb">${btn}</span></div>`;
      }).join('');
      const many = g.players.filter(p => p.alive).length >= 3;
      const mine = online ? state.me : me;
      const canResign = g.winner === null && !state.tutorial && g.players[mine] && g.players[mine].alive && (online ? g.turn === state.me && sc.myTurn() : canAct);
      box.innerHTML = `<div id="prefs-box"><h2>Jugadores</h2>${rows}`
        + (many ? '<p class="small">' + window.PEIcons.rich('{bandera} Aliados: no se atacan y comparten lo que ven. Si solo quedáis aliados, a pelear.') + '</p>' : '')
        + '<div class="row">' + (canResign ? '<button id="pl-resign">Rendirme</button>' : '') + '<button id="prefs-ok" class="main">Cerrar</button></div></div>';
      box.hidden = false;
      const close = () => { box.hidden = true; };
      $('prefs-ok').onclick = close;
      box.querySelectorAll('[data-ally]').forEach(b => { b.onclick = () => {
        const r = sc.order({ a: 'alianza', p: Number(b.dataset.ally) });
        if (r) { snd(r === 'aceptada' ? 'victoria' : 'toque'); saveGame(); sc.applyFog(); sc.drawUnits(); }
        ui.showPlayers();
      }; });
      box.querySelectorAll('[data-break]').forEach(b => { b.onclick = () => {
        if (sc.order({ a: 'romper', p: Number(b.dataset.break) })) { saveGame(); sc.applyFog(); sc.drawUnits(); }
        ui.showPlayers();
      }; });
      box.querySelectorAll('[data-kick]').forEach(b => { b.onclick = () => {
        const i = Number(b.dataset.kick);
        close();
        ui.overlay('¿Echarle?', `${state.names[i]} lleva más de un día sin jugar. Si le echas, sus tropas desaparecen y sus ciudades se quedan vacías para quien las conquiste.`, 'Sí, echarle', '#b0402f',
          () => window.PEOnline.leaveGame(i, true), true, { cancel: 'No' });
      }; });
      if ($('pl-resign')) $('pl-resign').onclick = () => {
        close();
        ui.overlay('¿Rendirte?', 'Sales de la partida: tus tropas desaparecen y tus ciudades se quedan vacías para quien las conquiste. No se puede deshacer.', 'Sí, me rindo', '#b0402f', () => {
          if (online) { window.PEOnline.leaveGame(state.me, false); return; }
          sc.order({ a: 'rendirse', p: g.turn });
          saveGame(); sc.drawUnits(); sc.applyFog();
          if (g.winner !== null) ui.showWinner(); else sc.endTurn(true);
        }, true, { cancel: 'No' });
      };
    },
    showPrefs() {
      const S = window.PESound || {}, box = $('prefs');
      const rows = [
        ['sfx', '{sonido} Efectos de sonido', S.sfx, v => S.setSfx && S.setSfx(v)],
        ['music', '{musica} Música', S.musicOn, v => S.setMusic && S.setMusic(v)],
      ];
      rows.push(['anim', '{nivel} Animaciones (polvo, brillos, saltitos)', FX(), v => {
        localSet('pe.anim', v ? '1' : '0');
        document.body.classList.toggle('noanim', !v);
        const sc = window.PEGame; if (sc && sc.unitViews && state.game) sc.refreshAll();
      }]);
      if (document.documentElement.requestFullscreen) rows.push(['full', '{ampliar} Pantalla completa', wantFull(), v => {
        localSet('pe.full', v ? '1' : '0');
        if (v) goFull(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }]);
      rows.push(['warn', '{pasar} Avisar antes de pasar turno si te queda algo por hacer', localGet('pe.warnEnd', '1') === '1', v => localSet('pe.warnEnd', v ? '1' : '0')]);
      const draw = () => {
        box.innerHTML = '<div id="prefs-box"><h2>Ajustes</h2>' + rows.map(([k, t, on]) => `<button class="pref${on ? ' on' : ''}" data-k="${k}"><span>${window.PEIcons.rich(t)}</span><b>${on ? 'Sí' : 'No'}</b></button>`).join('')
          + '<div class="row"><button id="prefs-ok" class="main">Cerrar</button></div></div>';
        box.querySelectorAll('button.pref').forEach(b => { b.onclick = () => {
          const r = rows.find(x => x[0] === b.dataset.k);
          r[2] = !r[2]; r[3](r[2]); draw();
        }; });
        $('prefs-ok').onclick = () => { box.hidden = true; };
      };
      draw(); box.hidden = false;
    },
    // --- Facciones ---------------------------------------------------------
    // Ficha de una facción: escudo, terreno favorito, ventaja y tropa propia.
    factionCard(f) {
      const F = R.FACTIONS[f], u = R.UNITS[F.unit], rich = (t) => window.PEIcons.rich(t);
      const flag = flagPic(f);
      const sc = window.PEGame, k = `u_${F.unit}_${f}`;
      const pic = sc && sc.textures && sc.textures.exists(k) ? sc.textures.get(k).getSourceImage().toDataURL() : '';
      const stats = `{vida}${u.hp} {ataque}${u.atk} {defensa}${u.def} {mueve}${u.move}` + (u.range > 1 ? ` {alcance}${u.range}` : '') + ` {comida}${u.cost}`;
      return `<div class="fcard" style="border-color:${F.color}">
        <div class="fhead">${flag ? `<img class="ff" src="${flag}" alt="">` : ''}<b style="color:${F.color}">${rich(F.name)}</b><span class="fperk">${rich(PERK_SHORT[f])}</span></div>
        <div class="funit">${pic ? `<img class="fu" src="${pic}" alt="">` : ''}<div><b>${rich(u.label)}</b><br>${rich(stats)}<br><span class="small">${rich(`{tecnologia} ${R.TECHS[u.tech].label}`)}</span></div></div>
      </div>`;
    },
    // Partida nueva en un solo móvil: cuántos jugáis y qué facción lleva cada uno.
    showSetup(onStart) {
      const box = $('setup'), max = 6;
      let picks = PLAYERS.slice(0, max), bots = picks.map((f, i) => BOTS[i] || '');
      const WHO = [['', 'Persona'], ['facil', 'Máquina fácil'], ['normal', 'Máquina normal'], ['dificil', 'Máquina difícil']];
      // El mapa: antes eran los menús de arriba.
      const opt = { size: state.size, type: state.type, abundance: state.abundance, fog: state.fog ? '1' : '0' };
      const MENUS = [
        ['size', 'Tamaño', Object.entries(M.SIZES).map(([k, v]) => [k, `${v.label} (${2 * v.radius + 1})`])],
        ['type', 'Tipo de mapa', Object.entries(M.MAP_TYPES).map(([k, v]) => [k, v.label])],
        ['abundance', 'Recursos', Object.entries(M.ABUNDANCE).map(([k, v]) => [k, v.label])],
        ['fog', 'Niebla', [['0', 'No: se ve todo'], ['1', 'Sí: solo lo que ven tus tropas']]],
      ];
      const draw = () => {
        let h = '<div id="setup-box"><h2>Partida nueva</h2><h3>' + window.PEIcons.rich('{tropas} Jugadores') + '</h3><div class="row">';
        for (let n = 2; n <= max; n++) h += `<button data-n="${n}" class="${n === picks.length ? 'main' : ''}">${n}</button>`;
        h += '</div>';
        picks.forEach((f, i) => {
          h += `<div class="pick"><label>Jugador ${i + 1}<select data-i="${i}">` + FACTION_NAMES.map((n, k) => `<option value="${k}"${k === f ? ' selected' : ''}${picks.includes(k) && k !== f ? ' disabled' : ''}>${n}</option>`).join('') + '</select></label>'
            + `<label>Lo lleva<select data-b="${i}">` + WHO.map(([v, n]) => `<option value="${v}"${v === (bots[i] || '') ? ' selected' : ''}>${n}</option>`).join('') + '</select></label></div>';
        });
        const big = picks.length >= 5 && !['grande', 'enorme'].includes(opt.size), mid = picks.length >= 3 && ['mini', 'pequeno'].includes(opt.size);
        if (bots.every(Boolean)) h += '<p class="small">Tiene que jugar al menos una persona.</p>';
        h += '<h3>El mapa</h3><div class="maps">' + MENUS.map(([k, t, list]) => `<label>${t}<select data-m="${k}">`
          + list.map(([v, n]) => `<option value="${v}"${v === opt[k] ? ' selected' : ''}>${n}</option>`).join('') + '</select></label>').join('') + '</div>';
        if (big || mid) h += `<p class="small">Para ${picks.length} jugadores va mejor un mapa ${big ? 'Grande' : 'Mediano'} o más.</p>`;
        h += '<div class="row"><button id="setup-cancel">Cancelar</button><button id="setup-go" class="main">Empezar</button></div>';
        h += '<h3>Las facciones</h3>' + picks.map(f => ui.factionCard(f)).join('');
        h += '</div>';
        box.innerHTML = h;
        box.querySelectorAll('button[data-n]').forEach(b => { b.onclick = () => {
          const n = Number(b.dataset.n);
          while (picks.length < n) picks.push([0, 1, 2, 3, 4, 5].find(k => !picks.includes(k)));
          picks = picks.slice(0, n);
          while (bots.length < n) bots.push(bots.length ? 'normal' : ''); // los que se añaden, la máquina
          bots = bots.slice(0, n); draw();
        }; });
        box.querySelectorAll('select[data-i]').forEach(sel => { sel.onchange = () => { picks[Number(sel.dataset.i)] = Number(sel.value); draw(); }; });
        box.querySelectorAll('select[data-b]').forEach(sel => { sel.onchange = () => { bots[Number(sel.dataset.b)] = sel.value; draw(); }; });
        box.querySelectorAll('select[data-m]').forEach(sel => { sel.onchange = () => { opt[sel.dataset.m] = sel.value; draw(); }; });
        $('setup-cancel').onclick = () => { box.hidden = true; ui.onMap(state.map); };
        $('setup-go').disabled = bots.every(Boolean);
        $('setup-go').onclick = () => {
          if (bots.every(Boolean)) return;
          box.hidden = true;
          PLAYERS = picks.slice();
          localSet('pe.players', PLAYERS.join(','));
          BOTS = bots.slice();
          localSet('pe.bots', BOTS.join(','));
          for (const k of ['size', 'type', 'abundance']) { state[k] = opt[k]; localSet('pe.' + k, opt[k]); }
          state.armies = 'real';
          state.fog = opt.fog === '1'; localSet('pe.fog2', opt.fog);
          onStart();
        };
      };
      draw();
      box.hidden = false;
      box.scrollTop = 0;
    },
    // Pregunta antes de tirar una partida a medias (sin las ventanas del navegador).
    confirmNew(onYes, onNo) {
      if (!inProgress()) { onYes(); return; }
      ui.overlay('¿Partida nueva?', 'Se pierde la partida que está a medias.', 'Sí, empezar otra', '#b0402f',
        onYes, true, { cancel: 'Seguir con esta', onCancel: onNo });
    },
  };

  function inProgress() {
    const g = state.game;
    return g && g.winner === null && (g.round > 1 || g.turn > 0 || g.units.some(u => u.moved || u.acted));
  }
  function newGame(seed, ask) {
    const go = () => ui.showSetup(() => window.PEGame.startGame({ seed }));
    if (ask) ui.confirmNew(go, () => ui.onMap(state.map)); else go();
  }
  // Pantalla completa: sin la barra de abajo del móvil (Alex). En el juego instalado, sí por defecto.
  const INSTALLED = window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches);
  const wantFull = () => localGet('pe.full', INSTALLED ? '1' : '0') === '1';
  function goFull() {
    const d = document.documentElement;
    if (!wantFull() || document.fullscreenElement || !d.requestFullscreen) return;
    d.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  function wireUi() {
    document.addEventListener('pointerup', goFull); // el móvil solo deja ponerla al tocar algo
    document.body.classList.toggle('noanim', !FX());
    // El fondo de casillas sale con el menú, la partida nueva y las partidas online.
    const mo = new MutationObserver(() => ui.menuBg());
    ['menu', 'setup', 'net'].forEach(id => mo.observe($(id), { attributes: true, attributeFilter: ['hidden'] }));
    $('new').onclick = () => newGame(undefined, true);
    $('prefs-btn').onclick = () => ui.showPrefs();
    $('menu-btn').onclick = () => ui.showMenu();
    $('tuto-btn').onclick = () => { if (window.PETutorial) window.PETutorial.start(); };
    // Los botones del menú que llevan a otra pantalla cierran el menú.
    ['menu-continue', 'new', 'net-btn', 'tuto-btn', 'code'].forEach(id => $(id).addEventListener('click', () => ui.hideMenu()));
    $('end').onclick = () => window.PEGame.endTurn();
    $('bot-skip').onclick = () => { if (window.PEGame) window.PEGame.skip = true; };
    // Tocar el nombre del turno recuerda la ventaja de cada facción de la partida.
    $('players-btn').onclick = () => { if (state.game && !(window.PEGame && (window.PEGame.busy || window.PEGame.replaying))) ui.showPlayers(); };
    $('turn').onclick = () => { if (state.game && !ui.overlayOpen() && !(window.PEGame && (window.PEGame.busy || window.PEGame.replaying))) ui.showPlayers(); };
    $('techs').onclick = () => { if (state.game && !(window.PEGame && window.PEGame.replaying)) ui.showTechs(); };
    $('code').onclick = () => {
      ui.overlay('Código de mapa', 'Escribe el código de un mapa para jugar en él. Empieza una partida nueva.', 'Jugar en ese mapa', '#8a6a3a',
        (c) => { if (c && c.trim()) window.PEGame.startGame({ seed: c.trim().toUpperCase().slice(0, 12) }); },
        true, { input: state.map.seed, cancel: 'Cancelar' });
    };
  }

  window.PEUI = ui;
  window.PEFactions = { names: FACTION_NAMES, colors: FACTION_COLORS, card: (f) => ui.factionCard(f) };
  window.addEventListener('load', () => {
    wireUi();
    // Antes de dibujar el mapa, espera a la letra pixel (si tarda, sigue sin ella).
    const fontReady = document.fonts && document.fonts.load ? Promise.race([
      Promise.all(['12px "Pixelify Sans"', 'bold 12px "Pixelify Sans"'].map(x => document.fonts.load(x))).catch(() => {}),
      new Promise(r => setTimeout(r, 1500))]) : Promise.resolve();
    fontReady.then(() => new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      pixelArt: true,
      backgroundColor: '#1b2f4f',
      scale: { mode: Phaser.Scale.NONE, width: window.innerWidth * DPR, height: window.innerHeight * DPR, zoom: 1 / DPR },
      scene: [MapScene],
      banner: false,
    }));
  });
})();
