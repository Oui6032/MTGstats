// Analyseur — état de la page, réglages, affichage des onglets et calculs progressifs.

const LS_KEY = 'mtgstats_analyseur_v4';

function saveSettings() {
    // saveSettings : retirer calculMode, currentCost, currentRole de l'objet sauvegardé
    const data = {
        deckUrl: document.getElementById('deckUrl')?.value || '',
        deckTxt: document.getElementById('deckTxt')?.value || '',
        mdfcMode, currentTurn, probaMode,
    };
    try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch (e) {}
}

function loadSettings() {
    let data;
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return;
        data = JSON.parse(raw);
    } catch (e) { return; }
    if (data.deckUrl) document.getElementById('deckUrl').value = data.deckUrl;
    if (data.deckTxt) document.getElementById('deckTxt').value = data.deckTxt;
    if (data.mdfcMode) mdfcMode = data.mdfcMode;
    if (data.currentTurn) currentTurn = data.currentTurn;
    if (data.probaMode) probaMode = data.probaMode;
    // loadSettings : ne pas restaurer currentCost ni currentRole ; forcer play et simplifie
    currentRole = 'play';
    calculMode = 'simplifie';
    currentCost = [];
}

function resetLocalStorage() {
    localStorage.removeItem(LS_KEY);
    calculMode = 'simplifie';
    alert('Sauvegarde locale effacée.');
}

function normaliserNom(s) {
    return (s || '')
        .split('//')[0]
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
}

function symbolManaHtml(sym) {
    if (Array.isArray(sym)) {
        // hybride : deux symboles séparés ou un slash
        return sym.map(s => symbolManaHtml(s)).join('/');
    }
    if (sym === '1') return `<i class="ms ms-1" title="{1}"></i>`;
    if (['W','U','B','R','G','C','S'].includes(sym)) {
        return `<i class="ms ms-${sym.toLowerCase()}" title="{${sym}}"></i>`;
    }
    return sym;
}

function htmlCost(symbols) {
    let colorsHtml = '';
    let generic = 0;
    symbols.forEach(s => {
        if (Array.isArray(s)) colorsHtml += symbolManaHtml(s);
        else if (s === '1') generic++;
        else colorsHtml += symbolManaHtml(s);
    });
    let html = colorsHtml;
    if (generic > 0) html += `<i class="ms ms-${generic}" title="{${generic}}"></i>`;
    return html || '∅';
}

function afficherChargement(texte) {
    let el = document.getElementById('loadingIndicator');
    if (!el) {
        el = document.createElement('div');
        el.id = 'loadingIndicator';
        el.style.cssText = 'position:fixed;top:1rem;left:50%;transform:translateX(-50%);background:var(--table-head);color:var(--text);border:1px solid var(--border);padding:0.5rem 1rem;border-radius:6px;z-index:2000;font-size:0.9rem;';
        document.body.appendChild(el);
    }
    el.textContent = texte;
    el.style.display = 'block';
}

function masquerChargement() {
    const el = document.getElementById('loadingIndicator');
    if (el) el.style.display = 'none';
}

function formaterCout(cost) {
    if (!cost || cost.length === 0) return '∅';
    return htmlCost(cost);
}

let deckStats = null;
let compteursModifies = null;
let landProfiles = null;
let colorDeck = null;
let currentCost = [];
let currentTurn = 3;
let currentRole = 'play';
let mdfcMode = 'back';
let probaMode = 'conditionnelle';
let calculMode = 'simplifie';

let cacheProbaCouleurs = new Map();
let cacheCalculProba = new Map();
let cacheDistMulligan = new Map();
let cacheDistBrute = new Map();
let mulliganVersion = 0;

function invaliderCaches() {
    cacheProbaCouleurs = new Map();
    cacheCalculProba = new Map();
    cacheDistMulligan = new Map();
    cacheDistBrute = new Map();
}

async function preparerAnalyseCouleurs(cartes, source, commander) {
    invaliderCaches();
    const deckColors = getDeckColorIdentity(cartes, commander);
    const terrains = [];
    const cartesSort = [];

    for (const c of cartes) {
        const typeLine = (c.typeLine || '').toLowerCase();
        const isLand = /\bland\b/.test(typeLine);
        if (isLand) terrains.push({ ...c, isMDFC: false });
        else if (c.isCycleur || c.isTithe || c.isLandGrant) terrains.push({ ...c, isMDFC: true, isCycleur: c.isCycleur || c.isTithe, isLandGrant: c.isLandGrant });
        else if (c.isMDFC) terrains.push({ ...c, isMDFC: true });
        else cartesSort.push(c);
    }

    const profils = terrains.map(t => {
        let cardPourProfil = t.card;
        if (t.isMDFC && mdfcMode === 'back' && t.backCard) {
            cardPourProfil = {
                name: t.backCard.name || t.nom,
                oracle_text: t.backCard.oracle_text || '',
                type_line: t.backCard.type_line || '',
                produced_mana: t.card?.produced_mana || [],
                color_identity: t.card?.color_identity || [],
            };
        }
        const nomNorm = normaliserNom(t.nom);
        const profil = detecterProfilTerrain(cardPourProfil, deckColors, nomNorm);
        // Types de base du terrain (pour les conditions « si vous contrôlez une Île… »)
        const typeLineProfil = (cardPourProfil?.type_line || '').toLowerCase();
        profil.landTypes = ['plains', 'island', 'swamp', 'mountain', 'forest', 'basic'].filter(st => new RegExp(`\\b${st}\\b`).test(typeLineProfil));
        return {
            nom: t.nom, qty: t.qty,
            isMDFC: !!t.isMDFC, isCycleur: !!t.isCycleur, isTithe: !!t.isTithe, isLandGrant: !!t.isLandGrant,
            ...profil,
            colors: [...profil.colors],
            _orig: profil, _origQty: t.qty,
        };
    });
    // Fetchlands, cycleurs, Tithe, Land Grant : seulement les couleurs des terrains de la liste qu'ils peuvent chercher
    profils.forEach(p => {
        if (!p.recherche) return;
        const cibles = ciblesRecherche(p, profils);
        const cols = ['W','U','B','R','G','C'].filter(c => cibles.tous[c] > 0);
        p.colors = cols.slice();
        p._orig.colors = cols.slice();
    });

    landProfiles = {
        terrains: profils,
        deckColors: deckColors,
        mdfcCount: profils.filter(p => p.isMDFC && !p.isCycleur && !p.isLandGrant && !p.isTithe).reduce((s, p) => s + p.qty, 0),
        cycleurCount: profils.filter(p => p.isCycleur && !p.isTithe).reduce((s, p) => s + p.qty, 0),
        titheCount: profils.filter(p => p.isTithe).reduce((s, p) => s + p.qty, 0),
        landGrantCount: profils.filter(p => p.isLandGrant).reduce((s, p) => s + p.qty, 0),
        totalLand: profils.reduce((s, p) => s + p.qty, 0),
    };

    mulliganVersion++;

    colorDeck = cartesSort
        .filter(c => c.card && c.card.mana_cost)
        .map(c => ({ nom: c.nom, qty: c.qty, manaCost: c.card.mana_cost }));

    renderColorAnalysis();
    if (deckStats) {
        const role = document.querySelector('input[name="role"]:checked')?.value || 'play';
        afficherResultats(role);
    }
    saveSettings();
}

