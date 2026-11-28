// Prueba de alianzas y rendirse: node servidor/prueba-alianzas.js
const M = require('../src/map.js'), R = require('../src/rules.js'), B = require('../src/bot.js');
const assert = (c, m) => { if (!c) { console.log('FALLO:', m); process.exit(1); } };
const map = M.generate({ seed: 'AL1', size: 'mediano', type: 'continente', abundance: 'normal', players: 3, gen: M.GEN });
let game = R.newGame({ map, players: [0, 1, 2], close: false, army: 'real' });
game.players[1].bot = 'normal'; game.players[2].bot = 'normal';
// El jugador 0 (persona) ofrece alianza al 1 y pasa.
assert(R.perform(game, map, { a: 'alianza', p: 1 }) === 'ofrecida', 'ofrecer');
assert(R.allianceProblem(game, 1), 'no se puede ofrecer dos veces');
R.perform(game, map, { a: 'end' });
// Turno del bot 1: acepta.
let r = B.playTurn(game, map); game = r.game; R.applyCleared(game, map);
assert(r.orders.some(o => o.a === 'alianza' && o.p === 0), 'el bot acepta');
assert(R.allied(game, 0, 1) && !R.allied(game, 0, 2), 'aliados 0 y 1');
// Se ven lo que ve el otro.
const cap1 = game.cities.find(c => c.owner === 1);
assert(R.visibleTo(game, map, 0).has(R.key(cap1.col, cap1.row)), 'el 0 ve la capital de su aliado');
// Una tropa del 1 al lado de una del 0 no es objetivo.
const u0 = game.units.find(u => u.owner === 0 && u.type === 'miliciano'), u1 = game.units.find(u => u.owner === 1 && u.type === 'miliciano');
const keep = { col: u1.col, row: u1.row };
const nb = M.neighbors(u0.col, u0.row, map.cols, map.rows).map(([c, rr]) => M.tileAt(map, c, rr)).find(t => t && R.GROUND[t.terrain].walk && !R.unitAt(game, t.col, t.row) && !R.cityAt(game, t.col, t.row));
u1.col = nb.col; u1.row = nb.row;
const g2 = Object.assign({}, game, { turn: 0 });
assert(!R.targets(g2, u0).includes(u1), 'no se puede atacar al aliado');
u1.col = keep.col; u1.row = keep.row;
// Romper.
game.turn = 0; assert(R.perform(game, map, { a: 'romper', p: 1 }), 'romper'); assert(!R.allied(game, 0, 1), 'ya no son aliados');
// Volver a aliarse y que el 2 se rinda: quedan solo aliados y se acaba la alianza.
game.offers['1>0'] = game.round; assert(R.perform(game, map, { a: 'alianza', p: 1 }) === 'aceptada', 'aceptar');
assert(R.resign(game, map, 2), 'el 2 se rinde');
assert(!game.players[2].alive && !game.units.some(u => u.owner === 2), 'el 2 fuera');
assert(!R.allied(game, 0, 1), 'solo quedan aliados: tienen que pelear');
assert(game.events.some(e => e.kind === 'sinAlianzas'), 'aviso de fin de alianzas');
console.log('Alianzas y rendirse: todo bien');
