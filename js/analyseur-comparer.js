// Page comparer.html : deux versions d'une liste (A et B), calculées avec les mêmes réglages,
// et l'écart pour chaque coût et chaque tour.
// Chaque liste a son propre « contexte » (profils, mulligans, caches). Le calcul d'une case met le contexte
// en place dans les variables globales, calcule, puis remet tout comme avant, sans pause entre les deux :
// les variables globales gardent leur valeur d'avant.

// Contenu de la page (le reste est dans comparer.html)
function remplirPanneauComparaison() {
    const panel = document.getElementById('comparePanel');
    const reglages = `
        <div class="options-row cmp-reglages">
            <span class="seg"><label><input type="radio" name="cmpRole" value="play" checked onchange="changerReglageCmp('role', this.value)">Play</label><label><input type="radio" name="cmpRole" value="draw" onchange="changerReglageCmp('role', this.value)">Draw</label></span>
            <span class="seg"><label title="Probabilité en tenant compte des mulligans"><input type="radio" name="cmpProba" value="conditionnelle" checked onchange="changerReglageCmp('proba', this.value)">Avec mulligan</label><label title="Main de 7 brute, sans jamais mulliganer"><input type="radio" name="cmpProba" value="intersection" onchange="changerReglageCmp('proba', this.value)">Sans mulligan</label></span>
            <span class="seg"><label title="Rapide : écart au milieu des fourchettes"><input type="radio" name="cmpCalcul" value="simplifie" checked onchange="changerReglageCmp('calcul', this.value)">Simple</label><label title="Plus lent : écart exact"><input type="radio" name="cmpCalcul" value="profond" onchange="changerReglageCmp('calcul', this.value)">Profond</label></span>
            <span class="cmp-mull">On garde une main entre <input type="number" id="mulliganMin" min="0" max="7" value="2" onchange="planifierComparaison(0)"> et <input type="number" id="mulliganMax" min="0" max="7" value="5" onchange="planifierComparaison(0)"> terrains</span>
        </div>`;
    const aide = `Charge deux decks avec leurs liens Moxfield (ou colle-les en texte), puis modifie l'une ou l'autre liste avec les boutons − / + ou la recherche : l'écart se recalcule tout seul.`;
    panel.innerHTML = `
        <p class="cmp-help">${aide}</p>
        <div class="cmp-links">
            <input type="text" id="cmpLienA" placeholder="Lien Moxfield pour A">
            <input type="text" id="cmpLienB" placeholder="Lien Moxfield pour B">
            <button type="button" onclick="chargerLiens()">Charger les liens</button>
        </div>
        <details class="cmp-raw" id="cmpRaw" ontoggle="ouvrirTexteBrut(this.open)" open>
            <summary>Listes en texte</summary>
            <div class="cmp-lists">
                <label>Liste A<textarea id="cmpA" spellcheck="false"></textarea></label>
                <label>Liste B<textarea id="cmpB" spellcheck="false"></textarea></label>
            </div>
            <button type="button" onclick="appliquerTexteBrut()">Appliquer les textes</button>
        </details>
        <details class="cmp-editor" id="cmpEditor" open hidden>
            <summary>Cartes <span id="cmpTotaux" class="cmp-sum"></span></summary>
            <div class="cmp-search">
                <input type="text" id="cmpSearch" placeholder="Ajouter une carte (recherche Scryfall)…" autocomplete="off" oninput="chercherCarte(this.value)" onkeydown="toucheRecherche(event)">
                <span class="seg"><label><input type="radio" name="cmpCote" value="A">dans A</label><label><input type="radio" name="cmpCote" value="B" checked>dans B</label></span>
                <div id="cmpSuggest" class="cmp-suggest" onclick="clicSuggestion(event)"></div>
            </div>
            <div class="cmp-tools">
                <button type="button" class="btn-outline-cmp" onclick="copierCote('A')" title="Annule toutes les modifications de B : B redevient identique à A">Remettre B comme A</button>
                <button type="button" class="btn-outline-cmp" onclick="copierCote('B')" title="A reprend toutes les modifications de B (B devient la nouvelle référence)">Remettre A comme B</button>
            </div>
            <div class="cmp-head"><span>Carte</span><span>A</span><span>B</span></div>
            <div id="cmpList" class="cmp-list"></div>
        </details>
        <div id="cmpResult">
            <div id="cmpResume"></div>
            <div id="cmpReglages" hidden>${reglages}</div>
            <div id="cmpTableau"></div>
        </div>`;
}