function renderColorAnalysis() {
    const panel = document.getElementById('colorAnalysis');
    if (!landProfiles) return;
    panel.style.display = 'block';
    let html = '';

    const pureLand = landProfiles.totalLand - landProfiles.mdfcCount - landProfiles.cycleurCount - landProfiles.titheCount - landProfiles.landGrantCount;
    html += `<div style="font-size:0.9rem; margin-bottom:0.5rem;">`;
    html += `<strong>Terrains détectés :</strong> ${pureLand}`;
    if (landProfiles.mdfcCount > 0) html += ` + ${landProfiles.mdfcCount} (MDFC)`;
    if (landProfiles.cycleurCount > 0) html += ` + ${landProfiles.cycleurCount} (cycleurs)`;
    if (landProfiles.titheCount > 0) html += ` + ${landProfiles.titheCount} (Tithe)`;
    if (landProfiles.landGrantCount > 0) html += ` + ${landProfiles.landGrantCount} (Land Grant)`;
    html += ` = ${landProfiles.totalLand} au total`;
    html += `</div>`;

    const incertains = landProfiles.terrains.filter(p => p.incertain && !p.verifie);
    if (incertains.length) {
        html += `<div class="land-warning">⚠️ ${incertains.length} terrain${incertains.length > 1 ? 's' : ''} interprété${incertains.length > 1 ? 's' : ''} par défaut (${incertains.map(p => p.nom).join(', ')}) : vérifie ${incertains.length > 1 ? 'leurs lignes' : 'sa ligne'} ci-dessous.</div>`;
    }
    const detailsAvant = document.getElementById('landDetails');
    const ouvert = detailsAvant ? detailsAvant.open : incertains.length > 0;
    html += `<details class="collapsible-section" id="landDetails"${ouvert ? ' open' : ''}>`;
    html += `<summary>Profils des terrains (${landProfiles.terrains.length} cartes)</summary>`;
    html += `<p class="land-help">« Interprété comme » dit ce que le calcul fait de chaque carte. Si c'est faux, corrige les colonnes à droite ; décocher « Spécial » transforme la carte en terrain simple (couleurs et tap choisis à la main).</p>`;
    html += `<table class="land-profile-table">`;
    html += `<tr><th>Terrain</th><th>Interprété comme</th><th>Qté</th><th>Spécial</th><th>Tap</th><th>Conditionnel</th><th>Snow</th><th>W</th><th>U</th><th>B</th><th>R</th><th>G</th><th>C</th></tr>`;
    landProfiles.terrains.forEach((p, i) => {
        html += `<tr>`;
        let label = p.nom;
        if (p.isMDFC && !p.isCycleur && !p.isLandGrant && !p.isTithe) label += ' <span style="color:#0366d6;">(MDFC)</span>';
        if (p.isCycleur && !p.isTithe) label += ' <span style="color:#6a3d9a;">(cycleur)</span>';
        if (p.isTithe) label += ' <span style="color:#2ea44f;">(Tithe)</span>';
        if (p.isLandGrant) label += ' <span style="color:#2ea44f;">(Land Grant)</span>';
        if (p.recherche) {
            const r = p.recherche;
            const quoi = (r.basic ? 'terrain de base ' : '') + (r.types ? r.types.map(t => t[0].toUpperCase() + t.slice(1)).join(' / ') : (r.basic ? '' : 'terrain'));
            const nb = ciblesRecherche(p, landProfiles.terrains).n;
            label += ` <span style="color:#6a3d9a;" title="Couleurs = celles des terrains de la liste qu'il peut chercher">(cherche : ${quoi.trim()} · ${nb} cible${nb > 1 ? 's' : ''})</span>`;
        }
        if (p.donne) label += ` <span style="color:#b26b00;">(donne {${p.donne}} à tous les terrains)</span>`;
        if (p.mana && p.mana.length >= 2) label += ` <span style="color:#b26b00;" title="Produit ${p.mana.map(c => '{' + c + '}').join('')} d'un coup">(${p.bounce ? 'bounceland' : 'sol land'}, 2 manas)</span>`;
        const alerte = p.incertain && !p.verifie
            ? ` <span class="land-warn-icon" title="Interprété par défaut (${p.incertain}). Corrige la ligne si besoin ; coche OK une fois vérifié.">⚠️ <label><input type="checkbox" onchange="modifierProfil(${i}, 'verifie', this.checked)">OK</label></span>` : '';
        html += `<td>${label}${alerte}</td>`;
        html += `<td class="land-desc">${decrireProfil(p)}</td>`;
        html += `<td><input type="number" min="0" value="${p.qty}" onchange="modifierProfil(${i}, 'qty', this.value)"></td>`;
        html += `<td>${aComportementSpecial(p._special || p) ? `<input type="checkbox" ${p.simplifie ? '' : 'checked'} onchange="modifierProfil(${i}, 'special', this.checked)">` : ''}</td>`;
        html += `<td><select onchange="modifierProfil(${i}, 'tap', this.value)">`;
        ['never', 'maybe', 'always'].forEach(v => {
            html += `<option value="${v}" ${p.tap === v ? 'selected' : ''}>${v}</option>`;
        });
        html += `</select></td>`;
        html += `<td><input type="checkbox" ${p.conditional ? 'checked' : ''} onchange="modifierProfil(${i}, 'conditional', this.checked)"></td>`;
        html += `<td><input type="checkbox" ${p.snow ? 'checked' : ''} onchange="modifierProfil(${i}, 'snow', this.checked)"></td>`;
        ['W','U','B','R','G','C'].forEach(c => {
            html += `<td><input type="checkbox" class="color-check" ${p.colors.includes(c) ? 'checked' : ''} onchange="modifierProfilCouleur(${i}, '${c}', this.checked)"></td>`;
        });
        html += `</tr>`;
    });
    html += `</table>`;
    html += `<button class="btn btn-outline" style="margin-top:0.5rem;" onclick="reinitialiserProfils()">Réinitialiser les profils</button>`;
    html += `</details>`;

    html += `<div class="options-row">`;
    html += `<span class="seg">`;
    html += `<label><input type="radio" name="colorRole" value="play" ${currentRole === 'play' ? 'checked' : ''} onchange="changerRole('play')">Play</label>`;
    html += `<label><input type="radio" name="colorRole" value="draw" ${currentRole === 'draw' ? 'checked' : ''} onchange="changerRole('draw')">Draw</label>`;
    html += `</span><span class="seg">`;
    html += `<label title="Probabilité en tenant compte des mulligans (stratégie de l'onglet Terrains &amp; mulligans)"><input type="radio" name="probaMode" value="conditionnelle" ${probaMode === 'conditionnelle' ? 'checked' : ''} onchange="changerProbaMode('conditionnelle')">Avec mulligan</label>`;
    html += `<label title="Probabilité sur la main de 7 brute, sans jamais mulliganer"><input type="radio" name="probaMode" value="intersection" ${probaMode === 'intersection' ? 'checked' : ''} onchange="changerProbaMode('intersection')">Sans mulligan</label>`;
    html += `</span><span class="seg">`;
    html += `<label title="Rapide : donne une fourchette, borne basse (tout au pire) – borne haute (tout au mieux)"><input type="radio" name="calculMode" value="simplifie" ${calculMode !== 'profond' ? 'checked' : ''} onchange="changerCalculMode('simplifie')">Simple</label>`;
    html += `<label title="Plus lent : modélise chaque terrain (conditions, cycleurs, filter lands…)"><input type="radio" name="calculMode" value="profond" ${calculMode === 'profond' ? 'checked' : ''} onchange="changerCalculMode('profond')">Profond</label>`;
    html += `</span></div>`;

    html += `<div data-pane="sort">`;
    html += `<div class="mana-buttons">`;
    ['W','U','B','R','G','C','S'].forEach(c => {
        html += `<button class="mana-btn ${c}" onclick="ajouterSymbole('${c}')" title="${c}">${symbolManaHtml(c)}</button>`;
    });
    html += `<button class="mana-btn generic" onclick="ajouterSymbole('1')" title="Ajouter 1 générique">+1</button>`;
    html += `<button class="mana-btn minus" onclick="retirerGenerique()" title="Retirer 1 générique">-1</button>`;
    html += `</div>`;
    html += `<div class="cost-display" id="costDisplay"></div>`;
    html += `<div class="options-row"><label>Tour : <input type="number" class="turn-input" id="turnInput" min="1" max="8" value="${currentTurn}" onchange="changerTour(this.value)"></label></div>`;
    html += `<div class="color-result" id="colorResult"></div>`;
    html += `<div class="chart-container" id="chartContainer"></div>`;
    html += `</div>`;
    html += `<div data-pane="couts">`;
    html += `<p style="font-size:0.85rem; color:var(--muted); margin:0 0 0.5rem;">Probabilité de pouvoir payer chaque coût distinct du deck, tour par tour.</p>`;
    html += `<div id="costTableContainer"></div>`;
    html += `</div>`;

    panel.innerHTML = html;
    appliquerOnglet();
    renderCostDisplay();
    renderCostTable();
    calculerCout();
    renderChart();
}

