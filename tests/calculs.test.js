const fs = require('fs');
// Usage : node tests/calculs.test.js   (depuis le dossier du site)
// Vérifie : borne basse ≤ profond ≤ borne haute, et calcul simple = force brute.
const path = require('path');
const src = ['analyseur-calculs.js', 'analyseur-deck.js', 'analyseur-ui.js']
  .map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8')).join('\n');
function extract(name) {
  const i = src.search(new RegExp('function ' + name + '\\s*\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0;
  for (let p = src.indexOf('{', i); p < src.length; p++) {
    if (src[p] === '{') d++; else if (src[p] === '}') { d--; if (d === 0) return src.slice(i, p + 1); }
  }
}
const noms = ['combinaison','genererVariantesCout','calculerProbabiliteCout','distributionTerrainsAuTour','distributionTerrainsAuTourBrute','probaCouleursPourK','groupesSimplifies','preparerBesoins','hallOk','peutPayerSimplifie','verifierCouleurs','payableAvecMulti','cleBesoins','dispoRechercheMain','masqueRecherche','ciblesRecherche','estCibleDe'];
const bit = src.match(/const BIT_COULEUR = \{[^}]*\};/)[0];
const ctx = new Function(`
  let landProfiles=null, deckStats=null, calculMode='simplifie', mulliganVersion=0;
  let cacheProbaCouleurs=new Map(), cacheCalculProba=new Map(), cacheDistMulligan=new Map(), cacheDistBrute=new Map();
  ${bit}
  ${src.match(/const SEUIL_CIBLES = \d+;/)[0]}
  ${noms.map(extract).join('\n')}
  return { calculerProbabiliteCout, peutPayerSimplifie, groupesSimplifies, preparerBesoins, payableAvecMulti, verifierCouleurs,
    setDeck(lp, N){ landProfiles=lp; deckStats={ totalCartes:N, mulliganData:null };
      cacheProbaCouleurs=new Map(); cacheCalculProba=new Map(); cacheDistMulligan=new Map(); cacheDistBrute=new Map(); } };`)();

// ---------- profils réalistes (comme detecterProfilTerrain) ----------
const L = (nom, qty, colors, tap = 'never', extra = {}) => ({ nom, qty, colors, tap, conditional: false, conditions: null, snow: false, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [], ...extra });
const UR = ['U','R'], URG = ['U','R','G'];
const decks = {
  'Ral (UR)': { N: 99, terrains: [
    L('Island', 8, ['U'], 'never', { landTypes: ['island','basic'] }), L('Mountain', 1, ['R'], 'never', { landTypes: ['mountain','basic'] }),
    L('Fetchs', 5, UR),
    L('Slowland UR', 1, UR, 'maybe', { conditions: { needTypes: [], needLandCount: null, needLandMin: 2 } }),
    L('Den of the Bugbear', 1, ['R'], 'maybe', { conditions: { needTypes: [], needLandCount: 1 } }),
    L('Starting Town', 1, ['W','U','B','R','G'], 'maybe', { conditions: { needTurnMax: 3 } }),
    L('Fortress UR', 1, ['C','U','R'], 'never', { conditional: true, conditions: { baseColors: ['C'], condColors: { U: { need: ['basic'], ceTour: true }, R: { need: ['basic'], ceTour: true } } } }),
    L('Nimbus Maze UR', 1, ['C','U','R'], 'never', { conditional: true, conditions: { baseColors: ['C'], condColors: { U: { need: ['mountain'] }, R: { need: ['island'] } } } }), L('Volcanic Island', 1, UR, 'never', { landTypes: ['island','mountain'] }),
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
    L('Mystic Sanctuary', 1, ['U'], 'maybe', { landTypes: ['island'], conditions: { needTypes: [], needLandCount: null, needTypeCount: { type: 'island', n: 3 } } }),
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

// ---------- 5. nouvelles conditions de terrains : cas écrits à la main ----------
const profsN = [
  L('Island', 1, ['U'], 'never', { landTypes: ['island','basic'] }),                                         // 0
  L('Plains', 1, ['W'], 'never', { landTypes: ['plains','basic'] }),                                         // 1
  L('Tapland UW', 1, ['U','W'], 'always'),                                                                   // 2
  L('Deserted Beach', 1, ['U','W'], 'maybe', { conditions: { needTypes: [], needLandCount: null, needLandMin: 2 } }), // 3
  L('Mystic Sanctuary', 1, ['U'], 'maybe', { landTypes: ['island'], conditions: { needTypes: [], needLandCount: null, needTypeCount: { type: 'island', n: 3 } } }), // 4
  L('Île engagée', 1, ['U'], 'always', { landTypes: ['island'] }),                                          // 5
  L('Hall of Storm Giants', 1, ['U'], 'maybe', { conditions: { needTypes: [], needLandCount: 1 } }),         // 6
  L('Nimbus Maze', 1, ['C','W','U'], 'never', { conditional: true, conditions: { baseColors: ['C'], condColors: { W: { need: ['island'] }, U: { need: ['plains'] } } } }), // 7
  L('Dark Fortress', 1, ['C','B','R'], 'never', { conditional: true, conditions: { baseColors: ['C'], condColors: { B: { need: ['basic'], ceTour: true }, R: { need: ['basic'], ceTour: true } } } }), // 8
  L('Swamp', 1, ['B'], 'never', { landTypes: ['swamp','basic'] }),                                           // 9
  L('Starting Town', 1, ['W','U','B','R','G'], 'maybe', { conditions: { needTurnMax: 3 } }),                 // 10
  L('Terrain incolore', 1, ['C']),                                                                           // 11
];
const mainN = o => { const t = new Array(profsN.length).fill(0); for (const [i, n] of Object.entries(o)) t[i] = n; return t; };
const casN = [
  ['Slowland + tapland, T2, {W}{U} : slowland engagée (1 seul autre terrain)', mainN({2:1,3:1}), ['W','U'], 2, false],
  ['Slowland + 2 taplands, T3, {W}{U}{U} : slowland dégagée (2 autres terrains)', mainN({2:2,3:1}), ['W','U','U'], 3, true],
  ['Mystic Sanctuary + 3 Îles engagées, T4, 4 manas : dégagé', mainN({4:1,5:3}), ['1','1','1','1'], 4, true],
  ['Mystic Sanctuary + 2 Îles engagées + tapland, T4, 4 manas : engagé', mainN({2:1,4:1,5:2}), ['1','1','1','1'], 4, false],
  ['Hall + tapland, T2, {U}{U} : Hall dégagé (1 autre terrain)', mainN({2:1,6:1}), ['U','U'], 2, true],
  ['Hall + 2 taplands, T3, 3 manas : Hall engagé (2 autres terrains)', mainN({2:2,6:1}), ['1','1','1'], 3, false],
  ['Nimbus Maze seul, T1, {C}', mainN({7:1}), ['C'], 1, true],
  ['Nimbus Maze seul, T1, {W} : pas d\'Île', mainN({7:1}), ['W'], 1, false],
  ['Nimbus Maze + Island, T2, {W}{U}', mainN({0:1,7:1}), ['W','U'], 2, true],
  ['Nimbus Maze + Plains, T2, {W}{W} : W demande une Île', mainN({1:1,7:1}), ['W','W'], 2, false],
  ['Nimbus Maze + Plains, T2, {U}{W}', mainN({1:1,7:1}), ['U','W'], 2, true],
  ['Dark Fortress seule, T1, {B} : arrivée ce tour', mainN({8:1}), ['B'], 1, true],
  ['Dark Fortress + tapland, T2, {B}{1} : Fortress posée ce tour', mainN({2:1,8:1}), ['B','1'], 2, true],
  ['Dark Fortress + tapland, T3, {B}{1} : posée avant, pas de terrain de base', mainN({2:1,8:1}), ['B','1'], 3, false],
  ['Dark Fortress + Swamp, T3, {B}{B} : terrain de base en jeu', mainN({8:1,9:1}), ['B','B'], 3, true],
  ['Dark Fortress + incolore, T2, {B}{B}', mainN({8:1,11:1}), ['B','B'], 2, false],
  ['Starting Town + tapland, T2, {W}{U} : dégagé au tour 2', mainN({2:1,10:1}), ['W','U'], 2, true],
  ['Starting Town + 3 taplands, T4, 4 manas : engagé au tour 4', mainN({2:3,10:1}), ['1','1','1','1'], 4, false],
];
let casNKo = 0;
for (const [nom, t, c, T, attendu] of casN) {
  const need = { W:0,U:0,B:0,R:0,G:0,C:0,S:0,generic:0 }; c.forEach(x => x === '1' ? need.generic++ : need[x]++);
  const kk = t.reduce((s, x) => s + x, 0);
  const calc = ctx.verifierCouleurs(t, profsN, Math.min(kk, T), need, T);
  const ok = calc === attendu; if (!ok) casNKo++;
  console.log(`${ok ? '  ok ' : '  KO '} ${nom} → attendu ${attendu}, calcul ${calc}`);
}
console.log(`Nouvelles conditions de terrains : ${casN.length - casNKo}/${casN.length} OK`);
diff += casNKo;

// ---------- 6. lecture des cartes (detecterProfilTerrain) sur le texte Scryfall ----------
const det = new Function(`${src.match(/const CYCLEURS_LOTR = \[[\s\S]*?\];/)[0]}
  ${['normaliserNom','estCycleurLotr','extractNeedTypes','detecterProfilTerrain'].map(extract).join('\n')}
  return { detecterProfilTerrain, normaliserNom };`)();
const cartes = [
  [{"name":"Deserted Beach","type_line":"Land","oracle_text":"This land enters tapped unless you control two or more other lands.\n{T}: Add {W} or {U}.","produced_mana":["U","W"]}, { tap: 'maybe', needLandMin: 2 }],
  [{"name":"Mystic Sanctuary","type_line":"Land — Island","oracle_text":"({T}: Add {U}.)\nThis land enters tapped unless you control three or more other Islands.\nWhen this land enters untapped, you may put target instant or sorcery card from your graveyard on top of your library.","produced_mana":["U"]}, { tap: 'maybe', needTypeCount: { type: 'island', n: 3 } }],
  [{"name":"Nimbus Maze","type_line":"Land","oracle_text":"{T}: Add {C}.\n{T}: Add {W}. Activate only if you control an Island.\n{T}: Add {U}. Activate only if you control a Plains.","produced_mana":["C","U","W"]}, { tap: 'never', baseColors: ['C'], condColors: { W: { need: ['island'] }, U: { need: ['plains'] } } }],
  [{"name":"Dark Fortress","type_line":"Land","oracle_text":"{T}: Add {C}.\n{T}: Add {B} or {R}. Activate only if this land entered this turn or if you control a basic land.","produced_mana":["B","C","R"]}, { tap: 'never', baseColors: ['C'], condColors: { B: { need: ['basic'], ceTour: true }, R: { need: ['basic'], ceTour: true } } }],
  [{"name":"Nykthos, Shrine to Nyx","type_line":"Legendary Land","oracle_text":"{T}: Add {C}.\n{2}, {T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color. (Your devotion to a color is the number of mana symbols of that color in the mana costs of permanents you control.)","produced_mana":["B","C","G","R","U","W"]}, { tap: 'never', colors: ['C'] }],
  [{"name":"Lazotep Quarry","type_line":"Land — Desert","oracle_text":"{T}: Add {C}.\n{T}, Sacrifice a creature: Add one mana of any color.\n{X}{2}, {T}, Sacrifice a Desert: Exile target creature card with mana value X from your graveyard. Create a token that's a copy of it, except it's a 4/4 black Zombie. Activate only as a sorcery.","produced_mana":["B","C","G","R","U","W"]}, { tap: 'never', colors: ['C'] }],
  [{"name":"Phyrexian Tower","type_line":"Legendary Land","oracle_text":"{T}: Add {C}.\n{T}, Sacrifice a creature: Add {B}{B}.","produced_mana":["B","C"]}, { tap: 'never', colors: ['C'] }],
  [{"name":"Hall of Storm Giants","type_line":"Land","oracle_text":"If you control two or more other lands, this land enters tapped.\n{T}: Add {U}.\n{5}{U}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It's still a land. (Whenever it becomes the target of a spell or ability an opponent controls, counter it unless that player pays {3}.)","produced_mana":["U"]}, { tap: 'maybe', colors: ['U'], needLandCount: 1 }],
  [{"name":"Starting Town","type_line":"Land — Town","oracle_text":"This land enters tapped unless it's your first, second, or third turn of the game.\n{T}: Add {C}.\n{T}, Pay 1 life: Add one mana of any color.","produced_mana":["B","C","G","R","U","W"]}, { tap: 'maybe', needTurnMax: 3 }],
  [{"name":"Floodfarm Verge","type_line":"Land","oracle_text":"{T}: Add {W}.\n{T}: Add {U}. Activate only if you control a Plains or an Island.","produced_mana":["U","W"]}, { tap: 'never', baseColors: ['W'], condColors: { U: { need: ['plains','island'] } } }],
  [{"name":"Blackcleave Cliffs","type_line":"Land","oracle_text":"This land enters tapped unless you control two or fewer other lands.\n{T}: Add {B} or {R}.","produced_mana":["B","R"]}, { tap: 'maybe', needLandCount: 2 }],
  [{"name":"Glacial Fortress","type_line":"Land","oracle_text":"This land enters tapped unless you control a Plains or an Island.\n{T}: Add {W} or {U}.","produced_mana":["U","W"]}, { tap: 'maybe', needTypes: ['plains','island'] }],
  [{"name":"Talon Gates of Madara","type_line":"Land — Gate","oracle_text":"When this land enters, up to one target creature phases out.\n{T}: Add {C}.\n{1}, {T}: Add one mana of any color.\n{4}: Put this card from your hand onto the battlefield.","produced_mana":["B","C","G","R","U","W"]}, { tap: 'never', colors: ['C'] }],
];
let detKo = 0;
for (const [card, attendu] of cartes) {
  const p = det.detecterProfilTerrain({ ...card, oracle_text: card.oracle_text }, ['W','U','B','R'], det.normaliserNom(card.name));
  const vu = { tap: p.tap, colors: p.colors, ...(p.conditions || {}) };
  const ko = Object.entries(attendu).filter(([k, v]) => JSON.stringify(vu[k]) !== JSON.stringify(v));
  if (ko.length) detKo++;
  console.log(`${ko.length ? '  KO ' : '  ok '} ${card.name}${ko.length ? ' → ' + ko.map(([k, v]) => `${k} attendu ${JSON.stringify(v)}, lu ${JSON.stringify(vu[k])}`).join(' ; ') : ''}`);
}
console.log(`Lecture des cartes : ${cartes.length - detKo}/${cartes.length} OK`);
diff += detKo;

// ---------- 7. fetchlands, cycleurs : ce qu'ils cherchent, cibles restant dans la bibliothèque ----------
const det2 = new Function(`${src.match(/const CYCLEURS_LOTR = \[[\s\S]*?\];/)[0]}
  ${['normaliserNom','estCycleurLotr','extractNeedTypes','lireRecherche','detecterProfilTerrain'].map(extract).join('\n')}
  return { detecterProfilTerrain, normaliserNom };`)();
const fetchs = [
  [{"name":"Arid Mesa","type_line":"Land","oracle_text":"{T}, Pay 1 life, Sacrifice this land: Search your library for a Mountain or Plains card, put it onto the battlefield, then shuffle.","produced_mana":[]}, { tap: 'never', recherche: { types: ['mountain','plains'], basic: false, pose: 'cible' } }],
  [{"name":"Prismatic Vista","type_line":"Land","oracle_text":"{T}, Pay 1 life, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield, then shuffle.","produced_mana":[]}, { tap: 'never', recherche: { types: null, basic: true, pose: 'cible' } }],
  [{"name":"Evolving Wilds","type_line":"Land","oracle_text":"{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.","produced_mana":[]}, { tap: 'always', recherche: { types: null, basic: true, pose: 'engage' } }],
  [{"name":"Fabled Passage","type_line":"Land","oracle_text":"{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Then if you control four or more lands, untap that land.","produced_mana":[]}, { tap: 'maybe', needLandMin: 3, recherche: { types: null, basic: true, pose: 'fabled' } }],
  [{"name":"Flood Plain","type_line":"Land","oracle_text":"This land enters tapped.\n{T}, Sacrifice this land: Search your library for a basic Plains or Island card, put it onto the battlefield, then shuffle.","produced_mana":[]}, { tap: 'always', recherche: { types: ['plains','island'], basic: true, pose: 'cible' } }],
  [{"name":"Lórien Revealed","type_line":"Sorcery","oracle_text":"Draw three cards.\nIslandcycling {1} ({1}, Discard this card: Search your library for an Island card, reveal it, put it into your hand, then shuffle.)","produced_mana":[]}, { recherche: { types: ['island'], basic: false, pose: 'main' } }],
  [{"name":"Tithe","type_line":"Instant","oracle_text":"Search your library for a Plains card. If target opponent controls more lands than you, you may search your library for an additional Plains card. Reveal those cards, put them into your hand, then shuffle.","produced_mana":[]}, { recherche: { types: ['plains'], basic: false, pose: 'main' } }],
  [{"name":"Land Grant","type_line":"Sorcery","oracle_text":"If you have no land cards in hand, you may reveal your hand rather than pay this spell's mana cost.\nSearch your library for a Forest card, reveal that card, and put it into your hand. Then shuffle.","produced_mana":[]}, { recherche: { types: ['forest'], basic: false, pose: 'main' } }],
];
let fetchKo = 0;
for (const [card, attendu] of fetchs) {
  const p = det2.detecterProfilTerrain(card, ['W','U','B','R'], det2.normaliserNom(card.name));
  const vu = { tap: p.tap, recherche: p.recherche, ...(p.conditions || {}) };
  const ko = Object.entries(attendu).filter(([k, v]) => JSON.stringify(vu[k]) !== JSON.stringify(v));
  if (ko.length) fetchKo++;
  console.log(`${ko.length ? '  KO ' : '  ok '} ${card.name}${ko.length ? ' → ' + ko.map(([k, v]) => `${k} attendu ${JSON.stringify(v)}, lu ${JSON.stringify(vu[k])}`).join(' ; ') : ''}`);
}
console.log(`Lecture des fetchs : ${fetchs.length - fetchKo}/${fetchs.length} OK`);
diff += fetchKo;

// Petit deck (14 cartes, toutes différentes) : profond comparé à une force brute sur toutes les mains.
// Flooded Strand (Plains ou Island) : U dégagé seulement par l'Island de base (Tundra engagée) ;
// Prismatic Vista (terrain de base) : une seule Island. Une couleur à au moins SEUIL_CIBLES cibles est
// supposée toujours disponible (même règle dans la force brute) ; deux fetchs ne se disputent pas une cible.
const SEUIL = +src.match(/const SEUIL_CIBLES = (\d+);/)[1];
const fdeck = [
  L('Island', 1, ['U'], 'never', { landTypes: ['island','basic'] }),
  L('Plains A', 1, ['W'], 'never', { landTypes: ['plains','basic'] }),
  L('Plains B', 1, ['W'], 'never', { landTypes: ['plains','basic'] }),
  L('Tundra engagée', 1, ['W','U'], 'always', { landTypes: ['plains','island'] }),
  L('Wastes-like', 1, ['C']),
  L('Flooded Strand', 1, ['W','U'], 'never', { recherche: { types: ['plains','island'], basic: false, pose: 'cible' } }),
  L('Prismatic Vista', 1, ['W','U'], 'never', { recherche: { types: null, basic: true, pose: 'cible' } }),
  L('Fabled Passage', 1, ['W','U'], 'maybe', { conditions: { needTypes: [], needLandCount: null, needLandMin: 3 }, recherche: { types: null, basic: true, pose: 'fabled' } }),
];
const FN = 15;
const estCible = (r, q) => (!r.basic || q.landTypes.includes('basic')) && (!r.types || r.types.some(t => q.landTypes.includes(t)));
function sources(main, T) {
  // couleurs (avant ce tour / posé ce tour) de chaque terrain de la main
  return main.map(t => {
    if (!t.recherche) return { avant: t.colors, ceTour: t.tap === 'never' ? t.colors : [], cond: null };
    const cibles = fdeck.filter(q => !q.recherche && estCible(t.recherche, q));
    const dispo = degage => {
      const cs = cibles.filter(q => !degage || q.tap === 'never');
      const res = new Set();
      ['W','U','C'].forEach(c => {
        const avec = cs.filter(q => q.colors.includes(c));
        if (avec.length >= SEUIL || avec.some(q => !main.includes(q))) res.add(c);
      });
      return [...res];
    };
    if (t.recherche.pose === 'fabled') return { avant: dispo(false), ceTour: dispo(false), cond: 'fabled' };
    return { avant: dispo(false), ceTour: dispo(true), cond: null };
  });
}
function payable(srcs, cost) {
  // affectation exacte des symboles aux sources (1 mana chacune)
  const syms = cost.slice().sort((a, b) => (a === '1') - (b === '1'));
  const pris = new Array(srcs.length).fill(false);
  const rec = i => {
    if (i === syms.length) return true;
    for (let j = 0; j < srcs.length; j++) {
      if (pris[j] || srcs[j].length === 0 || (syms[i] !== '1' && !srcs[j].includes(syms[i]))) continue;
      pris[j] = true; if (rec(i + 1)) return true; pris[j] = false;
    }
    return false;
  };
  return rec(0);
}
function bruteFetch(cost, T) {
  const cartes = [...fdeck, ...Array(FN - fdeck.length).fill(null)];
  const n = 7 + T - 1;
  let ok = 0, tot = 0;
  const choix = [];
  const rec = (i, reste) => {
    if (reste === 0) {
      tot++;
      const main = choix.map(j => cartes[j]).filter(Boolean);
      const src = sources(main, T);
      const k = main.length, A = Math.min(k, T - 1);
      let bon = false;
      // A terrains posés avant (sous-ensemble), plus éventuellement un posé ce tour
      const sub = (d, pris) => {
        if (bon) return;
        if (pris.length === A) {
          const avant = pris.map(x => src[x].avant);
          if (payable(avant, cost)) { bon = true; return; }
          for (let x = 0; x < k; x++) {
            if (pris.includes(x)) continue;
            if (src[x].cond === 'fabled' && A < 3) continue;
            if (src[x].ceTour.length && payable([...avant, src[x].ceTour], cost)) { bon = true; return; }
          }
          return;
        }
        for (let x = d; x < k; x++) sub(x + 1, [...pris, x]);
      };
      sub(0, []);
      if (bon) ok++;
      return;
    }
    for (let j = i; j <= cartes.length - reste; j++) { choix.push(j); rec(j + 1, reste - 1); choix.pop(); }
  };
  rec(0, n);
  return ok / tot;
}
ctx.setDeck({ terrains: fdeck, totalLand: fdeck.length }, FN);
let fetchDiff = 0, fetchViol = 0;
for (const cost of [['U'], ['U','U'], ['U','W'], ['U','U','W'], ['W','W','U','1'], ['U','U','U'], ['1','1','1','U']]) {
  const lignes = [];
  for (const T of [1, 2, 3, 4]) {
    const [b, pr, h] = ['pessimiste', 'profond', 'optimiste'].map(m => ctx.calculerProbabiliteCout(cost, T, 'play', m).proba);
    const bf = bruteFetch(cost, T);
    if (Math.abs(pr - bf) > 1e-9) fetchDiff++;
    if (b > pr + 1e-9 || pr > h + 1e-9) fetchViol++;
    lignes.push(`T${T} ${(b*100).toFixed(1)}/${(pr*100).toFixed(1)}/${(h*100).toFixed(1)} brute ${(bf*100).toFixed(1)}`);
  }
  console.log(`  ${JSON.stringify(cost).padEnd(22)} ${lignes.join('  ')}`);
}
console.log(`Fetchs, cibles dans la bibliothèque : ${fetchDiff} différences avec la force brute, ${fetchViol} violations bas ≤ profond ≤ haut`);
diff += fetchDiff; viol += fetchViol;

if (viol > 0 || diff > 0) { console.log('\n❌ ÉCHEC'); process.exit(1); } else console.log('\n✅ Tous les tests passent');
