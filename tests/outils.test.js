// Usage : node tests/outils.test.js   (depuis le dossier du site, ~10 s)
// Vérifie les calculs exacts de hypergeometrique.html et sphinx.html contre des valeurs connues
// et des simulations au hasard (écart toléré : 4 écarts-types de la simulation).
const fs = require('fs');
const path = require('path');

function charger(fichier, noms) {
  const src = fs.readFileSync(path.join(__dirname, '..', fichier), 'utf8');
  const extract = name => {
    const i = src.search(new RegExp('function ' + name + '\\s*\\('));
    if (i < 0) throw new Error(fichier + ' : fonction ' + name + ' introuvable');
    let d = 0;
    for (let p = src.indexOf('{', i); p < src.length; p++) {
      if (src[p] === '{') d++; else if (src[p] === '}') { d--; if (d === 0) return src.slice(i, p + 1); }
    }
  };
  return new Function(noms.map(extract).join('\n') + `\nreturn { ${noms.join(', ')} };`)();
}

let echecs = 0;
function verifier(nom, ok, detail) {
  console.log(`${ok ? '✓' : '✗'} ${nom}${detail ? ' — ' + detail : ''}`);
  if (!ok) echecs++;
}
const proche = (a, b, tol) => Math.abs(a - b) <= tol;

// Générateur reproductible (mulberry32)
function hasard(graine) {
  return () => { graine |= 0; graine = graine + 0x6D2B79F5 | 0; let t = Math.imul(graine ^ graine >>> 15, 1 | graine); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function melanger(t, rnd) { for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; } return t; }

// ---------- Hypergéométrique ----------
const H = charger('hypergeometrique.html', ['combinaison', 'probaMultivariee']);

// Valeur connue : P(exactement 1 as dans 5 cartes d'un jeu de 52) = C(4,1)·C(48,4)/C(52,5) = 0,299474
let r = H.probaMultivariee(52, 5, [{ nom: 'As', quantite: 4, min: 1, max: 1 }]);
verifier('hypergéo : 1 as parmi 5 cartes', proche(r.probaContraintes, 0.2994736, 1e-6), (r.probaContraintes * 100).toFixed(4) + ' %');
verifier('hypergéo : la somme de tous les tirages vaut 1', proche(r.probaTotale, 1, 1e-9));

// Aucune contrainte → 100 % ; contrainte impossible → 0 %
r = H.probaMultivariee(99, 7, [{ quantite: 41, min: 0, max: 7 }]);
verifier('hypergéo : sans contrainte = 100 %', proche(r.probaContraintes, 1, 1e-9));
r = H.probaMultivariee(99, 7, [{ quantite: 3, min: 4, max: 7 }]);
verifier('hypergéo : min > quantité = 0 %', r.probaContraintes === 0);

// Plusieurs catégories contre une simulation
const cats = [{ quantite: 38, min: 2, max: 4 }, { quantite: 25, min: 1, max: 7 }, { quantite: 10, min: 0, max: 1 }];
r = H.probaMultivariee(99, 7, cats);
{
  const rnd = hasard(42), essais = 200000;
  const paquet = [];
  cats.forEach((c, i) => { for (let k = 0; k < c.quantite; k++) paquet.push(i); });
  while (paquet.length < 99) paquet.push(-1);
  let ok = 0;
  for (let e = 0; e < essais; e++) {
    melanger(paquet, rnd);
    const n = cats.map(() => 0);
    for (let k = 0; k < 7; k++) if (paquet[k] >= 0) n[paquet[k]]++;
    if (cats.every((c, i) => n[i] >= c.min && n[i] <= c.max)) ok++;
  }
  const p = ok / essais, sigma = Math.sqrt(p * (1 - p) / essais);
  verifier('hypergéo : 3 catégories = simulation', proche(r.probaContraintes, p, 4 * sigma), `exact ${(r.probaContraintes * 100).toFixed(2)} %, simulé ${(p * 100).toFixed(2)} %`);
}

// ---------- Sphinx's Approach ----------
const S = charger('sphinx.html', ['combinaison', 'calculSphinx']);

// Simulation de la même règle : défausser 2 Sphinx de la main, piocher 4 (ou le reste si moins de 4).
function simulerSphinx(s, w, a, sMain, essais, rnd) {
  let gagne = 0, vide = 0, restantes = 0;
  for (let e = 0; e < essais; e++) {
    const bib = melanger([...Array(s).fill('s'), ...Array(w).fill('w'), ...Array(a).fill('a')], rnd);
    let main = sMain, manque = w, pos = 0, gagnee = false;
    // Jusqu'aux wincons
    while (manque > 0 && main >= 2 && pos < bib.length) {
      main -= 2;
      const fin = Math.min(pos + 4, bib.length);
      for (; pos < fin; pos++) { if (bib[pos] === 's') main++; else if (bib[pos] === 'w') manque--; }
    }
    if (manque === 0) { gagne++; gagnee = true; restantes += bib.length - pos; }
    // Vider le deck : on recommence et on cycle tant qu'il reste au moins 4 cartes
    main = sMain; pos = 0;
    while (bib.length - pos >= 4 && main >= 2) {
      main -= 2;
      for (const fin = pos + 4; pos < fin; pos++) if (bib[pos] === 's') main++;
    }
    if (bib.length - pos < 4) vide++;
    void gagnee;
  }
  return { probaWin: gagne / essais, probaDeck: vide / essais, restantesMoy: gagne ? restantes / gagne : 0 };
}

for (const [s, w, a, sMain] of [[47, 3, 37, 2], [20, 3, 60, 4], [10, 2, 30, 2], [5, 1, 4, 3]]) {
  const exact = S.calculSphinx(s, w, a, sMain);
  const sim = simulerSphinx(s, w, a, sMain, 60000, hasard(s * 1000 + a));
  const sigW = Math.sqrt(sim.probaWin * (1 - sim.probaWin) / 60000) + 1e-4;
  const sigD = Math.sqrt(sim.probaDeck * (1 - sim.probaDeck) / 60000) + 1e-4;
  const moyExact = exact.probaWin > 0 ? exact.cartesRestantes / exact.probaWin : 0;
  verifier(`sphinx (${s} S, ${w} W, ${a} autres, ${sMain} en main) : wincons`, proche(exact.probaWin, sim.probaWin, 4 * sigW), `exact ${(exact.probaWin * 100).toFixed(2)} %, simulé ${(sim.probaWin * 100).toFixed(2)} %`);
  verifier(`sphinx (${s} S, ${w} W, ${a} autres, ${sMain} en main) : vider le deck`, proche(exact.probaDeck, sim.probaDeck, 4 * sigD), `exact ${(exact.probaDeck * 100).toFixed(2)} %, simulé ${(sim.probaDeck * 100).toFixed(2)} %`);
  verifier(`sphinx (${s} S, ${w} W, ${a} autres, ${sMain} en main) : cartes restantes`, proche(moyExact, sim.restantesMoy, 0.3), `exact ${moyExact.toFixed(2)}, simulé ${sim.restantesMoy.toFixed(2)}`);
}

console.log(echecs ? `\n❌ ${echecs} test(s) en échec` : '\n✅ Tous les tests passent');
process.exit(echecs ? 1 : 0);