// Onglets : « terrains » montre #result ; « sort » et « couts » montrent #colorAnalysis
// (en-tête commun + le volet data-pane correspondant). Pas d'onglets tant qu'aucun deck n'est analysé.
let ongletActif = 'terrains';

function changerOnglet(onglet) {
    ongletActif = onglet;
    appliquerOnglet();
    if (onglet !== 'terrains' && landProfiles && versionMulliganCalculee !== mulliganVersion) planifierCalculs();
}

function appliquerOnglet() {
    const tabs = document.getElementById('tabs');
    const panel = document.getElementById('colorAnalysis');
    const avecOnglets = !!landProfiles && panel.style.display !== 'none';
    tabs.hidden = !avecOnglets;
    document.getElementById('shareBtn').hidden = !avecOnglets;
    document.getElementById('result').hidden = avecOnglets && ongletActif !== 'terrains';
    panel.hidden = !avecOnglets || ongletActif === 'terrains';
    panel.querySelectorAll('[data-pane]').forEach(v => { v.hidden = v.dataset.pane !== ongletActif; });
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.onglet === ongletActif));
}

function renderCostDisplay() {
    const disp = document.getElementById('costDisplay');
    if (!disp) return;
    const colors = currentCost.filter(s => s !== '1');
    const genericCount = currentCost.filter(s => s === '1').length;
    let html = '';
    colors.forEach((sym) => {
        const idx = currentCost.indexOf(sym);
        html += `<span class="cost-symbol" onclick="retirerSymbole(${idx})" title="Cliquer pour retirer">${symbolManaHtml(sym)}</span>`;
    });
    if (genericCount > 0) {
        html += `<span class="cost-symbol generic" onclick="retirerGenerique()" title="Cliquer pour retirer 1 générique">${genericCount}</span>`;
    }
    if (currentCost.length === 0) {
        html = '<span style="color:#999; font-size:0.85rem;">Cliquez sur les boutons pour composer un coût</span>';
    }
    disp.innerHTML = html;
}

