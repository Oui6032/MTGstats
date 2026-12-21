// Vérifie les verdicts de top8.html sur des tournois suisses simulés.
// Lancer : node tests/top8.simulation.js
//
// 1. Simule des tournois complets (appariements suisses, bye, résultats en BO3, départages MTR).
// 2. S'arrête avant la dernière ronde et exporte le classement au format GetPaired (testop8/simu-*.csv).
// 3. Pour chaque joueur du haut de tableau : verdict de l'outil pour un ID avec son vrai adversaire,
//    puis vérité terrain : vraie dernière ronde (vrais appariements, OMW recalculé) jouée au hasard
//    + recherche du pire / meilleur scénario.
//
// Le code de calcul est lu directement dans top8.html : c'est bien l'outil qui est testé.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RACINE = path.join(__dirname, '..');
const DOSSIER_CSV = path.join(RACINE, 'testop8');

// ---------- Chargement du code de top8.html ----------
function chargerOutil(marge) {
    const html = fs.readFileSync(path.join(RACINE, 'top8.html'), 'utf8');
    const morceau = (debut, fin) => html.slice(html.indexOf(debut), html.indexOf(fin));
    let code = morceau('        // Découpe une ligne CSV', '        function cleanName(')
             + morceau('        // --- LOGIQUE DE CALCUL ---', '        let currentOutcome');
    const n = (code.match(/omw \* 0\.\d+/g) || []).length;
    if (n !== 1) throw new Error(`marge OMW introuvable dans top8.html (${n} occurrences)`);
    if (marge !== null) code = code.replace(/omw \* 0\.\d+/g, `omw * ${marge}`);
    const ctx = { players: [], myPlayerId: null, opponentId: null };
    vm.createContext(ctx);
    vm.runInContext('var players = [], myPlayerId = null, opponentId = null;\n' + code, ctx);
    return ctx;
}