function changerReglageCmp(quoi, v) {
    if (quoi === 'role') currentRole = v;
    else if (quoi === 'proba') probaMode = v;
    else if (quoi === 'calcul') calculMode = v;
    planifierComparaison(0);
}

// État de l'éditeur : une ligne par carte, avec sa quantité dans A et dans B
let cmpLignes = null;       // [{ ...carte (comme construireCartes), qA, qB }]
let cmpCommander = null;
const cmpGroupesOuverts = new Set(); // groupes pliés par défaut
let signatureComparaison = null; // réglages + listes du dernier calcul (pour ne pas recalculer pour rien)
let generationComparaison = 0;
let timerComparaison = null;

const escHtml = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const GROUPES_CMP = ['Terrains', 'Créatures', 'Planeswalkers', 'Éphémères', 'Rituels', 'Artefacts', 'Enchantements', 'Batailles', 'Autres'];
function groupeDe(l) {
    const t = (l.typeLine || '').toLowerCase();
    if (/\bland\b/.test(t) || l.isMDFC || l.isCycleur || l.isLandGrant) return 'Terrains';
    if (/\bcreature\b/.test(t)) return 'Créatures';
    if (/\bplaneswalker\b/.test(t)) return 'Planeswalkers';
    if (/\binstant\b/.test(t)) return 'Éphémères';
    if (/\bsorcery\b/.test(t)) return 'Rituels';
    if (/\bartifact\b/.test(t)) return 'Artefacts';
    if (/\benchantment\b/.test(t)) return 'Enchantements';
    if (/\bbattle\b/.test(t)) return 'Batailles';
    return 'Autres';
}

// Texte d'une liste, au format lu par parserDeckTxt
function texteDepuisCartes(cartes, commander) {
    const lignes = [];
    if (commander) lignes.push('Commander', `1 ${commander.nomComplet || commander.nom}`, '', 'Deck');
    cartes.forEach(c => lignes.push(`${c.qty} ${c.nom}`));
    return lignes.join('\n');
}

function sourceCote(cote) {
    const cartes = cmpLignes.filter(l => l['q' + cote] > 0).map(l => ({ ...l, qty: l['q' + cote] }));
    return { cartes, commander: cmpCommander, totalCartes: cartes.reduce((s, c) => s + c.qty, 0), nonTrouvees: cartes.filter(c => !c.typeLine).map(c => c.nom) };
}

function planifierComparaison(delai = 300) {
    clearTimeout(timerComparaison);
    timerComparaison = setTimeout(calculerComparaison, delai);
}

function modifierQte(i, cote, delta) {
    const l = cmpLignes[i];
    l['q' + cote] = Math.max(0, l['q' + cote] + delta);
    afficherEditeur();
    planifierComparaison();
}

function copierCote(depuis) {
    const vers = depuis === 'A' ? 'B' : 'A';
    cmpLignes.forEach(l => { l['q' + vers] = l['q' + depuis]; });
    afficherEditeur();
    planifierComparaison(0);
}

function basculerGroupe(g, ouvert) { if (ouvert) cmpGroupesOuverts.add(g); else cmpGroupesOuverts.delete(g); }