function ajouterSymbole(sym) {
    currentCost.push(sym);
    renderCostDisplay();
    calculerCout();
    renderChart();
    saveSettings();
}

function retirerSymbole(i) {
    currentCost.splice(i, 1);
    renderCostDisplay();
    calculerCout();
    renderChart();
    saveSettings();
}

function retirerGenerique() {
    const idx = currentCost.lastIndexOf('1');
    if (idx !== -1) {
        currentCost.splice(idx, 1);
        renderCostDisplay();
        calculerCout();
        renderChart();
        saveSettings();
    }
}

function changerTour(v) {
    currentTurn = Math.max(1, Math.min(8, parseInt(v) || 3));
    calculerCout();
    renderChart();
    saveSettings();
}

function changerRole(r) {
    currentRole = r;
    renderCostTable();
    calculerCout();
    renderChart();
    saveSettings();
}

function changerMdfcMode(mode) {
    mdfcMode = mode;
    if (landProfiles) {
        landProfiles.terrains.forEach(p => {
            if (p.isMDFC && !p.isCycleur && !p.isLandGrant && !p.isTithe) {
                if (mode === 'back') {
                    p.tap = p._orig.tap; p.conditional = p._orig.conditional; p.colors = [...p._orig.colors];
                } else {
                    p.tap = 'never'; p.conditional = false; p.colors = [];
                }
            }
        });
        if (deckStats && compteursModifies) {
            const baseLand = compteursModifies['Land'] - landProfiles.mdfcCount;
            compteursModifies['Land'] = baseLand + (mode === 'back' ? landProfiles.mdfcCount : 0);
        }
        invaliderCaches();
        renderColorAnalysis();
        if (deckStats) {
            const role = document.querySelector('input[name="role"]:checked')?.value || 'play';
            afficherResultats(role);
        }
        saveSettings();
    }
}

function changerProbaMode(mode) {
    probaMode = mode;
    renderCostTable();
    calculerCout();
    renderChart();
    saveSettings();
}

function changerCalculMode(mode) {
    calculMode = mode;
    invaliderCaches();
    renderCostTable();
    calculerCout();
    renderChart();
    saveSettings();
}

function modifierProfil(i, field, value) {
    const p = landProfiles.terrains[i];
    if (field === 'qty') p.qty = Math.max(0, parseInt(value) || 0);
    else if (field === 'tap') p.tap = value;
    else if (field === 'conditional') p.conditional = value;
    else if (field === 'snow') p.snow = value;
    else if (field === 'verifie') { p.verifie = value; return renderColorAnalysis(); }
    else if (field === 'special') {
        if (value) restaurerSpecial(p); else simplifierProfil(p);
    }
    recompterTerrains();
    invaliderCaches();
    renderColorAnalysis();
    saveSettings();
}

function recompterTerrains() {
    const somme = f => landProfiles.terrains.filter(f).reduce((s, p) => s + p.qty, 0);
    landProfiles.totalLand = somme(() => true);
    landProfiles.mdfcCount = somme(p => p.isMDFC && !p.isCycleur && !p.isLandGrant && !p.isTithe);
    landProfiles.cycleurCount = somme(p => p.isCycleur && !p.isTithe);
    landProfiles.titheCount = somme(p => p.isTithe);
    landProfiles.landGrantCount = somme(p => p.isLandGrant);
}

// Champs qui donnent à un terrain un comportement particulier (au-delà de « couleurs + tap »)
const CHAMPS_SPECIAUX = ['mana', 'bounce', 'city', 'solCond', 'donne', 'donneType', 'recherche', 'conditions', 'conditional', 'landcyclingCost', 'isCycleur', 'isTithe', 'isLandGrant'];
function aComportementSpecial(p) {
    return !!(p.mana && p.mana.length >= 2) || !!p.donne || !!p.recherche || !!p.conditions || p.conditional || p.tap === 'maybe' || p.isCycleur || p.isTithe || p.isLandGrant;
}
function simplifierProfil(p) {
    if (p.simplifie) return;
    p._special = {};
    CHAMPS_SPECIAUX.forEach(k => { p._special[k] = p[k]; });
    p._special.tap = p.tap;
    delete p.mana; delete p.bounce; delete p.city; delete p.solCond; delete p.donne; delete p.donneType; delete p.recherche;
    p.conditions = null; p.conditional = false; p.landcyclingCost = null;
    p.isCycleur = false; p.isTithe = false; p.isLandGrant = false;
    if (p.tap === 'maybe') p.tap = 'never';
    p.simplifie = true;
}
function restaurerSpecial(p) {
    if (!p.simplifie) return;
    Object.assign(p, p._special);
    delete p._special;
    p.simplifie = false;
}

function modifierProfilCouleur(i, color, checked) {
    const p = landProfiles.terrains[i];
    if (checked) { if (!p.colors.includes(color)) p.colors.push(color); }
    else { p.colors = p.colors.filter(c => c !== color); }
    invaliderCaches();
    renderColorAnalysis();
    saveSettings();
}

function reinitialiserProfils() {
    if (!landProfiles) return;
    landProfiles.terrains.forEach(p => {
        restaurerSpecial(p);
        p.qty = p._origQty ?? p.qty;
        p.tap = p._orig.tap;
        p.conditional = p._orig.conditional;
        p.colors = [...p._orig.colors];
        p.snow = p._orig.snow;
        p.landcyclingCost = p._orig.landcyclingCost;
    });
    invaliderCaches();
    renderColorAnalysis();
    saveSettings();
}