// ---------- Hasard reproductible ----------
function rng(graine) {
    let a = graine >>> 0;
    return () => {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// ---------- Tournoi suisse ----------
// Un match : { a, b, ga, gb, gd } (b = null pour un bye). Points de match : victoire 3, nul 1.
const ISSUES = [[2, 0, 0], [2, 1, 0], [1, 2, 0], [0, 2, 0], [1, 1, 0]]; // jeux gagnés a, b, nuls

function tirerIssue(r, fa, fb) {
    const u = r();
    if (u < 0.05) return [1, 1, 0];                         // match nul (temps)
    const pa = 1 / (1 + Math.exp(-(fa - fb)));              // proba que a gagne un jeu
    const jeu = () => r() < pa;
    let ga = 0, gb = 0;
    while (ga < 2 && gb < 2) jeu() ? ga++ : gb++;
    return [ga, gb, 0];
}

function standings(joueurs, rondes) {
    const st = joueurs.map(j => ({ id: j.id, nom: j.nom, mp: 0, gp: 0, games: 0, rondes: 0, v: 0, d: 0, n: 0, adv: [] }));
    for (const ronde of rondes) for (const m of ronde) {
        const A = st[m.a];
        if (m.b === null) { A.mp += 3; A.v++; A.gp += 6; A.games += 2; A.rondes++; continue; }
        const B = st[m.b];
        const [ga, gb, gd] = [m.ga, m.gb, m.gd];
        A.rondes++; B.rondes++; A.adv.push(m.b); B.adv.push(m.a);
        A.gp += 3 * ga + gd; B.gp += 3 * gb + gd; A.games += ga + gb + gd; B.games += ga + gb + gd;
        if (m.id) { A.mp += 1; B.mp += 1; A.n++; B.n++; }
        else if (ga > gb) { A.mp += 3; A.v++; B.d++; }
        else if (gb > ga) { B.mp += 3; B.v++; A.d++; }
        else { A.mp += 1; B.mp += 1; A.n++; B.n++; }
    }
    const mwp = s => Math.max(1 / 3, s.rondes ? s.mp / (3 * s.rondes) : 0);
    const gwp = s => Math.max(1 / 3, s.games ? s.gp / (3 * s.games) : 1 / 3);
    const moy = (l, f) => l.length ? l.reduce((x, i) => x + f(st[i]), 0) / l.length : 1 / 3;
    st.forEach(s => { s.mwp = mwp(s); s.gwp = gwp(s); });
    st.forEach(s => { s.omw = moy(s.adv, x => x.mwp); s.ogw = moy(s.adv, x => x.gwp); });
    return st;
}

const trier = (a, b) => b.mp - a.mp || b.omw - a.omw || b.gwp - a.gwp || b.ogw - a.ogw || a.nom.localeCompare(b.nom);

// Appariements sans revanche, bye au dernier qui n'en a pas eu.
// Rondes normales : par points, au hasard à points égaux. Dernière ronde : dans l'ordre exact du classement
// (départages compris), en partant du 1er, chacun prenant le suivant qu'il n'a pas encore affronté.
function apparier(st, dejaJoue, byes, r, parClassement) {
    const ordre = parClassement
        ? st.slice().sort(trier).map(s => s.id)
        : st.slice().map(s => ({ s, h: r() })).sort((x, y) => y.s.mp - x.s.mp || x.h - y.h).map(x => x.s.id);
    let bye = null;
    if (ordre.length % 2) {
        for (let i = ordre.length - 1; i >= 0; i--) if (!byes.has(ordre[i])) { bye = ordre[i]; break; }
        if (bye === null) bye = ordre[ordre.length - 1];
        ordre.splice(ordre.indexOf(bye), 1);
    }
    const joue = (a, b) => dejaJoue.has(a + '-' + b);
    let essais = 0;
    function dfs(reste) {
        if (!reste.length) return [];
        if (++essais > 200000) return null;
        const [a, ...autres] = reste;
        for (let k = 0; k < autres.length; k++) {
            if (joue(a, autres[k])) continue;
            const suite = dfs(autres.filter((_, i) => i !== k));
            if (suite) return [[a, autres[k]], ...suite];
        }
        return null;
    }
    let paires = dfs(ordre);
    if (!paires) { paires = []; for (let i = 0; i < ordre.length; i += 2) paires.push([ordre[i], ordre[i + 1]]); }
    return { paires, bye };
}

function nbRondes(n) { return n <= 16 ? 5 : n <= 32 ? 5 : n <= 64 ? 6 : n <= 128 ? 7 : 8; }

function simulerTournoi(n, graine) {
    const r = rng(graine);
    const prenoms = ['Alex', 'Sam', 'Lou', 'Max', 'Noa', 'Eli', 'Tom', 'Léa', 'Jul', 'Zoé', 'Hugo', 'Inès', 'Paul', 'Lina', 'Yan', 'Emma'];
    const joueurs = Array.from({ length: n }, (_, i) => ({ id: i, nom: `${prenoms[i % 16]} ${String(i + 1).padStart(3, '0')}`, force: (r() + r() + r() - 1.5) * 1.2 }));
    const R = nbRondes(n);
    const rondes = [], dejaJoue = new Set(), byes = new Set();
    let derniere = null;
    for (let k = 1; k <= R; k++) {
        const st = standings(joueurs, rondes);
        const { paires, bye } = apparier(st, dejaJoue, byes, r, k === R);
        if (k === R) { derniere = { paires, bye }; break; }
        const ronde = paires.map(([a, b]) => { const [ga, gb, gd] = tirerIssue(r, joueurs[a].force, joueurs[b].force); return { a, b, ga, gb, gd }; });
        if (bye !== null) { ronde.push({ a: bye, b: null }); byes.add(bye); }
        paires.forEach(([a, b]) => { dejaJoue.add(a + '-' + b); dejaJoue.add(b + '-' + a); });
        rondes.push(ronde);
    }
    return { joueurs, rondes, derniere, R, r, dejaJoue };
}

function exporterCSV(nomFichier, titre, joueurs, rondes) {
    const st = standings(joueurs, rondes).sort(trier);
    const pc = x => (x * 100).toFixed(2) + '%';
    const lignes = ['\uFEFF"CSV Version","4-direct-response"', `"Tournament","${titre}"`, '"Format","Simulation"', '"Game","Magic: The Gathering"', '"Date","2026-12-21"', '',
        '"Rank","Player","Archetype","Points","Wins","Losses","Draws","OMW%","GW%","OGW%","Final Phases","Status"'];
    st.forEach((s, i) => lignes.push([i + 1, s.nom, '', s.mp, s.v, s.d, s.n, pc(s.omw), pc(s.gwp), pc(s.ogw), '', 'Active'].map(v => `"${v}"`).join(',')));
    const texte = lignes.join('\n') + '\n';
    fs.writeFileSync(path.join(DOSSIER_CSV, nomFichier), texte);
    return texte;
}

// ---------- Vérité terrain pour un joueur qui ID ----------
function rangFinal(joueurs, rondes, derniere, issues, moi) {
    const ronde = derniere.paires.map(([a, b], i) => issues[i] === 'ID' ? { a, b, ga: ID_JEUX[0], gb: ID_JEUX[1], gd: ID_JEUX[2], id: true } : { a, b, ga: issues[i][0], gb: issues[i][1], gd: issues[i][2] });
    if (derniere.bye !== null) ronde.push({ a: derniere.bye, b: null });
    const st = standings(joueurs, [...rondes, ronde]).sort(trier);
    return { rang: st.findIndex(s => s.id === moi) + 1, st };
}

// Comportement des joueurs à la dernière ronde (règles données par l'utilisateur) :
// deux joueurs safe avec un ID font ID ; si l'un est « perdu » (ID insuffisant ou ≥ 3 résultats favorables
// nécessaires), ils jouent et il y a un vainqueur ; sinon ID une fois sur deux.
// La situation de chaque joueur (t.statut) est celle que calcule l'outil avant la ronde.
const VICTOIRES = [[2, 0, 0], [2, 1, 0], [1, 2, 0], [0, 2, 0]];
function issuesPossibles(t, a, b) {
    const sa = t.statut.get(a), sb = t.statut.get(b);
    if (sa === 'safe' && sb === 'safe') return ['ID'];
    if (sa === 'perdu' || sb === 'perdu') return VICTOIRES;
    return [...VICTOIRES, 'ID'];
}
function tirerDerniere(t, idxMatch, r) {
    return t.derniere.paires.map(([a, b], i) => {
        if (i === idxMatch) return 'ID';
        const poss = issuesPossibles(t, a, b);
        if (poss.length === 1) return 'ID';
        if (poss.includes('ID') && r() < 0.5) return 'ID';
        return VICTOIRES[Math.floor(r() * 4)];
    });
}

function verite(t, moi, idxMatch, r, nbTirages) {
    const { joueurs, rondes, derniere } = t;
    const nbM = derniere.paires.length;
    const base = () => Array.from({ length: nbM }, (_, i) => i === idxMatch ? 'ID' : null);
    const rang = iss => rangFinal(joueurs, rondes, derniere, iss, moi).rang;

    // Tirages au hasard
    let top8 = 0, pire = 0, meilleur = 1e9;
    for (let k = 0; k < nbTirages; k++) {
        const rg = rang(tirerDerniere(t, idxMatch, r));
        if (rg <= 8) top8++;
        pire = Math.max(pire, rg); meilleur = Math.min(meilleur, rg);
    }
    // Recherche locale du pire et du meilleur scénario (quelques départs aléatoires)
    function chercher(sens) { // sens = +1 : maximiser le rang (pire), -1 : minimiser
        let record = sens > 0 ? 0 : 1e9, scenario = null;
        for (let depart = 0; depart < 3; depart++) {
            const poss = t.derniere.paires.map(([a, b]) => issuesPossibles(t, a, b));
            const iss = base().map((x, i) => x || poss[i][Math.floor(r() * poss[i].length)]);
            let cur = rang(iss), mieux = true;
            while (mieux) {
                mieux = false;
                for (let i = 0; i < nbM; i++) {
                    if (i === idxMatch) continue;
                    const avant = iss[i];
                    for (const o of poss[i]) {
                        if (o === avant) continue;
                        iss[i] = o;
                        const rg = rang(iss);
                        if (sens * (rg - cur) > 0) { cur = rg; mieux = true; break; }
                        iss[i] = avant;
                    }
                    if (iss[i] !== avant) continue;
                }
            }
            if (sens * (cur - record) > 0) { record = cur; scenario = iss.slice(); }
        }
        if (sens > 0) scenarioPire = scenario;
        return record;
    }
    let scenarioPire = null;
    return { pTop8: top8 / nbTirages, pire: Math.max(pire, chercher(+1)), meilleur: Math.min(meilleur, chercher(-1)), scenarioPire };
}

// ---------- Campagne ----------
// Un ID est enregistré 0-0-3 (3 parties nulles) sur GetPaired / Companion ; ID=0-0-0 ou ID=1-1-0 pour comparer
const ID_JEUX = (process.env.ID || '0-0-3').split('-').map(Number);
const TAILLES = [16, 40, 64, 200];
const GRAINES = [1, 2, 3, 4, 5];
// null = la marge actuellement dans top8.html ; histo = l'outil connaît les affrontements passés
// (on remplace alors ses appariements supposés par la vraie règle : ordre du classement, sans revanche)
const CONFIGS = [
    { nom: 'actuel (marge de top8.html, sans historique)', marge: null, histo: false },
    { nom: 'marge de top8.html + historique', marge: null, histo: true },
    { nom: 'sans marge (×1)', marge: 1, histo: false },
    { nom: '×0.85', marge: 0.85, histo: false },
    { nom: '×0.8', marge: 0.8, histo: false },
];
const TIRAGES = 300;
const outils = CONFIGS.map(c => {
    const o = chargerOutil(c.marge);
    if (c.histo) vm.runInContext(`
        generatePairingsForTarget = function (targetId, oppId) {
            const ordre = players.filter(p => p.id !== targetId && p.id !== oppId).sort(sortPlayers).map(p => p.id);
            if (ordre.length % 2) ordre.pop(); // bye au dernier
            const dfs = reste => {
                if (!reste.length) return [];
                const [a, ...autres] = reste;
                for (let k = 0; k < autres.length; k++) {
                    if (dejaJoue.has(a + '-' + autres[k])) continue;
                    const suite = dfs(autres.filter((_, i) => i !== k));
                    if (suite) return [{ p1_id: a, p2_id: autres[k] }, ...suite];
                }
                return null;
            };
            return dfs(ordre) || [];
        };`, o);
    return o;
});

const stats = {}; // clé : indice de la configuration
const GRILLE = [];
for (const pId of [0.3, 0.5, 0.7]) for (const sigma of [2, 3.5, 5]) GRILLE.push({ pId, sigma });
const calib = []; // { vrai, predits: [p pour chaque réglage de la grille], defaut }
const deltasOMW = [];
let csvEcrits = 0;

for (const n of TAILLES) for (const g of GRAINES) {
    const t = simulerTournoi(n, n * 1000 + g);
    const nomCsv = `simu-${n}j-graine${g}-avant-ronde${t.R}.csv`;
    const texte = exporterCSV(nomCsv, `Simulation ${n} joueurs (graine ${g}) avant la ronde ${t.R}`, t.joueurs, t.rondes);
    csvEcrits++;

    // Ce que voit l'outil : le CSV relu par son propre parseur
    const lus = outils[0].parseCSV(texte);
    if (lus.length !== n) throw new Error(`${nomCsv} : ${lus.length} joueurs lus sur ${n}`);
    const idParNom = new Map(t.joueurs.map(j => [j.nom, j.id]));
    const joueursOutil = lus.map(p => ({ ...p, id: idParNom.get(p.nom) + 1 })); // ids outil = id simulation + 1

    {   // Situation de chaque joueur avant la ronde, telle que l'outil la calcule (sert à décider ID / match)
        const o = outils[0];
        o.players = joueursOutil.map(x => ({ ...x }));
        const int = o.intentionsJoueurs();
        t.statut = new Map(t.joueurs.map(j => [j.id, int.get(j.id + 1) || 'perdu']));
    }
    const dejaJoueOutil = new Set([...t.dejaJoue].map(k => k.split('-').map(x => +x + 1).join('-')));
    const stAvant = new Map(standings(t.joueurs, t.rondes).map(s => [s.id, s]));
    const testes = lus.slice(0, 24); // haut de tableau : là où la question de l'ID se pose
    for (const p of testes) {
        const moi = idParNom.get(p.nom);
        const idxMatch = t.derniere.paires.findIndex(([a, b]) => a === moi || b === moi);
        if (idxMatch < 0) continue; // a le bye
        const [a, b] = t.derniere.paires[idxMatch];
        const adv = a === moi ? b : a;

        const v = verite(t, moi, idxMatch, t.r, TIRAGES);
        // Écart d'OMW : avant la ronde vs après, sur un tirage
        const iss = tirerDerniere(t, idxMatch, t.r);
        const apres = rangFinal(t.joueurs, t.rondes, t.derniere, iss, moi).st.find(s => s.id === moi);
        deltasOMW.push((apres.omw - stAvant.get(moi).omw) * 100);

        {   // Probabilité annoncée par l'outil vs fréquence réelle de Top 8
            const o = outils[0];
            o.players = joueursOutil.map(x => ({ ...x }));
            calib.push({ vrai: v.pTop8, predits: GRILLE.map(g => o.probaTop8(moi + 1, adv + 1, 'draw', 1000, g).p), defaut: o.probaTop8(moi + 1, adv + 1, 'draw', 1000).p });
        }
        for (let c = 0; c < CONFIGS.length; c++) {
            const o = outils[c];
            o.players = joueursOutil.map(x => ({ ...x }));
            o.dejaJoue = dejaJoueOutil;
            const { baseRank, bestRank } = o.findImpactfulMatches(moi + 1, adv + 1, 'draw');
            const st = o.statutJoueur(baseRank, bestRank, o.probaTop8(moi + 1, adv + 1, 'draw', 1000).p); // statut affiché par la page
            const verdict = { safe: 'Safe', bubble: 'Bulle', out: 'Out' }[st.cls];
            const cle = c;
            const s = stats[cle] || (stats[cle] = { Safe: 0, Bulle: 0, Out: 0, fauxSafe: [], fauxOut: [], bulleP: [], tailles: {} });
            s[verdict]++;
            if (verdict === 'Safe' && v.pire > 8) s.fauxSafe.push(`${n}j g${g} ${p.nom} (rang ${p.rank}, ${p.points} pts) → peut finir ${v.pire}e, Top 8 dans ${(v.pTop8 * 100).toFixed(0)} % des tirages`);
            if (verdict === 'Out' && v.meilleur <= 8) s.fauxOut.push(`${n}j g${g} ${p.nom} (rang ${p.rank}, ${p.points} pts) → peut finir ${v.meilleur}e, Top 8 dans ${(v.pTop8 * 100).toFixed(0)} % des tirages`);
            if (verdict === 'Bulle') s.bulleP.push(v.pTop8);
        }
    }
}

// ---------- Rapport ----------
const pct = (x, tot) => tot ? (100 * x / tot).toFixed(1) + ' %' : '-';
console.log(`${csvEcrits} tournois simulés (${TAILLES.join(', ')} joueurs × ${GRAINES.length} graines), CSV écrits dans testop8/simu-*.csv`);
console.log(`Joueurs testés : les 24 premiers de chaque tournoi, ID avec leur vrai adversaire de dernière ronde.\n`);

const d = deltasOMW.map(Math.abs).sort((x, y) => x - y);
const q = f => d[Math.min(d.length - 1, Math.floor(f * d.length))].toFixed(1);
console.log(`Variation réelle de l'OMW pendant la dernière ronde (points de %) : médiane ${q(0.5)}, 90e centile ${q(0.9)}, max ${q(1)}`);
const m = (fs.readFileSync(path.join(RACINE, 'top8.html'), 'utf8').match(/omw \* (0\.\d+)/) || [])[1];
console.log(`(la marge actuelle de l'outil ×${m} sur un OMW de 60 % = ${(60 * (1 - m)).toFixed(0)} points)\n`);

console.log(`ID enregistré en ${ID_JEUX.join('-')}. Dernière ronde appariée dans l'ordre du classement, sans revanche.\n`);
CONFIGS.forEach((c, i) => {
    const s = stats[i];
    const moyBulle = s.bulleP.length ? (100 * s.bulleP.reduce((x, y) => x + y, 0) / s.bulleP.length).toFixed(0) + ' %' : '-';
    console.log(`${c.nom.padEnd(46)} : Safe ${s.Safe}, Bulle ${s.Bulle}, Out ${s.Out} | faux Safe ${s.fauxSafe.length} (${pct(s.fauxSafe.length, s.Safe)} des Safe), faux Out ${s.fauxOut.length} | Bulle → Top 8 en moyenne ${moyBulle}`);
});
CONFIGS.forEach((c, i) => {
    if (i > 1) return;
    const s = stats[i];
    if (s.fauxSafe.length) { console.log(`\nFaux Safe — ${c.nom} :`); s.fauxSafe.forEach(x => console.log('  - ' + x)); }
});

// ---------- Calibration du % Top 8 ----------
console.log(`\n=== % Top 8 annoncé vs réalité (${calib.length} joueurs) ===`);
const ecart = f => calib.reduce((x, c) => x + Math.abs(f(c) - c.vrai), 0) / calib.length * 100;
console.log(`Réglages actuels de top8.html : écart moyen ${ecart(c => c.defaut).toFixed(1)} points de %`);
console.log('Autres réglages (chance d\'ID aux tables incertaines, variation d\'OMW) :');
GRILLE.forEach((g, i) => console.log(`  ID tables incertaines ${g.pId}, σ OMW ${g.sigma} : écart moyen ${ecart(c => c.predits[i]).toFixed(1)} points`));
const TRANCHES = [[0, 0.01], [0.01, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 0.95], [0.95, 0.995], [0.995, 1.01]];
console.log('\nPar tranche (réglages actuels) :  annoncé → réel');
for (const [lo, hi] of TRANCHES) {
    const l = calib.filter(c => c.defaut >= lo && c.defaut < hi);
    if (!l.length) continue;
    const moy = f => (100 * l.reduce((x, c) => x + f(c), 0) / l.length).toFixed(0);
    console.log(`  annoncé ${String(Math.round(lo * 100)).padStart(3)}–${String(Math.min(100, Math.round(hi * 100))).padStart(3)} % (${String(l.length).padStart(3)} joueurs) : annoncé en moyenne ${moy(c => c.defaut).padStart(3)} % → réel ${moy(c => c.vrai).padStart(3)} %`);
}
