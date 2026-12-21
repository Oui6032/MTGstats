const fs = require('fs');
// Usage : node tests/calculs.test.js   (depuis le dossier du site)
// Vérifie : borne basse ≤ profond ≤ borne haute, et calcul simple = force brute.
const path = require('path');
const src = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'analyseur.html'), 'utf8');
function extract(name) {
  const i = src.search(new RegExp('function ' + name + '\\s*\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0;
  for (let p = src.indexOf('{', i); p < src.length; p++) {
    if (src[p] === '{') d++; else if (src[p] === '}') { d--; if (d === 0) return src.slice(i, p + 1); }
  }
}
const noms = ['combinaison','genererVariantesCout','calculerProbabiliteCout','distributionTerrainsAuTour','distributionTerrainsAuTourBrute','probaCouleursPourK','groupesSimplifies','preparerBesoins','hallOk','peutPayerSimplifie','verifierCouleurs','payableAvecMulti'];
const bit = src.match(/const BIT_COULEUR = \{[^}]*\};/)[0];
const ctx = new Function(`
  let landProfiles=null, deckStats=null, calculMode='simplifie', mulliganVersion=0;
  let cacheProbaCouleurs=new Map(), cacheCalculProba=new Map(), cacheDistMulligan=new Map(), cacheDistBrute=new Map();
  ${bit}
  ${noms.map(extract).join('\n')}
  return { calculerProbabiliteCout, peutPayerSimplifie, groupesSimplifies, preparerBesoins, payableAvecMulti, verifierCouleurs,
    setDeck(lp, N){ landProfiles=lp; deckStats={ totalCartes:N, mulliganData:null };
      cacheProbaCouleurs=new Map(); cacheCalculProba=new Map(); cacheDistMulligan=new Map(); cacheDistBrute=new Map(); } };`)();

// ---------- profils réalistes (comme detecterProfilTerrain) ----------
const L = (nom, qty, colors, tap = 'never', extra = {}) => ({ nom, qty, colors, tap, conditional: false, conditions: null, snow: false, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [], ...extra });
const UR = ['U','R'], URG = ['U','R','G'];
const decks = {
  'Ral (UR)': { N: 99, terrains: [
    L('Island', 8, ['U'], 'never', { landTypes: ['island'] }), L('Mountain', 1, ['R'], 'never', { landTypes: ['mountain'] }),
    L('Fetchs', 8, UR), L('Volcanic Island', 1, UR, 'never', { landTypes: ['island','mountain'] }),
    L('Steam Vents', 1, UR, 'never', { landTypes: ['island','mountain'] }), L('Fiery Islet', 1, UR),
    L('Spirebluff Canal', 1, UR, 'maybe', { conditions: { needTypes: [], needLandCount: 2 } }),
    L('Sulfur Falls', 1, UR, 'maybe', { conditions: { needTypes: ['island','mountain'], needLandCount: null } }),
    L('Cascade Bluffs', 1, UR, 'never', { conditional: true, conditions: { isFilterLand: true, baseC: true } }),
    L('Riverpyre Verge', 1, UR, 'never', { conditional: true, conditions: { baseColors: ['U'], condColors: { R: { need: ['mountain'] } } } }),
    L('Thundering Falls', 1, UR, 'always'), L('Izzet Boilerworks', 1, UR, 'always'),
    L('Command Tower', 1, UR), L('Multiversal Passage', 1, UR), L('Otawara', 1, ['U']),
    L('Sandstone Needle', 1, ['R'], 'always'), L('Dwarven Ruins', 1, ['R'], 'always'),
    L('City of Traitors', 1, ['C']), L('Gemstone Caverns', 1, ['C']),
  ]},
  'Iroh (URG)': { N: 99, terrains: [
    L('Island', 6, ['U'], 'never', { landTypes: ['island'] }), L('Forest', 1, ['G'], 'never', { landTypes: ['forest'] }), L('Mountain', 1, ['R'], 'never', { landTypes: ['mountain'] }),
    L('Fetchs', 9, URG), L('Breeding Pool', 1, ['U','G'], 'never', { landTypes: ['forest','island'] }),
    L('Volcanic Island', 1, UR, 'never', { landTypes: ['island','mountain'] }), L('Taiga', 1, ['R','G'], 'never', { landTypes: ['mountain','forest'] }),
    L('Tropical Island', 1, ['U','G'], 'never', { landTypes: ['forest','island'] }), L('Steam Vents', 1, UR, 'never', { landTypes: ['island','mountain'] }),
    L('Ketria Triome', 1, URG, 'always', { landTypes: ['forest','island','mountain'] }), L('Thundering Falls', 1, UR, 'always'),
    L('Mystic Sanctuary', 1, ['U'], 'maybe', { landTypes: ['island'], conditions: { needTypes: [], needLandCount: null } }),
    L('Reflecting Pool', 1, URG, 'never', { conditions: { isReflectingPool: true } }),
    L('Command Tower', 1, URG), L('Otawara', 1, ['U']), L('Boseiju', 1, ['G']),
    L('Yavimaya, Cradle of Growth', 1, ['G'], 'never', { mana: ['G'], donne: 'G', donneType: 'forest' }),
    L('Lórien Revealed', 1, URG, 'never', { isCycleur: true, conditions: { isCycler: true, cost: '1' } }),
  ]},
  'Karoos (UG)': { N: 99, terrains: [
    L('Island', 10, ['U'], 'never', { landTypes: ['island'] }), L('Forest', 10, ['G'], 'never', { landTypes: ['forest'] }),
    L('Simic Growth Chamber', 1, ['G','U'], 'always', { mana: ['G','U'], bounce: true }),
    L('Guildless Commons', 1, ['C'], 'always', { mana: ['C','C'], bounce: true }),
    L('Ancient Tomb', 1, ['C'], 'never', { mana: ['C','C'] }), L('City of Traitors', 1, ['C'], 'never', { mana: ['C','C'], city: true }),
    L('Temple of the False God', 1, ['C'], 'never', { mana: ['C','C'], solCond: 'temple5' }),
    L('Breeding Pool', 2, ['U','G'], 'never', { landTypes: ['forest','island'] }),
    L('Yavimaya Coast', 1, ['U','G','C'], 'never'), L('Botanical Sanctum', 1, ['U','G'], 'maybe', { conditions: { needTypes: [], needLandCount: 2 } }),
    L('Lórien Revealed', 1, ['U','G'], 'never', { isCycleur: true, conditions: { isCycler: true, cost: '1' } }),
    L('Yavimaya, Cradle of Growth', 1, ['G'], 'never', { mana: ['G'], donne: 'G', donneType: 'forest' }),
    L('Lands incolores', 2, ['C']), L('Hinterland Harbor', 1, ['U','G'], 'maybe', { conditions: { needTypes: ['forest','island'], needLandCount: null } }),
  ]},
  'Phelia (mono W)': { N: 99, terrains: [
    L('Snow-Covered Plains', 26, ['W'], 'never', { snow: true, landTypes: ['plains'] }), L('Eiganjo/Flagstones', 3, ['W']),
    L('Lands incolores', 11, ['C']), L('Urza\'s Saga', 1, ['C']),
  ]},
};
const costs = [['U'],['R'],['G'],['W'],['U','U'],['1','U'],['U','R'],['1','U','R'],['U','U','R','R'],['2','U','U'].flatMap(x=>x==='2'?['1','1']:[x]),[['R','G'],'1'],['C','W'],['S','S'],['1','1','1','R','R'].slice(0)];

// ---------- 1. ordre borne basse ≤ profond ≤ borne haute ----------
let viol = 0, n = 0; const t0 = Date.now(); const temps = {};
for (const [nom, d] of Object.entries(decks)) {
  const lp = { terrains: d.terrains, totalLand: d.terrains.reduce((s,p)=>s+p.qty,0) };
  ctx.setDeck(lp, d.N);
  const lignes = [];
  for (const cost of costs) {
    if (!cost.flat().every(c => c==='1' || d.terrains.some(p => p.colors.includes(c) || (c==='S' && p.snow)))) continue;
    const row = [];
    for (let t = 1; t <= 8; t++) for (const role of ['play','draw']) {
      const r = {};
      for (const m of ['pessimiste','profond','optimiste']) {
        const s0 = Date.now(); r[m] = ctx.calculerProbabiliteCout(cost, t, role, m); temps[m] = (temps[m]||0) + Date.now() - s0;
      }
      for (const k of ['proba','probaCond']) {
        n++;
        if (r.pessimiste[k] > r.profond[k] + 1e-9 || r.profond[k] > r.optimiste[k] + 1e-9) {
          viol++; if (viol <= 8) console.log('VIOLATION', nom, JSON.stringify(cost), 'T'+t, role, k, r.pessimiste[k].toFixed(4), r.profond[k].toFixed(4), r.optimiste[k].toFixed(4));
        }
      }
      if (role === 'play' && [1,2,3,4].includes(t)) row.push(`T${t} ${(r.pessimiste.proba*100).toFixed(1)}/${(r.profond.proba*100).toFixed(1)}/${(r.optimiste.proba*100).toFixed(1)}`);
    }
    lignes.push(`  ${JSON.stringify(cost).padEnd(26)} ${row.join('  ')}`);
  }
  console.log(`\n[${nom}] profond cumulé ${temps.profond} ms`);
  console.log(`\n${nom}  (bas / profond / haut, play, intersection)\n` + lignes.join('\n'));
}
console.log(`\nOrdre bas ≤ profond ≤ haut : ${n - viol}/${n} OK, ${viol} violations`);
console.log('Temps total par mode (ms) :', temps);

// ---------- 2. optimiste vs force brute indépendante ----------
function brute(lands, syms, turn) {
  const k = lands.length, ma = Math.min(k, turn - 1);
  const combos = (r, s = 0, cur = [], out = []) => { if (cur.length === r) { out.push(cur.slice()); return out; } for (let i = s; i < k; i++) { cur.push(i); combos(r, i + 1, cur, out); cur.pop(); } return out; };
  const match = prod => { const used = prod.map(() => false); const go = s => { if (s === syms.length) return true; for (let i = 0; i < prod.length; i++) { if (used[i]) continue; const ok = syms[s] === '1' ? prod[i].c.size > 0 : prod[i].c.has(syms[s]); if (ok) { used[i] = true; if (go(s + 1)) return true; used[i] = false; } } return false; }; return go(0); };
  for (const B of combos(ma)) { const p = B.map(i => lands[i]); if (match(p)) return true; if (k > ma) for (let i = 0; i < k; i++) if (!B.includes(i) && lands[i].u && match(p.concat([lands[i]]))) return true; }
  return false;
}
const profs = [{colors:['U'],tap:'never',snow:false},{colors:['U','R'],tap:'never',snow:false},{colors:['U','R'],tap:'always',snow:false},{colors:['R'],tap:'never',snow:true},{colors:['C'],tap:'never',snow:false},{colors:[],tap:'never',snow:false}];
const gr = ctx.groupesSimplifies(profs.map(p => ({...p, isCycleur:false,isTithe:false,isLandGrant:false})));
let nb = 0, diff = 0;
const tir = (k, i = 0, cur = []) => { if (i === profs.length) { if (k === 0) test(cur.slice()); return; } for (let x = 0; x <= Math.min(3, k); x++) { cur.push(x); tir(k - x, i + 1, cur); cur.pop(); } };
let cost, turn;
function test(t) {
  const lands = []; t.forEach((x, i) => { for (let j = 0; j < x; j++) { const c = new Set(profs[i].colors); if (profs[i].snow) c.add('S'); lands.push({ c, u: profs[i].tap === 'never' }); } });
  const need = { W:0,U:0,B:0,R:0,G:0,C:0,S:0,generic:0 }; cost.forEach(s => s === '1' ? need.generic++ : need[s]++);
  const a = ctx.peutPayerSimplifie(gr, t, ctx.preparerBesoins(need), Math.min(lands.length, turn - 1), lands.length);
  const b = brute(lands, cost, turn); nb++; if (a !== b) { diff++; if (diff < 4) console.log('DIFF', cost, turn, t, a, b); }
}
for (cost of [['U'],['U','U'],['U','R'],['1','U'],['S','U'],['C','U','R'],['1','1','R']]) for (turn = 1; turn <= 5; turn++) for (let k = 1; k <= 6; k++) tir(k);
console.log(`Calcul simple vs force brute : ${nb} mains, ${diff} différences`);
// ---------- 3. terrains à 2 manas vs simulation tour par tour (bounce compris) ----------
// Force brute : on essaie toutes les suites de poses (un terrain par tour au plus) ; une bounceland
// renvoie un terrain en jeu (elle-même s'il n'y en a pas d'autre). Au tour T : tous les terrains en jeu
// sont dégagés, plus éventuellement un terrain dégagé (pas une bounceland) posé ce tour.
// City of Traitors : sacrifiée quand on pose un autre terrain avant ce tour (ce tour-ci : engagée en réponse).
// Fastland : dégagée si au plus 2 autres terrains en jeu.
// Urborg / Yavimaya en jeu (avant ou posé ce tour) : chaque terrain en jeu produit aussi {B} / {G}
// (sauf sol lands et bouncelands, qui gardent leurs 2 manas).
const profsM = [
  { colors:['U'], tap:'never' }, { colors:['G'], tap:'never' }, { colors:['U','G'], tap:'always' },
  { colors:['G','U'], mana:['G','U'], tap:'always', bounce:true }, { colors:['C'], mana:['C','C'], tap:'never' },
  { colors:['C'], tap:'never' }, { colors:['C'], mana:['C','C'], tap:'never', city:true },
  { colors:['U'], tap:'maybe', conditions:{ needTypes:[], needLandCount:2 } },
  { colors:['B'], mana:['B'], donne:'B', donneType:'swamp', tap:'never' }, { colors:['G'], mana:['G'], donne:'G', donneType:'forest', tap:'never' },
].map(p => ({ snow:false, isCycleur:false, isTithe:false, isLandGrant:false, conditional:false, conditions:null, landTypes:[], ...p }));
const grM = ctx.groupesSimplifies(profsM);
const multiM = profsM.map(p => !!p.mana);
function bruteSeq(t, cost, T) {
  const cards = []; t.forEach((x, i) => { for (let j = 0; j < x; j++) cards.push(profsM[i]); });
  const unitsG = (p, don) => (p.mana && !p.donne) ? p.mana.map(c => [c]) : [[...p.colors, ...don]];
  const match = us => { const used = us.map(() => false); const go = s => { if (s === cost.length) return true; for (let i = 0; i < us.length; i++) { if (used[i]) continue; if (cost[s] === '1' ? us[i].length > 0 : us[i].includes(cost[s])) { used[i] = true; if (go(s + 1)) return true; used[i] = false; } } return false; }; return go(0); };
  const ok = (jeu, cim) => { const don = jeu.filter(i => cards[i].donne).map(i => cards[i].donne);
    const base = jeu.flatMap(i => unitsG(cards[i], don)); if (match(base)) return true;
    for (let i = 0; i < cards.length; i++) { const c = cards[i]; const deg = c.tap === 'never' || (c.tap === 'maybe' && jeu.length <= c.conditions.needLandCount);
      if (jeu.includes(i) || cim.includes(i) || !deg || c.bounce) continue;
      const don2 = c.donne ? don.concat([c.donne]) : don; const j3 = jeu.concat([i]);
      if (match(j3.flatMap(x => unitsG(cards[x], don2)))) return true; } return false; };
  // jeu = indices en jeu ; cim = City of Traitors sacrifiées ; la main = le reste
  const vus = new Set();
  const go = (tour, jeu, cim) => {
    const cle = tour + '|' + jeu.slice().sort().join(',') + '|' + cim.slice().sort().join(','); if (vus.has(cle)) return false; vus.add(cle);
    if (tour === T) return ok(jeu, cim);
    if (go(tour + 1, jeu, cim)) return true;
    for (let i = 0; i < cards.length; i++) { if (jeu.includes(i) || cim.includes(i)) continue; const j2 = jeu.concat([i]);
      // Les déclencheurs se résolvent dans l'ordre choisi : la bounceland peut renvoyer une City avant son sacrifice
      const options = cards[i].bounce ? j2.map(r => j2.filter(x => x !== r)) : [j2];
      for (const o of options) { const villes = o.filter(x => x !== i && cards[x].city);
        if (go(tour + 1, o.filter(x => !villes.includes(x)), cim.concat(villes))) return true; }
    }
    return false;
  };
  return go(1, [], []);
}
let nbM = 0, diffM = 0;
const specM = profsM.map(p => p.tap === 'maybe');
const BITS = { W: 1, U: 2, B: 4, R: 8, G: 16, C: 32, S: 64, O: 128 };
const payeResteM = (T, jouables) => (tirR, need, B, sansCeTour, enPlus, ajout = '', typesAjout = []) => { const kR = tirR.reduce((s, x) => s + x, 0);
  let bits = 0; for (const c of ajout) bits |= BITS[c];
  if (tirR.some((x, i) => x > 0 && specM[i])) return ctx.verifierCouleurs(tirR, profsM, jouables, need, T, B, sansCeTour, enPlus, bits, typesAjout);
  return ctx.peutPayerSimplifie(grM.map(g => ({ mask: g.mask | bits, degage: g.degage })), tirR, ctx.preparerBesoins(need), Math.min(kR, B), kR, sansCeTour); };
const tirM = (k, i, cur, f) => { if (i === profsM.length) { if (k === 0) f(cur.slice()); return; } for (let x = 0; x <= Math.min(2, k); x++) { cur.push(x); tirM(k - x, i + 1, cur, f); cur.pop(); } };
for (const c of [['U'],['G','U'],['1','1','U'],['1','1','1'],['C','C'],['1','1','1','G'],['U','U','1'],['1','1','1','1','1'],['B'],['B','B'],['B','G','U'],['B','B','1'],['G','G','G']]) for (let T = 1; T <= 5; T++) for (let k = 1; k <= 5; k++) tirM(k, 0, [], t => {
  const need = { W:0,U:0,B:0,R:0,G:0,C:0,S:0,generic:0 }; c.forEach(s => s === '1' ? need.generic++ : need[s]++);
  const kk = t.reduce((s, x) => s + x, 0);
  const a = t.some((x, i) => x > 0 && multiM[i]) ? ctx.payableAvecMulti(t, need, profsM, multiM, T, payeResteM(T, Math.min(kk, T)))
    : payeResteM(T, Math.min(kk, T))(t, need, T - 1, false, 0);
  const b = bruteSeq(t, c, T); nbM++; if (a !== b) { diffM++; if (diffM < 6) console.log('DIFF 2 manas', JSON.stringify(c), 'T' + T, JSON.stringify(t), 'calcul', a, 'simulation', b); }
});
console.log(`Terrains à 2 manas vs simulation : ${nbM} mains, ${diffM} différences`);

// ---------- 4. bouncelands : cas écrits à la main ----------
// Index de profsM : 0 Island, 1 Forest, 2 tapland UG, 3 bounceland GU, 4 Ancient Tomb, 5 Wastes, 6 City of Traitors, 7 fastland U,
// 8 Urborg, 9 Yavimaya
const main = o => { const t = new Array(profsM.length).fill(0); for (const [i, n] of Object.entries(o)) t[i] = n; return t; };
const cas = [
  ['Bounceland seule, T3, {G} : elle se renvoie elle-même', main({3:1}), ['G'], 3, false],
  ['Forest + bounceland, T2, {1}{G} : bounceland engagée en T2', main({1:1,3:1}), ['1','G'], 2, false],
  ['Forest + bounceland, T3, {G}{U}{1} : F, bounce F, rejoue F', main({1:1,3:1}), ['G','U','1'], 3, true],
  ['Forest + bounceland, T3, {G}{U} sans rejouer la Forest', main({1:1,3:1}), ['G','U'], 3, true],
  ['Forest + bounceland, T3, {G}{G} : la bounceland ne donne qu\'un G', main({1:1,3:1}), ['G','G'], 3, true],
  ['Forest + bounceland, T3, {G}{G}{G}', main({1:1,3:1}), ['G','G','G'], 3, false],
  ['Forest + Island + bounceland, T3, {G}{U}{U}', main({0:1,1:1,3:1}), ['G','U','U'], 3, true],
  ['Forest + 2 bouncelands, T4, 4 manas : impossible (3 max)', main({1:1,3:2}), ['1','1','1','1'], 4, false],
  ['Forest + 2 bouncelands, T5, 5 manas : F, B1, F, B2, F', main({1:1,3:2}), ['1','1','1','1','1'], 5, true],
  ['Forest + 2 bouncelands, T5, 6 manas', main({1:1,3:2}), ['1','1','1','1','1','1'], 5, false],
  ['Bounceland + fastland + Forest, T4, 4 manas : fastland dégagée (2 terrains en jeu)', main({1:1,3:1,7:1}), ['1','1','1','1'], 4, true],
  ['2 Forest + Island + fastland, T4, {U}{1}{1}{1}', main({0:1,1:2,7:1}), ['U','1','1','1'], 4, true],
  ['Bounceland + Ancient Tomb, T3, 4 manas : Tomb, bounce Tomb, Tomb', main({3:1,4:1}), ['1','1','1','1'], 3, true],
  ['City of Traitors + 2 Forest, T3, 4 manas : F, City, F en réponse', main({1:2,6:1}), ['1','1','1','1'], 3, true],
  ['2 City of Traitors, T3, 4 manas : City, City (la 1re engagée en réponse)', main({6:2}), ['1','1','1','1'], 3, true],
  ['2 City of Traitors + Forest, T4, 5 manas', main({1:1,6:2}), ['1','1','1','1','1'], 4, true],
  ['2 City of Traitors + Forest, T4, 6 manas', main({1:1,6:2}), ['1','1','1','1','1','1'], 4, false],
  ['Urborg seul, T1, {B}', main({8:1}), ['B'], 1, true],
  ['Urborg seul, T2, {B}{B} : il ne produit qu\'un mana', main({8:1}), ['B','B'], 2, false],
  ['Island + Urborg, T2, {B}{B} : l\'Island produit B', main({0:1,8:1}), ['B','B'], 2, true],
  ['Island + Urborg, T2, {U}{B}', main({0:1,8:1}), ['U','B'], 2, true],
  ['Island + Urborg, T2, {U}{U} : Urborg ne produit pas U', main({0:1,8:1}), ['U','U'], 2, false],
  ['Wastes + Urborg, T2, {B}{B}', main({5:1,8:1}), ['B','B'], 2, true],
  ['Tapland + Urborg, T2, {B}{B} : tapland posée T1, Urborg T2', main({2:1,8:1}), ['B','B'], 2, true],
  ['Island + tapland + Urborg, T2, {B}{B} : tapland posée ce tour, engagée', main({0:1,2:1,8:1}), ['B','B'], 2, true],
  ['Urborg + Yavimaya, T2, {B}{G}', main({8:1,9:1}), ['B','G'], 2, true],
  ['Urborg + Yavimaya, T2, {G}{G} : chacun produit B ou G', main({8:1,9:1}), ['G','G'], 2, true],
  ['Urborg + Island, T1, {B}{U}', main({0:1,8:1}), ['B','U'], 1, false],
  ['Island + Island + Urborg, T2, {B}{B} : Urborg ne doit pas prendre la place utile', main({0:2,8:1}), ['B','B'], 2, true],
  ['Island + Island + Urborg, T3, {U}{U}{B}', main({0:2,8:1}), ['U','U','B'], 3, true],
  ['Ancient Tomb + Urborg, T2, {B}{1}{1}', main({4:1,8:1}), ['B','1','1'], 2, true],
  ['Ancient Tomb + Urborg, T2, {B}{B} : la Tomb garde ses {C}{C} (option {B} non comptée)', main({4:1,8:1}), ['B','B'], 2, false],
];
let casKo = 0;
for (const [nom, t, c, T, attendu] of cas) {
  const need = { W:0,U:0,B:0,R:0,G:0,C:0,S:0,generic:0 }; c.forEach(x => x === '1' ? need.generic++ : need[x]++);
  const kk = t.reduce((s, x) => s + x, 0);
  const calc = t.some((x, i) => x > 0 && multiM[i]) ? ctx.payableAvecMulti(t, need, profsM, multiM, T, payeResteM(T, Math.min(kk, T)))
    : payeResteM(T, Math.min(kk, T))(t, need, T - 1, false, 0);
  const sim = bruteSeq(t, c, T);
  const ok = calc === attendu && sim === attendu; if (!ok) casKo++;
  console.log(`${ok ? '  ok ' : '  KO '} ${nom} → attendu ${attendu}, calcul ${calc}, simulation ${sim}`);
}
console.log(`Cas écrits à la main : ${cas.length - casKo}/${cas.length} OK`);
diff += casKo;
diff += diffM;

if (viol > 0 || diff > 0) { console.log('\n❌ ÉCHEC'); process.exit(1); } else console.log('\n✅ Tous les tests passent');