// ===================== CALCULS PROGRESSIFS =====================
// Le résultat du coût, la courbe et le tableau sont calculés en une seule passe découpée
// en petites étapes : la page reste réactive, le tableau se remplit au fur et à mesure,
// et un indicateur « Calcul en cours… » s'affiche si ça dure. Une nouvelle demande
// (changement de tour, de mode…) annule la passe en cours.
let generationCalcul = 0;
let timerCalcul = null;

function planifierCalculs() {
    if (timerCalcul) clearTimeout(timerCalcul);
    timerCalcul = setTimeout(() => { timerCalcul = null; lancerCalculs(); }, 30);
}
// Version de la stratégie de mulligan utilisée par le dernier calcul des couleurs :
// si elle a changé entre-temps, on recalcule en arrivant sur un onglet de couleurs.
let versionMulliganCalculee = -1;
function calculerCout() { planifierCalculs(); }
function renderChart() { planifierCalculs(); }
function renderCostTable() { planifierCalculs(); }

// Rend la main au navigateur (affichage + clics) avant de continuer
const rendreLaMain = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

async function lancerCalculs() {
    const gen = ++generationCalcul;
    versionMulliganCalculee = mulliganVersion;
    const coutCourant = landProfiles && currentCost.length > 0 ? currentCost.slice() : null;

    const resDiv = document.getElementById('colorResult');
    const chart = document.getElementById('chartContainer');
    if (resDiv) {
        if (!landProfiles) resDiv.textContent = 'Pas de données.';
        else if (!coutCourant) resDiv.textContent = 'Composez un coût en cliquant sur les boutons.';
        else resDiv.innerHTML = '<span class="calc-pending">Calcul en cours…</span>';
    }
    if (chart && !coutCourant) chart.innerHTML = '';

    const cellules = construireTableauCouts();
    const total = (coutCourant ? 8 : 0) + cellules.length;
    if (total === 0) { masquerChargement(); return; }

    let fait = 0;
    afficherChargement('Calcul en cours… 0 %');
    await rendreLaMain();
    if (gen !== generationCalcul) return;
    let dernierePause = performance.now();

    // Après chaque case : on rend la main toutes les ~40 ms. false = passe annulée.
    const avancer = async () => {
        fait++;
        if (performance.now() - dernierePause < 40) return true;
        afficherChargement(`Calcul en cours… ${Math.round(fait / total * 100)} %`);
        await rendreLaMain();
        dernierePause = performance.now();
        return gen === generationCalcul;
    };

    if (coutCourant) {
        const res = {};
        const ordre = [currentTurn, 1, 2, 3, 4, 5, 6, 7, 8].filter((t, i, a) => a.indexOf(t) === i);
        for (const t of ordre) {
            res[t] = calculerBornes(coutCourant, t);
            if (t === currentTurn) afficherResultatCout(res[t]);
            if (!(await avancer())) return;
        }
        dessinerCourbe([1, 2, 3, 4, 5, 6, 7, 8].map(t => ({ t, ...res[t].affiche })));
    }

    for (const c of cellules) {
        const b = calculerBornes(c.symbols, c.t).affiche;
        c.td.textContent = formaterPlage(b.lo, b.hi, '');
        if (b.hi - b.lo >= 0.0005) c.td.classList.add('plage');
        c.td.classList.remove('calc-pending');
        if (!(await avancer())) return;
    }
    masquerChargement();
}

// Mode simple : borne basse (pessimiste) et borne haute (optimiste).
// Mode profond : une seule valeur (lo = hi).
// Renvoie { affiche: {lo, hi} selon probaMode, autre: {lo, hi} pour l'autre probaMode }
function calculerBornes(cost, t) {
    let bas, haut;
    if (calculMode === 'profond') {
        bas = haut = calculerProbabiliteCout(cost, t, currentRole, 'profond');
    } else {
        bas = calculerProbabiliteCout(cost, t, currentRole, 'pessimiste');
        haut = calculerProbabiliteCout(cost, t, currentRole, 'optimiste');
    }
    const cond = { lo: bas.probaCond, hi: haut.probaCond };
    const inter = { lo: bas.proba, hi: haut.proba };
    return probaMode === 'conditionnelle' ? { affiche: cond, autre: inter } : { affiche: inter, autre: cond };
}

function formaterPlage(lo, hi, suffixe) {
    if (hi - lo < 0.0005) return `${(hi * 100).toFixed(1)}${suffixe}`;
    return `${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}${suffixe}`;
}

function afficherResultatCout({ affiche, autre }) {
    const resDiv = document.getElementById('colorResult');
    if (!resDiv) return;
    const otherLabel = probaMode === 'conditionnelle' ? 'sans mulligan' : 'avec mulligan';
    const note = calculMode === 'profond' ? '' : '<br><span class="cond">Mode simple : fourchette entre le pire et le meilleur cas.</span>';
    resDiv.innerHTML = `Probabilité de lancer <strong>${formaterCout(currentCost)}</strong> au tour ${currentTurn} (${currentRole}) : <span class="big">${formaterPlage(affiche.lo, affiche.hi, ' %')}</span><br><span class="cond">(${otherLabel} : ${formaterPlage(autre.lo, autre.hi, ' %')})</span>${note}`;
}