function afficherEditeur() {
    const box = document.getElementById('cmpList');
    if (!box || !cmpLignes) return;
    const defilement = box.scrollTop;
    const totA = cmpLignes.reduce((s, l) => s + l.qA, 0), totB = cmpLignes.reduce((s, l) => s + l.qB, 0);
    const nbDiff = cmpLignes.filter(l => l.qA !== l.qB).length;
    document.getElementById('cmpTotaux').innerHTML = `A ${totA} · B ${totB} · ${nbDiff ? `<span class="cmp-plus">${nbDiff} carte${nbDiff > 1 ? 's' : ''} modifiée${nbDiff > 1 ? 's' : ''}</span>` : 'aucune différence'}`;
    document.getElementById('cmpEditor').hidden = false;
    const parGroupe = new Map(GROUPES_CMP.map(g => [g, []]));
    cmpLignes.forEach((l, i) => parGroupe.get(groupeDe(l)).push(i));
    const bouton = (i, cote, d) => `<button type="button" class="cmp-q" onclick="modifierQte(${i}, '${cote}', ${d})" title="${d > 0 ? '+1' : '−1'} dans ${cote}">${d > 0 ? '+' : '−'}</button>`;
    let html = '';
    parGroupe.forEach((idx, g) => {
        if (!idx.length) return;
        idx.sort((x, y) => cmpLignes[x].nom.localeCompare(cmpLignes[y].nom));
        const sA = idx.reduce((s, i) => s + cmpLignes[i].qA, 0), sB = idx.reduce((s, i) => s + cmpLignes[i].qB, 0);
        const modifie = idx.some(i => cmpLignes[i].qA !== cmpLignes[i].qB);
        html += `<details ${cmpGroupesOuverts.has(g) ? 'open' : ''} ontoggle="basculerGroupe('${g}', this.open)">`;
        html += `<summary>${g} <span class="cmp-sum">A ${sA} · B ${sB}${modifie ? ' ●' : ''}</span></summary><table class="cmp-cards">`;
        idx.forEach(i => {
            const l = cmpLignes[i];
            const cls = l.qA === l.qB ? '' : l.qB > l.qA ? ' class="cmp-row-plus"' : ' class="cmp-row-moins"';
            html += `<tr${cls}><td class="cmp-nom">${escHtml(l.nom)}${l.typeLine ? '' : ' <span title="Carte inconnue de Scryfall">⚠️</span>'}</td>`;
            html += `<td class="cmp-qcell">${bouton(i, 'A', -1)}<span class="cmp-qte">${l.qA}</span>${bouton(i, 'A', 1)}</td>`;
            html += `<td class="cmp-qcell">${bouton(i, 'B', -1)}<span class="cmp-qte">${l.qB}</span>${bouton(i, 'B', 1)}</td></tr>`;
        });
        html += `</table></details>`;
    });
    box.innerHTML = html;
    box.scrollTop = defilement;
}

