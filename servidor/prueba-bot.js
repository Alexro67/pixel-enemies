// Prueba del bot: varias máquinas juegan entre ellas y se comprueba que todas sus órdenes valen
// y que repetirlas da lo mismo (así se ve igual en el móvil). Uso: [T=islas|costas|continente] node servidor/prueba-bot.js [mapa] [tamaño] [jugadores] [niveles] [rondas]
const M = require('../src/map.js'), R = require('../src/rules.js'), B = require('../src/bot.js');
const [seed = 'A1', size = 'pequeno', n = '2', lv = 'dificil,facil', maxR = '80'] = process.argv.slice(2);
const players = [...Array(+n).keys()];
const map = M.generate({ seed, size, type: process.env.T || 'costas', abundance: 'normal', players: players.length, gen: M.GEN });
let game = R.newGame({ map, players, close: false, army: 'real' });
const lvls = lv.split(',');
game.players.forEach((p, i) => { p.bot = lvls[i % lvls.length]; });
let bad = 0;
while (game.winner === null && game.round <= +maxR) {
  const before = JSON.parse(JSON.stringify(game));
  const res = B.playTurn(game, map);
  const again = JSON.parse(JSON.stringify(before));
  R.applyCleared(again, map);
  for (const o of res.orders) if (!R.perform(again, map, o)) { bad++; console.log('Orden que no vale:', JSON.stringify(o)); }
  again.explored[before.turn] = res.explored;
  if (JSON.stringify(again) !== JSON.stringify(res.game)) { bad++; console.log('La repetición sale distinta en la ronda', game.round); }
  game = res.game; R.applyCleared(game, map);
  if (game.turn === 0 && game.round % 10 === 0) console.log('Ronda', game.round, game.players.map((p, i) => `${i}: ${game.cities.filter(c => c.owner === i).length} ciudades, ${game.units.filter(u => u.owner === i).length} tropas`).join(' | '));
}
console.log('Fin en la ronda', game.round, 'ganador', game.winner, bad ? `(${bad} problemas)` : '(sin problemas)');
process.exit(bad ? 1 : 0);