function dessinerCourbe(points) {
    const container = document.getElementById('chartContainer');
    if (!container) return;
    const width = 420, height = 180;
    const padL = 40, padR = 15, padT = 15, padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const x = (t) => padL + (t - 1) * (plotW / 7);
    const y = (p) => padT + (1 - p) * plotH;
    const avecPlage = points.some(pt => pt.hi - pt.lo >= 0.0005);

    let svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block;">`;
    for (let i = 0; i <= 4; i++) {
        const gy = padT + i * (plotH / 4);
        svg += `<line x1="${padL}" y1="${gy}" x2="${width - padR}" y2="${gy}" stroke="currentColor" stroke-opacity="0.15" stroke-width="1"/>`;
        svg += `<text x="${padL - 5}" y="${gy + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.7">${(100 - i * 25)}%</text>`;
    }
    for (let t = 1; t <= 8; t++) {
        svg += `<text x="${x(t)}" y="${height - 10}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.7">T${t}</text>`;
    }
    const ligne = key => points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${x(pt.t)} ${y(pt[key])}`).join(' ');
    if (avecPlage) {
        // Bande entre borne basse et borne haute
        const bande = points.map(pt => `${x(pt.t)},${y(pt.hi)}`).concat(points.slice().reverse().map(pt => `${x(pt.t)},${y(pt.lo)}`)).join(' ');
        svg += `<polygon points="${bande}" fill="var(--btn-primary)" fill-opacity="0.18" stroke="none"/>`;
        svg += `<path d="${ligne('lo')}" fill="none" stroke="var(--btn-primary)" stroke-width="1.5" stroke-dasharray="4 3"/>`;
    }
    svg += `<path d="${ligne('hi')}" fill="none" stroke="var(--btn-primary)" stroke-width="2"/>`;
    points.forEach(pt => {
        const texte = `Tour ${pt.t} : ${formaterPlage(pt.lo, pt.hi, ' %')}`;
        svg += `<circle cx="${x(pt.t)}" cy="${y(pt.hi)}" r="4" fill="var(--btn-primary)" stroke="var(--card-bg)" stroke-width="2"/>`;
        if (avecPlage) svg += `<circle cx="${x(pt.t)}" cy="${y(pt.lo)}" r="3" fill="var(--card-bg)" stroke="var(--btn-primary)" stroke-width="1.5"/>`;
        svg += `<rect x="${x(pt.t) - 10}" y="${padT}" width="20" height="${plotH}" fill="transparent" style="cursor:pointer;" onmouseover="showTooltip(event, '${texte}')" onmouseout="hideTooltip()"/>`;
    });
    svg += `</svg>`;
    container.innerHTML = svg;
}

function showTooltip(e, text) {
    hideTooltip();
    const tip = document.createElement('div');
    tip.className = 'chart-tooltip';
    tip.id = 'chartTooltip';
    tip.textContent = text;
    document.body.appendChild(tip);
    const rect = e.target.getBoundingClientRect();
    tip.style.left = (rect.left + window.scrollX + 10) + 'px';
    tip.style.top = (rect.top + window.scrollY - 10) + 'px';
}

function hideTooltip() {
    const tip = document.getElementById('chartTooltip');
    if (tip) tip.remove();
}

// Construit le tableau par coût avec des cases « … » à calculer ; renvoie ces cases.
function construireTableauCouts() {
    const container = document.getElementById('costTableContainer');
    if (!container || !colorDeck || !landProfiles) return [];

    const costMap = {};
    colorDeck.forEach(c => {
        if (!c.manaCost) return;
        if (!costMap[c.manaCost]) costMap[c.manaCost] = 0;
        costMap[c.manaCost] += c.qty;
    });

    const costs = Object.keys(costMap).filter(cost => /[WUBRGSC]/.test(cost)).map(cost => ({
        cost, qty: costMap[cost], cmc: cmcFromCost(cost), symbols: parseCost(cost),
    })).filter(c => c.symbols.length > 0);

    costs.sort((a, b) => {
        if (a.cmc !== b.cmc) return a.cmc - b.cmc;
        return comparerCouts(a.symbols, b.symbols);
    });

    const dedup = {};
    costs.forEach(c => {
        const key = c.symbols.map(s => Array.isArray(s) ? s.join('') : s).sort().join('');
        if (!dedup[key]) dedup[key] = { ...c, qty: 0 };
        dedup[key].qty += c.qty;
    });
    const costsUniques = Object.values(dedup);
    const limited = costsUniques.slice(0, 30);

    let html = `<table class="cost-table"><tr><th class="cost-cell">Coût</th><th>Qté</th>`;
    for (let t = 1; t <= 8; t++) html += `<th>Tour ${t}</th>`;
    html += `</tr>`;
    limited.forEach((c, i) => {
        html += `<tr><td class="cost-cell">${formaterCout(c.symbols)}</td><td>${c.qty}</td>`;
        for (let t = 1; t <= 8; t++) {
            if (c.cmc > t) html += `<td>0.0</td>`;
            else html += `<td class="calc-pending" data-ligne="${i}" data-tour="${t}">…</td>`;
        }
        html += `</tr>`;
    });
    html += `</table>`;
    if (costsUniques.length > 30) {
        html += `<p style="font-size:0.8rem; color:#666;">${costsUniques.length - 30} autres coûts non affichés.</p>`;
    }
    container.innerHTML = html;

    // Ordre de calcul : tour par tour, pour que le tableau se remplisse de gauche à droite
    const cellules = [];
    container.querySelectorAll('td.calc-pending').forEach(td => {
        cellules.push({ td, t: parseInt(td.dataset.tour), symbols: limited[parseInt(td.dataset.ligne)].symbols });
    });
    cellules.sort((a, b) => a.t - b.t);
    return cellules;
}

function cmcFromCost(cost) {
    const m = cost.match(/\{([^}]+)\}/g) || [];
    let cmc = 0;
    m.forEach(sym => {
        const s = sym.slice(1, -1);
        if (s === 'X') return;
        if (['W','U','B','R','G','C','S'].includes(s)) cmc += 1;
        else if (/^\d+$/.test(s)) cmc += parseInt(s);
        else if (s.includes('/')) { if (s.includes('P')) return; cmc += 1; }
    });
    return cmc;
}

function parseCost(cost) {
    const m = cost.match(/\{([^}]+)\}/g) || [];
    const symbols = [];
    m.forEach(sym => {
        const s = sym.slice(1, -1);
        if (s === 'X') return;
        if (['W','U','B','R','G','C','S'].includes(s)) symbols.push(s);
        else if (/^\d+$/.test(s)) { const n = parseInt(s); for (let i = 0; i < n; i++) symbols.push('1'); }
        else if (s.includes('/')) {
            if (s.includes('P')) return;
            const parts = s.split('/');
            if (parts.every(p => ['W','U','B','R','G','C'].includes(p))) symbols.push(parts);
            else if (['W','U','B','R','G','C'].includes(parts[0])) symbols.push(parts[0]);
        }
    });
    return symbols;
}

function comparerCouts(a, b) {
    const ordre = { 'C': 1, 'W': 2, 'U': 3, 'B': 4, 'R': 5, 'G': 6, 'S': 7 };
    const norm = arr => arr.map(s => Array.isArray(s) ? (ordre[s[0]] || 9) : (/^\d+$/.test(s) ? 0 : (ordre[s] || 9))).sort((x, y) => x - y);
    const fa = norm(a), fb = norm(b);
    for (let i = 0; i < Math.max(fa.length, fb.length); i++) {
        const va = fa[i] ?? -1, vb = fb[i] ?? -1;
        if (va !== vb) return va - vb;
    }
    return 0;
}

function afficherResultats(role) {
    if (!deckStats) return;
    const { compteurs, totalCartes, typesRecherches, data } = deckStats;
    const resultDiv = document.getElementById('result');
    const isDraw = role === 'draw';

    function combinaison(n, k) {
        if (k < 0 || k > n) return 0;
        if (k === 0 || k === n) return 1;
        let result = 1;
        for (let i = 1; i <= k; i++) result = result * (n - k + i) / i;
        return result;
    }

    const compteursActuels = compteursModifies || compteurs;
    const N = totalCartes;

    let K, landInfoHtml = '';
    if (landProfiles) {
        const pure = landProfiles.totalLand - landProfiles.mdfcCount - landProfiles.cycleurCount - landProfiles.titheCount - landProfiles.landGrantCount;
        K = landProfiles.totalLand;
        landInfoHtml = `${pure}`;
        if (landProfiles.mdfcCount > 0) landInfoHtml += ` + ${landProfiles.mdfcCount} (MDFC)`;
        if (landProfiles.cycleurCount > 0) landInfoHtml += ` + ${landProfiles.cycleurCount} (cycleurs)`;
        if (landProfiles.titheCount > 0) landInfoHtml += ` + ${landProfiles.titheCount} (Tithe)`;
        if (landProfiles.landGrantCount > 0) landInfoHtml += ` + ${landProfiles.landGrantCount} (Land Grant)`;
        landInfoHtml += ` = ${K}`;
    } else {
        K = compteursActuels['Land'];
        landInfoHtml = `${K}`;
    }

    const minInput = document.getElementById('mulliganMin');
    const maxInput = document.getElementById('mulliganMax');
    const minGarde = minInput ? parseInt(minInput.value) : 2;
    const maxGarde = maxInput ? parseInt(maxInput.value) : 5;
    const seuilTerrains = 3;

    function terrainsGardes(x, remises, keep) {
        let g;
        if (x > seuilTerrains) {
            const terrainsARemettre = Math.min(remises, x - seuilTerrains);
            g = x - terrainsARemettre;
        } else g = x;
        return Math.min(g, keep);
    }

    const mulliganProbs = [];
    const distConds = [];
    let probaToutRejete = 1;

    for (let m = 1; m <= 4; m++) {
        const keep = 8 - m;
        const remises = m - 1;
        const distBrute = {};
        for (let x = 0; x <= 7; x++) {
            const probaX = combinaison(K, x) * combinaison(N - K, 7 - x) / combinaison(N, 7);
            if (probaX === 0) continue;
            const g = terrainsGardes(x, remises, keep);
            distBrute[g] = (distBrute[g] || 0) + probaX;
        }

        let probaValide, distCond;
        if (m < 4) {
            probaValide = 0;
            const distValide = {};
            for (const gStr in distBrute) {
                const g = parseInt(gStr);
                if (g >= minGarde && g <= maxGarde) {
                    probaValide += distBrute[gStr];
                    distValide[gStr] = distBrute[gStr];
                }
            }
            distCond = {};
            if (probaValide > 0) for (const gStr in distValide) distCond[gStr] = distValide[gStr] / probaValide;
        } else {
            let somme = 0;
            for (const gStr in distBrute) somme += distBrute[gStr];
            distCond = {};
            for (const gStr in distBrute) distCond[gStr] = distBrute[gStr] / somme;
            probaValide = 0;
            for (const gStr in distBrute) {
                const g = parseInt(gStr);
                if (g >= minGarde && g <= maxGarde) probaValide += distBrute[gStr];
            }
        }

        let probaGarder;
        if (m < 4) {
            probaGarder = probaToutRejete * probaValide;
            probaToutRejete *= (1 - probaValide);
        } else probaGarder = probaToutRejete;

        mulliganProbs.push({ m, keep, probaGarder, probaValide });
        distConds.push(distCond);
    }

    const distFinale = {};
    for (let m = 1; m <= 4; m++) {
        const probaGarder = mulliganProbs[m - 1].probaGarder;
        const distCond = distConds[m - 1];
        for (const gStr in distCond) distFinale[gStr] = (distFinale[gStr] || 0) + probaGarder * distCond[gStr];
    }
    const tableauMainGardee = [];
    for (let k = 0; k <= 7; k++) tableauMainGardee.push({ k, proba: distFinale[k] || 0 });

    const maxTerrains = 8, maxTours = 8;
    const tableauDouble = [];
    for (let k = 1; k <= maxTerrains; k++) {
        const ligne = [];
        for (let t = 1; t <= maxTours; t++) {
            if (k > t) { ligne.push(null); continue; }
            let probaMoyenne = 0;
            for (let m = 1; m <= 4; m++) {
                const keep = 8 - m;
                const probaGarder = mulliganProbs[m - 1].probaGarder;
                if (probaGarder === 0) continue;
                const distCond = distConds[m - 1];
                const nPioches = isDraw ? t : (t - 1);
                for (const gStr in distCond) {
                    const g = parseInt(gStr);
                    const probaG = distCond[gStr];
                    const seuil = k - g;
                    let probaY;
                    if (seuil <= 0) probaY = 1;
                    else {
                        let probaYMoins = 0;
                        for (let y = 0; y <= Math.min(seuil - 1, nPioches); y++) {
                            const num = combinaison(K - g, y) * combinaison((N - keep) - (K - g), nPioches - y);
                            const den = combinaison(N - keep, nPioches);
                            if (den > 0) probaYMoins += num / den;
                        }
                        probaY = 1 - probaYMoins;
                    }
                    probaMoyenne += probaGarder * probaG * probaY;
                }
            }
            ligne.push(probaMoyenne);
        }
        tableauDouble.push({ terrains: k, probas: ligne });
    }

    deckStats.mulliganData = { mulliganProbs, distConds, K, N };

    mulliganVersion++;

    let html = `<strong>Deck :</strong> ${data.name || 'Sans nom'}<br>`;
    if (deckStats.commander) {
        html += `<strong>Commander :</strong> ${deckStats.commander.nom}${deckStats.commander.typeLine ? ` <span style="color:#666;">(${deckStats.commander.typeLine})</span>` : ''}<br>`;
    }
    const formatAffiche = data.format ? data.format.charAt(0).toUpperCase() + data.format.slice(1) : 'Inconnu';
    html += `<strong>Format :</strong> ${formatAffiche}<br><br>`;
    html += `<strong>Total Mainboard :</strong> ${totalCartes} cartes<br>`;
    html += `<strong>Terrains :</strong> ${landInfoHtml}<br><br>`;
    html += `<div class="type-editor"><strong>Nombre de cartes par type :</strong><table><tr><th>Type</th><th>Nombre</th></tr>`;
    typesRecherches.forEach(type => {
        const val = compteursActuels[type] || 0;
        html += `<tr><td>${type}</td><td><input type="number" min="0" max="${N}" value="${val}" onchange="modifierCompteur('${type}', this.value)"></td></tr>`;
    });
    html += `</table></div>`;

    html += `<div class="mdfc-toggle"><strong>MDFC comptés comme :</strong> <span class="seg">`;
    html += `<label title="Face arrière"><input type="radio" name="mdfcModeTop" value="back" ${mdfcMode === 'back' ? 'checked' : ''} onchange="changerMdfcMode('back')">Terrains</label>`;
    html += `<label title="Face avant"><input type="radio" name="mdfcModeTop" value="front" ${mdfcMode === 'front' ? 'checked' : ''} onchange="changerMdfcMode('front')">Sorts</label>`;
    html += `</span></div>`;

    html += `<div class="mulligan-controls"><span>On garde une main entre</span>`;
    html += `<input type="number" id="mulliganMin" min="0" max="7" value="${minGarde}" onchange="afficherResultats('${isDraw ? 'draw' : 'play'}')">`;
    html += `<span>et</span>`;
    html += `<input type="number" id="mulliganMax" min="0" max="7" value="${maxGarde}" onchange="afficherResultats('${isDraw ? 'draw' : 'play'}')">`;
    html += `<span>terrains</span></div>`;

    html += `<div class="proba-valid">Probabilité qu'une main de 7 respecte ces conditions : <strong>${(mulliganProbs[0].probaValide * 100).toFixed(1)} %</strong></div>`;

    html += `<div class="table-title">Probabilité que la main gardée contienne k terrains :</div><table><tr><th>Terrains</th><th>Probabilité</th></tr>`;
    tableauMainGardee.forEach(({ k, proba }) => { html += `<tr><td>${k}</td><td>${(proba * 100).toFixed(1)} %</td></tr>`; });
    html += `</table>`;

    html += `<div class="strategy">Stratégie de défausse : si la main contient plus de ${seuilTerrains} terrains, on remet des terrains en dessous (sans descendre sous ${seuilTerrains}) ; sinon on remet des non-terrains.</div>`;

    html += `<div class="table-title">Probabilités de mulligan (on garde forcément la 4e main) :</div><table><tr><th>Main</th><th>Cartes gardées</th><th>P(garder cette main)</th></tr>`;
    mulliganProbs.forEach(({ m, keep, probaGarder }) => { html += `<tr><td>${m}</td><td>${keep}</td><td>${(probaGarder * 100).toFixed(1)} %</td></tr>`; });
    html += `</table>`;

    html += `<div class="role-selector"><span class="seg">`;
    html += `<label><input type="radio" name="role" value="play" ${!isDraw ? 'checked' : ''} onchange="afficherResultats('play')">Play</label>`;
    html += `<label><input type="radio" name="role" value="draw" ${isDraw ? 'checked' : ''} onchange="afficherResultats('draw')">Draw</label></span></div>`;

    html += `<div class="table-title">Probabilité d'avoir joué k terrains au tour t (deck de ${N} cartes, ${landInfoHtml} terrains, ${isDraw ? 'Draw' : 'Play'}) :</div><table>`;
    html += `<tr><th class="corner-cell">Terrains \\ Tours</th>`;
    for (let t = 1; t <= maxTours; t++) html += `<th>Tour ${t}</th>`;
    html += `</tr>`;
    tableauDouble.forEach(({ terrains, probas }) => {
        html += `<tr><th>${terrains} terrains</th>`;
        probas.forEach(p => { html += p === null ? `<td></td>` : `<td>${(p * 100).toFixed(1)}</td>`; });
        html += `</tr>`;
    });
    html += `</table>`;

    resultDiv.innerHTML = html;
}

function modifierCompteur(type, valeur) {
    if (!compteursModifies) return;
    const val = parseInt(valeur);
    if (isNaN(val) || val < 0) return;
    compteursModifies[type] = val;
    const role = document.querySelector('input[name="role"]:checked')?.value || 'play';
    afficherResultats(role);
    saveSettings();
}

window.addEventListener('DOMContentLoaded', () => {
    // Un lien de partage (#d=…) passe avant la sauvegarde locale
    if (location.hash.startsWith('#d=')) ouvrirLienPartage();
    else loadSettings();
});