// ---------- Ajout d'une carte : recherche Scryfall avec suggestions ----------
let timerRecherche = null, generationRecherche = 0;
function chercherCarte(q) {
    clearTimeout(timerRecherche);
    const sugg = document.getElementById('cmpSuggest');
    if (q.trim().length < 2) { sugg.innerHTML = ''; return; }
    timerRecherche = setTimeout(async () => {
        const g = ++generationRecherche;
        let noms = [];
        try {
            const r = await fetch('https://api.scryfall.com/cards/autocomplete?q=' + encodeURIComponent(q.trim()));
            noms = (await r.json()).data || [];
        } catch (e) { /* hors ligne : pas de suggestions */ }
        if (g !== generationRecherche) return;
        sugg.innerHTML = noms.slice(0, 8).map(n => `<button type="button" data-nom="${escHtml(n)}">${escHtml(n)}</button>`).join('')
            || '<span class="cmp-none">Aucune carte trouvée</span>';
    }, 250);
}
function clicSuggestion(e) {
    const b = e.target.closest('button[data-nom]');
    if (b) ajouterCarte(b.dataset.nom);
}
function toucheRecherche(e) {
    if (e.key === 'Enter') { e.preventDefault(); const b = document.querySelector('#cmpSuggest button[data-nom]'); if (b) ajouterCarte(b.dataset.nom); }
    if (e.key === 'Escape') document.getElementById('cmpSuggest').innerHTML = '';
}
async function ajouterCarte(nomComplet) {
    const cote = document.querySelector('input[name="cmpCote"]:checked')?.value || 'B';
    const input = document.getElementById('cmpSearch');
    input.value = ''; document.getElementById('cmpSuggest').innerHTML = '';
    const nom = nomComplet.split(' // ')[0].trim();
    let l = cmpLignes.find(x => x.nom.toLowerCase() === nom.toLowerCase() || x.nom.toLowerCase() === nomComplet.toLowerCase());
    if (!l) {
        let typeMap = {};
        try { typeMap = await fetchTypesFromScryfall([{ nom, nomComplet, nomFront: nom }]); } catch (e) { /* carte ajoutée sans données */ }
        l = { ...construireCartes([{ qty: 1, nom, nomComplet, nomFront: nom }], typeMap).cartes[0], qA: 0, qB: 0 };
        cmpLignes.push(l);
    }
    l['q' + cote]++;
    cmpGroupesOuverts.add(groupeDe(l));
    afficherEditeur();
    planifierComparaison(0);
    input.focus();
}

// ---------- Charger A et/ou B depuis des liens Moxfield ----------
const cleCarte = nom => nom.split(' // ')[0].trim().toLowerCase();

// Remplace un côté par une liste de cartes ; les lignes de l'autre côté sont gardées
function remplacerCote(cote, cartes) {
    cmpLignes.forEach(l => { l['q' + cote] = 0; });
    cartes.forEach(c => {
        let l = cmpLignes.find(x => cleCarte(x.nom) === cleCarte(c.nom));
        if (!l) { l = { ...c, qA: 0, qB: 0 }; cmpLignes.push(l); }
        l['q' + cote] += c.qty;
    });
    cmpLignes = cmpLignes.filter(l => l.qA > 0 || l.qB > 0);
}

async function chargerLiens() {
    const liens = { A: document.getElementById('cmpLienA').value.trim(), B: document.getElementById('cmpLienB').value.trim() };
    if (!liens.A && !liens.B) return;
    const res = document.getElementById('cmpResume');
    res.innerHTML = '<span class="calc-pending">Chargement des decks…</span>';
    let decks;
    try {
        decks = await Promise.all(['A', 'B'].map(c => liens[c] ? chargerCartesMoxfield(liens[c]) : null));
    } catch (e) {
        const cote = !liens.A ? ' (lien B)' : !liens.B ? ' (lien A)' : '';
        res.innerHTML = `<div class="error">Erreur${cote} : ${messageErreurMoxfield(e)}</div>`;
        return;
    }
    if (!cmpLignes) cmpLignes = [];
    ['A', 'B'].forEach((c, k) => { if (decks[k]) remplacerCote(c, decks[k].cartes); });
    // Le commandant n'est pas lu sur Moxfield : on ne garde celui de la liste analysée que si un côté en vient encore
    if (decks[0] && decks[1]) cmpCommander = null;
    document.getElementById('cmpRaw').open = false;
    afficherEditeur();
    planifierComparaison(0);
}

// ---------- Option : modifier en texte brut ----------
function ouvrirTexteBrut(ouvert) {
    if (!ouvert || !cmpLignes || !cmpLignes.length) return;
    document.getElementById('cmpA').value = texteDepuisCartes(sourceCote('A').cartes, cmpCommander);
    document.getElementById('cmpB').value = texteDepuisCartes(sourceCote('B').cartes, cmpCommander);
}

