// Pixel Enemies - iconos pequeños en pixel art (10x10), dibujados con código.
// En los textos se escriben como {oro}, {vida}...; PEIcons.rich(texto) los cambia por dibujos.
(function () {
  'use strict';
  const PAL = {
    k: '#2a1a0e', y: '#f2c230', Y: '#ffe98a', o: '#b07a12', r: '#d8382a', R: '#ff8a70', d: '#8a1c14',
    g: '#3f9f48', G: '#8fdc6a', e: '#24702c', b: '#3b7bd8', B: '#9fd0ff', n: '#1f3f8a', w: '#ffffff',
    s: '#c8ccd4', S: '#7a808c', m: '#8a5a2a', M: '#c8904e', p: '#7a3fc8', h: '#ecd08a', H: '#b8902a', c: '#4fc0d0', f: '#f0c090',
  };
  const I = {
    oro: ['...kkkk...', '.kkyyyYkk.', '.kyyyyyYk.', 'kyyoyyyyYk', 'kyoyyyyyyk', 'kyoyyyyyyk', 'kyyoyyyyyk', '.kyooyyyk.', '.kkyyyykk.', '...kkkk...'],
    comida: ['..........', '...kkkk...', '..khhhhkk.', '.khMhhMhhk', 'khMhhMhhMk', 'kMhhMhhMMk', 'kMMMMMMMmk', '.kmmmmmmk.', '..kkkkkk..'],
    vida: ['..........', '.kk...kk..', 'kRRk.kRrk.', 'kRrrkrrrk.', 'krrrrrrrk.', '.krrrrrdk.', '..krrrdk..', '...krdk...', '....kk....', '..........'],
    ataque: ['........kk', '.......kwk', '......kwsk', '.....kwsk.', '.k..kwsk..', '.kkkwsk...', '..kmsk....', '..kmmk....', '.kmkkmk...', '.kk...k...'],
    defensa: ['.kkkkkkkk.', 'kbbbBBbbbk', 'kbbbBBbbbk', 'kbbbBBbbbk', 'kBBBBBBBBk', 'kbbbBBbbbk', '.kbbBBbbk.', '.kbbBBbbk.', '..kbBBbk..', '...kkkk...'],
    mueve: ['...kkkk...', '...kmmk...', '...kmmk...', '...kmmk...', '...kmmk...', '...kmmkkk.', '..kmmmmmMk', '..kmmmmmmk', '..kkkkkkkk', '..........'],
    alcance: ['...kkkk...', '..krrrrk..', '.krwwwwrk.', 'krwrrrrwrk', 'krwrkkrwrk', 'krwrkkrwrk', 'krwrrrrwrk', '.krwwwwrk.', '..krrrrk..', '...kkkk...'],
    nivel: ['....kk....', '...kyyk...', '...kyyk...', 'kkkkyyykkk', 'kyyyyyyyYk', '.kyyyyyyk.', '..kyyyyk..', '.kyykkyyk.', '.kyk..kyk.', '.kk....kk.'],
    tropas: ['..........', '.kk...kk..', 'kffk.kffk.', 'kffk.kffk.', '.kk...kk..', 'kbbk.kbbk.', 'kbbbkkbbbk', 'kbbbkkbbbk', 'kbbbkkbbbk', 'kkkk..kkkk'],
    hecho: ['..........', '.........k', '........kg', '.......kgk', 'k.....kgk.', 'gk...kgk..', 'kgk.kgk...', '.kgkgk....', '..kgk.....', '...k......'],
    aviso: ['...kkkk...', '..krrrrk..', '.krrwwrrk.', 'krrrwwrrrk', 'krrrwwrrrk', 'krrrwwrrrk', 'krrrrrrrrk', '.krrwwrrk.', '..krrrrk..', '...kkkk...'],
    tecnologia: ['...kkkk...', '....ks....', '....ks....', '...kssk...', '..kssssk..', '.kcccccck.', 'kccBccccck', 'kcccccBcck', 'kccccccck.', '.kkkkkkkk.'],
    pasar: ['..........', 'k...k...kk', 'kk..kk..kk', 'kwk.kwk.kk', 'kwwkkwwkkk', 'kwwkkwwkkk', 'kwk.kwk.kk', 'kk..kk..kk', 'k...k...kk', '..........'],
    menu: ['..........', 'kkkkkkkkkk', 'kwwwwwwwwk', 'kkkkkkkkkk', 'kwwwwwwwwk', 'kkkkkkkkkk', 'kwwwwwwwwk', 'kkkkkkkkkk', '..........'],
    info: ['...kkkk...', '..kbbbbk..', '.kbbwwbbk.', 'kbbbbbbbbk', 'kbbbwwbbbk', 'kbbbwwbbbk', 'kbbbwwbbbk', '.kbbwwbbk.', '..kbbbbk..', '...kkkk...'],
    ciudad: ['k.k.kk.k.k', 'kkkkkkkkkk', 'kssssssssk', 'kskksskksk', 'kssssssssk', 'ksssmmsssk', 'kssmmmmssk', 'kssmmmmssk', 'kkkkkkkkkk'],
    bandera: ['.kk.......', '.kmkkkkk..', '.kmrrrrrk.', '.kmrrrrrrk', '.kmrrrrrk.', '.kmkkkkk..', '.km.......', '.km.......', '.km.......', 'kkkk......'],
    construir: ['.kkkkk....', 'kssssSk...', 'kssssSkk..', '.kkkkmmk..', '....kmk...', '...kmk....', '..kmk.....', '.kmk......', 'kmk.......', 'kk........'],
    subir: ['....kk....', '...kGGk...', '..kGGGGk..', '.kGGGGGGk.', 'kkkGGGGkkk', '..kGGGGk..', '..kGGGGk..', '..kGGGGk..', '..kkkkkk..'],
    bajar: ['..kkkkkk..', '..kGGGGk..', '..kGGGGk..', '..kGGGGk..', 'kkkGGGGkkk', '.kGGGGGGk.', '..kGGGGk..', '...kGGk...', '....kk....'],
    ampliar: ['kkkk..kkkk', 'kGGk..kGGk', 'kGk....kGk', 'kk......kk', '...kkkk...', '...kggk...', 'kk.kkkk.kk', 'kGk....kGk', 'kGGk..kGGk', 'kkkk..kkkk'],
    candado: ['...kkkk...', '..k....k..', '..k....k..', '.kkkkkkkk.', '.kyyyyyyk.', '.kyyokyyk.', '.kyyokyyk.', '.kyyyyyyk.', '.kkkkkkkk.'],
    muralla: ['kkkkkkkkkk', 'kMMkMMMkMk', 'kkkkkkkkkk', 'kMkMMMkMMk', 'kkkkkkkkkk', 'kMMkMMMkMk', 'kkkkkkkkkk'],
    torre: ['..k.kk.k..', '..kkkkkk..', '..kssssk..', '...kssk...', '...kkkk...', '...kssk...', '...kssk...', '..kssssk..', '..kkkkkk..'],
    camino: ['...kssk...', '...kswk...', '..ksssk...', '..kssswk..', '.ksssssk..', '.kssswssk.', 'kssssssssk', 'ksssswsssk'],
    puente: ['..........', 'kkkkkkkkkk', 'kMMMMMMMMk', 'kMkkkkkkMk', 'kMk.BB.kMk', 'kk.bBBb.kk', '.bbBbbBbb.', 'bbbbbbbbbb'],
    talar: ['..kkk.....', '.ksssk....', 'kssssk....', 'kssskmk...', '.kkkkmk...', '....kmk...', '.....kmk..', '......kmk.', '.......kmk', '........kk'],
    derribar: ['....r.....', '.r..y..r..', '..ryyyr...', '.ryyyyyr..', 'ryyywyyyr.', '.ryyyyyr..', '..ryyyr...', '.r..y..r..', '....r.....'],
    despedir: ['kk......kk', 'krk....krk', '.krk..krk.', '..krkkrk..', '...krrk...', '...krrk...', '..krkkrk..', '.krk..krk.', 'krk....krk', 'kk......kk'],
    sanar: ['....k.....', '...kyk....', '...kyk....', '.kkyYykk..', 'kyyYwYyyk.', '.kkyYykk..', '...kyk....', '...kyk....', '....k.....'],
    flecha: ['..........', '......k...', '......kk..', 'kkkkkkkwk.', 'kwwwwwwwwk', 'kkkkkkkwk.', '......kk..', '......k...'],
    volver: ['..........', '...k......', '..kk......', '.kwkkkkkkk', 'kwwwwwwwwk', '.kwkkkkkkk', '..kk......', '...k......'],
    barco: ['....k.....', '....kw....', '....kww...', '....kwww..', '....k.....', 'kkkkkkkkkk', 'kmmmmmmmmk', '.kmmmmmmk.', '..kkkkkk..', 'bbbbbbbbbb'],
    niebla: ['..........', '...kkk....', '..kwwwkk..', '.kwwwwwwk.', 'kwwwwwwwwk', 'kssssssssk', '.kkkkkkkk.'],
    ronda: ['kkkkkkkkkk', '.kyyyyyyk.', '..kyyyyk..', '...kyyk...', '....kk....', '...k..k...', '..k.yy.k..', '.kyyyyyyk.', 'kkkkkkkkkk'],
    maquina: ['....k.....', '....k.....', '.kkkkkkkk.', '.kssssssk.', '.ksBssBsk.', '.kssssssk.', '.kskkkksk.', '.kssssssk.', '.kkkkkkkk.'],
    jugar: ['kk........', 'kGkk......', 'kGGGkk....', 'kGGGGGkk..', 'kGGGGGGGk.', 'kGGGGGkk..', 'kGGGkk....', 'kGkk......', 'kk........'],
    online: ['...kkkk...', '.kkbGGbkk.', '.kbbGGGbk.', 'kbbGGGbbbk', 'kbbbGbbGbk', 'kbbbbbGGbk', 'kGbbbbGGbk', '.kGGbbbbk.', '.kkbbbbkk.', '...kkkk...'],
    tutorial: ['..........', '....kk....', '..kkppkk..', 'kkppppppkk', '..kkppkk.y', '...kppk..y', '...kkkk..y', '.........y'],
    ajustes: ['...k..k...', '..kskksk..', '..kssssk..', 'kkssSSsskk', 'kssS..Sssk', 'kssS..Sssk', 'kkssSSsskk', '..kssssk..', '..kskksk..', '...k..k...'],
    mapa: ['kkkkkkkkkk', 'khhhhhhhhk', 'khhbbhhhhk', 'khbbbhrhrk', 'khhbhhhrhk', 'khhhhhrhrk', 'khGGhhhhhk', 'kGGGGhhhhk', 'kkkkkkkkkk'],
    sonido: ['....k.....', '...kk...k.', 'kkksk.k..k', 'kssskk.k.k', 'kssskk.k.k', 'kkksk.k..k', '...kk...k.', '....k.....'],
    musica: ['....kkkkkk', '....kk...k', '....k....k', '....k....k', '..kkk..kkk', '.kyyk.kyyk', '.kkk..kkk.'],
    caza: ['k.k..k.k..', '.kk..kk...', '..kkkk....', '..kMMk....', '.kMkMMk...', '.kMMMMk...', '..kMMk....', '..kkkk....'],
    pesca: ['..........', '..kkkkk..k', '.kBBBBBkkk', 'kBwkBBBBbk', 'kBBBBBBBbk', '.kbbbbbkkk', '..kkkkk..k', '..........'],
    mineral: ['..........', '...kkkk...', '..kSSSSk..', '.kSyySSSk.', 'kSSSySyySk', 'kSySSSySSk', 'kSSSSSSSSk', '.kkkkkkkk.'],
    lena: ['.kkkkkkkk.', 'kmmmmmmkMk', 'kMMMMMMkok', 'kmmmmmmkMk', '.kkkkkkkk.'],
    dedo: ['...kk.....', '..kwwk....', '..kwwk....', '..kwwkkkk.', '..kwwkwwkk', 'kkkwwwwwwk', 'kwkwwwwwwk', '.kwwwwwwwk', '..kwwwwwk.', '...kkkkk..'],
    mover: ['..........', '.kkkkkkkk.', '.kBBBBBBk.', '.kBbbbbBk.', '.kBbbbbBk.', '.kBbbbbBk.', '.kBBBBBBk.', '.kkkkkkkk.'],
    enemigo: ['..........', '.kkkkkkkk.', '.kRRRRRRk.', '.kRrrrrRk.', '.kRrrrrRk.', '.kRrrrrRk.', '.kRRRRRRk.', '.kkkkkkkk.'],
    cerrar: ['..........', '.kk....kk.', '.kwk..kwk.', '..kwkkwk..', '...kwwk...', '...kwwk...', '..kwkkwk..', '.kwk..kwk.', '.kk....kk.'],
  };
  // Espadas cruzadas: la espada y la misma al revés.
  I.espadas = I.ataque.map((row, y) => [...row].map((ch, x) => (ch !== '.' ? ch : I.ataque[y][9 - x])).join(''));

  const cache = {};
  function url(name) {
    if (cache[name]) return cache[name];
    const rows = I[name];
    if (!rows) return '';
    const c = document.createElement('canvas'), S = 3;
    c.width = 10 * S; c.height = 10 * S;
    const x = c.getContext('2d'), off = Math.floor((10 - rows.length) / 2);
    rows.forEach((row, j) => [...row].forEach((ch, i) => {
      if (!PAL[ch]) return;
      x.fillStyle = PAL[ch]; x.fillRect(i * S, (j + off) * S, S, S);
    }));
    return (cache[name] = c.toDataURL());
  }
  const img = (name) => (I[name] ? `<img class="pi" src="${url(name)}" alt="">` : '');
  const esc = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  // Texto con {icono}: se escapa todo y los {nombres} se cambian por su dibujo.
  const rich = (text) => esc(text || '').replace(/\{(\w+)\}/g, (m, n) => (I[n] ? img(n) : m));
  // Elementos con data-ic="nombre" (los botones del menú): se les pone el dibujo delante.
  function fill(root) {
    (root || document).querySelectorAll('[data-ic]').forEach(el => {
      if (el.querySelector('img.pi')) return;
      el.insertAdjacentHTML('afterbegin', img(el.dataset.ic));
    });
  }
  window.addEventListener('DOMContentLoaded', () => fill());
  window.PEIcons = { url, img, rich, fill, names: Object.keys(I) };
})();