async function chargerListe(txt) {
    if (!txt.trim()) return { cartes: [], commander: null }; // côté laissé vide
    const { cartesMain, commander } = parserDeckTxt(txt);
    if (cartesMain.length === 0) throw new Error('aucune carte reconnue');
    const typeMap = await fetchTypesFromScryfall(commander ? [...cartesMain, commander] : cartesMain);
    return { cartes: construireCartes(cartesMain, typeMap).cartes, commander };
}

async function appliquerTexteBrut() {
    const res = document.getElementById('cmpResume');
    let A, B;
    try {
        [A, B] = await Promise.all([chargerListe(document.getElementById('cmpA').value), chargerListe(document.getElementById('cmpB').value)]);
    } catch (e) {
        res.innerHTML = `<div class="error">Erreur : ${e.message}</div>`;
        return;
    }
    document.getElementById('cmpRaw').open = false;
    const parNom = new Map();
    [[A, 'qA'], [B, 'qB']].forEach(([liste, q]) => liste.cartes.forEach(c => {
        if (!parNom.has(c.nom)) parNom.set(c.nom, { ...c, qA: 0, qB: 0 });
        parNom.get(c.nom)[q] += c.qty;
    }));
    cmpLignes = [...parNom.values()];
    cmpCommander = A.commander || B.commander || cmpCommander;
    afficherEditeur();
    calculerComparaison();
}

function reglagesMulligan() {
    const min = parseInt(document.getElementById('mulliganMin')?.value);
    const max = parseInt(document.getElementById('mulliganMax')?.value);
    return { min: isNaN(min) ? 2 : min, max: isNaN(max) ? 5 : max };
}

function signatureReglages() {
    return JSON.stringify([currentRole, probaMode, calculMode, mdfcMode, reglagesMulligan(), (cmpLignes || []).map(l => [l.nom, l.qA, l.qB])]);
}

function creerContexte(src) {
    const { landProfiles: lp, colorDeck: cd } = construireProfils(src.cartes, src.commander);
    const { min, max } = reglagesMulligan();
    const K = lp.terrains.reduce((s, p) => s + p.qty, 0);
    lp.totalLand = K;
    const N = src.totalCartes;
    const { mulliganProbs, distConds } = calculerMulligan(K, N, min, max);
    return {
        landProfiles: lp, colorDeck: cd, K, N, mulliganProbs,
        deckStats: { totalCartes: N, mulliganData: { mulliganProbs, distConds, K, N } },
        caches: [new Map(), new Map(), new Map(), new Map()],
    };
}

function avecContexte(ctx, f) {
    const sauve = [landProfiles, deckStats, cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute];
    landProfiles = ctx.landProfiles; deckStats = ctx.deckStats;
    [cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute] = ctx.caches;
    try { return f(); }
    finally { [landProfiles, deckStats, cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute] = sauve; }
}

// Coûts distincts des deux listes (union), avec la quantité dans chacune
function coutsCompares(cdA, cdB) {
    const parCle = new Map();
    [[cdA, 'qA'], [cdB, 'qB']].forEach(([cd, q]) => cd.forEach(c => {
        if (!c.manaCost || !/[WUBRGSC]/.test(c.manaCost)) return;
        const symbols = parseCost(c.manaCost);
        if (!symbols.length) return;
        const cle = symbols.map(s => Array.isArray(s) ? s.join('') : s).sort().join('');
        if (!parCle.has(cle)) parCle.set(cle, { symbols, cmc: cmcFromCost(c.manaCost), qA: 0, qB: 0 });
        parCle.get(cle)[q] += c.qty;
    }));
    return [...parCle.values()].sort((a, b) => a.cmc - b.cmc || comparerCouts(a.symbols, b.symbols));
}

// Différences de cartes entre A et B (par nom)
function differencesListes(A, B) {
    const q = new Map();
    A.cartes.forEach(c => q.set(c.nom, (q.get(c.nom) || 0) - c.qty));
    B.cartes.forEach(c => q.set(c.nom, (q.get(c.nom) || 0) + c.qty));
    const plus = [], moins = [];
    q.forEach((d, nom) => { if (d > 0) plus.push(`+${d} ${nom}`); else if (d < 0) moins.push(`${d} ${nom}`.replace('-', '−')); });
    if ((A.commander?.nom || '') !== (B.commander?.nom || '')) plus.unshift(`commandant : ${A.commander?.nom || 'aucun'} → ${B.commander?.nom || 'aucun'}`);
    return [...plus, ...moins];
}

const pct = x => (x * 100).toFixed(1);
const signe = n => n > 0 ? '+' + n : n < 0 ? '−' + (-n) : '=';
// Écart B − A en points de %
function celluleDelta(a, b) {
    const d = (b - a) * 100;
    const mieux = d > 0;
    const cls = Math.abs(d) < 0.05 ? 'cmp-eq' : mieux ? 'cmp-plus' : 'cmp-moins';
    const txt = Math.abs(d) < 0.05 ? '=' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1);
    return `<span class="${cls}">${txt}</span>`;
}

async function calculerComparaison() {
    if (!cmpLignes || !cmpLignes.length) return;
    const gen = ++generationComparaison;
    signatureComparaison = signatureReglages();
    const res = document.getElementById('cmpResume');
    const A = sourceCote('A'), B = sourceCote('B');
    const vide = !A.totalCartes ? 'A' : !B.totalCartes ? 'B' : null;
    const tableau = document.getElementById('cmpTableau'), reglagesDiv = document.getElementById('cmpReglages');
    if (vide) { res.innerHTML = `<p class="cmp-help">Charge aussi la liste ${vide} pour voir la comparaison.</p>`; tableau.innerHTML = ''; reglagesDiv.hidden = true; return; }
    reglagesDiv.hidden = false;
    const ctxA = creerContexte(A), ctxB = creerContexte(B);

    let html = `<div class="cmp-legende"><span class="cmp-badge cmp-badge-plus">+ vert</span> B fait <strong>mieux</strong> que A <span class="cmp-badge cmp-badge-moins">− rouge</span> B fait <strong>moins bien</strong> que A</div>`;
    const diffs = differencesListes(A, B);
    html += diffs.length
        ? `<details class="cmp-diff"><summary>Différences B − A (${diffs.length})</summary><ul>${diffs.map(d => `<li>${escHtml(d)}</li>`).join('')}</ul></details>`
        : `<p class="cmp-diff">Les deux listes sont identiques.</p>`;
    const nt = [...new Set([...A.nonTrouvees, ...B.nonTrouvees])];
    if (nt.length) html += `<div class="error">⚠️ Cartes non reconnues : ${nt.join(', ')}</div>`;

    const garder7 = ctx => ctx.mulliganProbs[0].probaValide;
    const mullMoy = ctx => ctx.mulliganProbs.reduce((s, m, i) => s + i * m.probaGarder, 0);
    html += `<table class="cmp-summary"><tr><th></th><th>A</th><th>B</th><th>Écart</th></tr>`;
    html += `<tr><td>Cartes</td><td>${ctxA.N}</td><td>${ctxB.N}</td><td>${signe(ctxB.N - ctxA.N)}</td></tr>`;
    html += `<tr><td>Terrains (MDFC, cycleurs… compris)</td><td>${ctxA.K}</td><td>${ctxB.K}</td><td>${signe(ctxB.K - ctxA.K)}</td></tr>`;
    html += `<tr><td>Main de 7 gardée</td><td>${pct(garder7(ctxA))} %</td><td>${pct(garder7(ctxB))} %</td><td>${celluleDelta(garder7(ctxA), garder7(ctxB))}</td></tr>`;
    html += `<tr><td>Mulligans en moyenne</td><td>${mullMoy(ctxA).toFixed(2)}</td><td>${mullMoy(ctxB).toFixed(2)}</td><td>${(() => { const d = mullMoy(ctxB) - mullMoy(ctxA); // moins de mulligans = mieux
        return Math.abs(d) < 0.005 ? '<span class="cmp-eq">=</span>' : `<span class="${d < 0 ? 'cmp-plus' : 'cmp-moins'}">${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}</span>`; })()}</td></tr>`;
    html += `</table>`;
    res.innerHTML = html;
    html = '';

    const couts = coutsCompares(ctxA.colorDeck, ctxB.colorDeck).slice(0, 40);
    html += `<p class="cmp-help">Chances de pouvoir payer chaque coût : écart B − A en points de %, ${calculMode === 'profond' ? '' : 'au milieu de la fourchette Simple (passe en Profond pour un écart exact), '}puis A → B en petit.</p>`;
    html += `<div class="table-scroll"><table class="cost-table cmp-table"><tr><th class="cost-cell">Coût</th><th title="Quantité dans A / dans B">Qté A/B</th>`;
    for (let t = 1; t <= 8; t++) html += `<th>T${t}</th>`;
    html += `</tr>`;
    couts.forEach((c, i) => {
        html += `<tr><td class="cost-cell">${formaterCout(c.symbols)}</td><td>${c.qA}/${c.qB}</td>`;
        for (let t = 1; t <= 8; t++) html += c.cmc > t ? `<td class="cmp-na">—</td>` : `<td class="calc-pending" data-i="${i}" data-t="${t}">…</td>`;
        html += `</tr>`;
    });
    html += `</table></div>`;
    tableau.innerHTML = html;

    // Remplissage progressif, tour par tour ; annulé si une nouvelle comparaison démarre
    const cases = [...tableau.querySelectorAll('td.calc-pending')].sort((x, y) => x.dataset.t - y.dataset.t);
    let pause = performance.now(), fait = 0;
    const milieu = b => (b.affiche.lo + b.affiche.hi) / 2;
    for (const td of cases) {
        const c = couts[+td.dataset.i], t = +td.dataset.t;
        const a = milieu(avecContexte(ctxA, () => calculerBornes(c.symbols, t)));
        const b = milieu(avecContexte(ctxB, () => calculerBornes(c.symbols, t)));
        td.innerHTML = `${celluleDelta(a, b)}<small>${pct(a)} → ${pct(b)}</small>`;
        const d = (b - a) * 100;
        if (Math.abs(d) >= 0.05) td.classList.add(d > 0 ? 'cmp-cell-plus' : 'cmp-cell-moins');
        td.classList.remove('calc-pending');
        fait++;
        if (performance.now() - pause > 40) {
            afficherChargement(`Comparaison… ${Math.round(fait / cases.length * 100)} %`);
            await rendreLaMain();
            if (gen !== generationComparaison) return;
            pause = performance.now();
        }
    }
    masquerChargement();
}

// Arrivée depuis l'analyseur (bouton « Comparer ↗ ») : la liste est dans l'adresse, en A et en B
async function lireListeDeLAdresse() {
    const m = location.hash.match(/^#l=([A-Za-z0-9_-]+)$/);
    if (!m) return;
    let e;
    try { e = JSON.parse(await decompresser(m[1])); } catch (err) { return; }
    history.replaceState(null, '', location.pathname);
    if (e.min != null) document.getElementById('mulliganMin').value = e.min;
    if (e.max != null) document.getElementById('mulliganMax').value = e.max;
    [['role', 'cmpRole'], ['proba', 'cmpProba'], ['calcul', 'cmpCalcul']].forEach(([k, nom]) => {
        const r = e[k] && document.querySelector(`input[name="${nom}"][value="${e[k]}"]`);
        if (r) { r.checked = true; changerReglageCmp(k, e[k]); }
    });
    document.getElementById('cmpA').value = e.txt;
    document.getElementById('cmpB').value = e.txt;
    await appliquerTexteBrut();
}
