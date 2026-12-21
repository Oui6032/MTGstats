// Analyseur — chargement du deck (Moxfield, texte), données Scryfall et reconnaissance des terrains.

async function analyserDeck() {
    const input = document.getElementById('deckUrl').value.trim();
    const resultDiv = document.getElementById('result');
    changerOnglet('terrains');
    resultDiv.textContent = 'Chargement...';
    resultDiv.classList.remove('error');
    saveSettings();

    const match = input.match(/decks\/([a-zA-Z0-9_-]+)/);
    if (!match) {
        resultDiv.textContent = 'Erreur : Lien Moxfield invalide.';
        resultDiv.classList.add('error');
        return;
    }
    const deckId = match[1];
    dernierDeck = { url: input };
    const apiUrl = `https://moxfield-proxy.oui6032.workers.dev/?deckId=${deckId}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
        const response = await fetch(apiUrl, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (!response.ok) throw new Error(`Erreur HTTP ${response.status} (le deck est-il public ?)`);
        const data = await response.json();
        const mainboard = data.boards?.mainboard?.cards || {};
        const cartesMoxfield = [];
        for (const key in mainboard) {
            const entry = mainboard[key];
            const qty = entry.quantity || 1;
            const nom = entry.card?.name || key;
            const nomFront = nom.includes('//') ? nom.split('//')[0].trim() : nom;
            cartesMoxfield.push({ nom, qty, nomFront });
        }

        resultDiv.textContent = 'Récupération des données via Scryfall...';
        const typeMap = await fetchTypesFromScryfall(cartesMoxfield.map(c => ({ nom: c.nom, nomComplet: c.nom, nomFront: c.nomFront })));

        const typesRecherches = ['Battle', 'Planeswalker', 'Creature', 'Sorcery', 'Instant', 'Artifact', 'Enchantment', 'Land'];
        const compteurs = {};
        typesRecherches.forEach(t => compteurs[t] = 0);
        let totalCartes = 0;
        const cartes = [];

        for (const c of cartesMoxfield) {
            const info = typeMap[c.nom] || typeMap[c.nomFront] || null;
            const typeLine = info ? info.typeLine : '';
            totalCartes += c.qty;

            let isMDFC = false;
            let backCard = null;
            if (info && info.card && info.card.card_faces && info.card.card_faces.length > 1) {
                const backType = (info.card.card_faces[1].type_line || '').toLowerCase();
                if (/\bland\b/.test(backType)) {
                    isMDFC = true;
                    backCard = info.card.card_faces[1];
                }
            }

            const nomNorm = normaliserNom(c.nom);
            const isCycleur = estCycleurLotr(nomNorm);
            const isTithe = nomNorm === 'tithe';
            const isLandGrant = nomNorm === 'land grant';

            typesRecherches.forEach(type => {
                if (new RegExp(`\\b${type}\\b`, 'i').test(typeLine)) compteurs[type] += c.qty;
            });

            cartes.push({
                nom: c.nom, qty: c.qty,
                card: info ? info.card : null,
                typeLine: typeLine,
                isMDFC, backCard,
                isCycleur: isCycleur || isTithe,
                isTithe, isLandGrant,
            });
        }

        deckStats = { compteurs, totalCartes, typesRecherches, data };
        compteursModifies = { ...compteurs };
        afficherResultats('play');
        await preparerAnalyseCouleurs(cartes, 'scryfall', null);
    } catch (error) {
        clearTimeout(timeoutId);
        console.error('Erreur détaillée :', error);
        if (error.name === 'AbortError') {
            resultDiv.textContent = `Erreur : Délai dépassé (8s). La requête vers Moxfield n'a pas abouti.`;
        } else if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
            resultDiv.textContent = `Erreur : Impossible de joindre l'API Moxfield.`;
        } else {
            resultDiv.textContent = `Erreur : ${error.message}`;
        }
        resultDiv.classList.add('error');
    }
}

function detecterSection(l) {
    const s = l.trim().toLowerCase().replace(/[:.]$/, '');
    if (/^(commander|commandant)$/.test(s)) return 'commander';
    if (/^sideboard$/.test(s)) return 'sideboard';
    if (/^(deck|mainboard|main|decklist)$/.test(s)) return 'main';
    return null;
}

function parseCarte(l) {
    const m = l.match(/^(\d+)\s+(.+)$/);
    if (!m) return null;
    const qty = parseInt(m[1]);
    let nom = m[2].trim();
    nom = nom.replace(/\s+\([A-Z0-9]+\)\s+\S+$/i, '').trim();
    let nomFront = nom;
    let nomComplet = nom;
    const dfcMatch = nom.match(/^(.+?)\s*(\/\/|\/)\s*(.+)$/);
    if (dfcMatch) {
        nomFront = dfcMatch[1].trim();
        nomComplet = `${dfcMatch[1].trim()} // ${dfcMatch[3].trim()}`;
    }
    return { qty, nom: nomFront, nomComplet, nomFront };
}

function parserDeckTxt(txt) {
    const lignes = txt.split(/\r?\n/);
    let section = 'main';
    const cartesMain = [];
    const cartesSideboard = [];
    let commander = null;
    for (let i = 0; i < lignes.length; i++) {
        const l = lignes[i].trim();
        if (!l) continue;
        const nouvelleSection = detecterSection(l);
        if (nouvelleSection) { section = nouvelleSection; continue; }
        const carte = parseCarte(l);
        if (!carte) continue;
        if (section === 'commander') { if (!commander) commander = carte; continue; }
        if (section === 'sideboard') { cartesSideboard.push(carte); continue; }
        cartesMain.push(carte);
    }
    return { cartesMain, cartesSideboard, commander };
}

function detecterCommanderIsole(txt) {
    const lignes = txt.split(/\r?\n/);
    let enSideboard = false;
    const sideboardLignes = [];
    for (const ligne of lignes) {
        const l = ligne.trim();
        const sec = detecterSection(l);
        if (sec === 'sideboard') { enSideboard = true; continue; }
        if (sec === 'main') { enSideboard = false; continue; }
        if (enSideboard) sideboardLignes.push(l);
    }
    const groupes = [];
    let courant = [];
    for (const l of sideboardLignes) {
        if (!l) {
            if (courant.length > 0) { groupes.push(courant); courant = []; }
            continue;
        }
        const c = parseCarte(l);
        if (c) courant.push(c);
    }
    if (courant.length > 0) groupes.push(courant);
    const candidats = [];
    groupes.forEach(g => { if (g.length === 1 && g[0].qty === 1) candidats.push(g[0]); });
    return candidats;
}

async function analyserTxt() {
    const txt = document.getElementById('deckTxt').value;
    const resultDiv = document.getElementById('result');
    changerOnglet('terrains');
    if (!txt.trim()) { resultDiv.textContent = 'Collez une decklist.'; return; }
    saveSettings();
    const { cartesMain, cartesSideboard, commander } = parserDeckTxt(txt);
    dernierDeck = { txt };
    if (cartesMain.length === 0 && cartesSideboard.length === 0) {
        resultDiv.textContent = 'Aucune carte reconnue.';
        resultDiv.classList.add('error');
        return;
    }
    if (commander) {
        await finaliserAnalyseTxt(cartesMain, commander);
        document.getElementById('deckTxt').value = '';
        return;
    }
    const candidats = detecterCommanderIsole(txt);
    if (candidats.length === 0) {
        await finaliserAnalyseTxt(cartesMain, null);
        document.getElementById('deckTxt').value = '';
        return;
    }
    const voulu = commanderVoulu && candidats.find(c => c.nom === commanderVoulu);
    if (voulu) {
        dernierDeck.cmd = voulu.nom;
        await finaliserAnalyseTxt(cartesMain, voulu);
        document.getElementById('deckTxt').value = '';
        return;
    }
    if (candidats.length === 1) {
        await finaliserAnalyseTxt(cartesMain, candidats[0]);
        document.getElementById('deckTxt').value = '';
        return;
    }
    afficherChoixCommander(candidats, cartesMain, cartesSideboard);
}

function afficherChoixCommander(candidats, cartesMain, cartesSideboard) {
    const resultDiv = document.getElementById('result');
    let html = `<div class="commander-choice">`;
    html += `<div class="choice-title">Plusieurs commandants possibles dans le sideboard. Choisissez-en un :</div>`;
    candidats.forEach((c, i) => {
        html += `<label><input type="radio" name="commanderChoice" value="${i}"> ${c.nom}</label>`;
    });
    html += `<button onclick="validerChoixCommander(${JSON.stringify(candidats).replace(/"/g, '&quot;')}, ${JSON.stringify(cartesMain).replace(/"/g, '&quot;')}, ${JSON.stringify(cartesSideboard).replace(/"/g, '&quot;')})">Valider</button>`;
    html += `</div>`;
    resultDiv.innerHTML = html;
}

async function validerChoixCommander(candidats, cartesMain, cartesSideboard) {
    const sel = document.querySelector('input[name="commanderChoice"]:checked');
    if (!sel) { alert('Choisissez un commandant.'); return; }
    const idx = parseInt(sel.value);
    const choix = candidats[idx];
    if (dernierDeck) dernierDeck.cmd = choix.nom;
    await finaliserAnalyseTxt(cartesMain, choix);
    document.getElementById('deckTxt').value = '';
}

async function finaliserAnalyseTxt(cartesMain, commander) {
    const resultDiv = document.getElementById('result');
    resultDiv.textContent = 'Récupération des types via Scryfall...';
    resultDiv.classList.remove('error');
    const toutesCartes = cartesMain.slice();
    if (commander) toutesCartes.push(commander);
    let typeMap;
    try { typeMap = await fetchTypesFromScryfall(toutesCartes); }
    catch (e) { resultDiv.textContent = `Erreur Scryfall : ${e.message}`; resultDiv.classList.add('error'); return; }

    const typesRecherches = ['Battle', 'Planeswalker', 'Creature', 'Sorcery', 'Instant', 'Artifact', 'Enchantment', 'Land'];
    const compteurs = {};
    typesRecherches.forEach(t => compteurs[t] = 0);
    let totalCartes = 0;
    const nonTrouvees = [];
    const cartes = [];

    for (const c of cartesMain) {
        totalCartes += c.qty;
        const info = typeMap[c.nomComplet] || typeMap[c.nom] || null;
        const typeLine = info ? info.typeLine : '';
        if (!typeLine) nonTrouvees.push(c.nom);
        let isMDFC = false;
        let backCard = null;
        if (info && info.card && info.card.card_faces && info.card.card_faces.length > 1) {
            const backType = (info.card.card_faces[1].type_line || '').toLowerCase();
            if (/\bland\b/.test(backType)) { isMDFC = true; backCard = info.card.card_faces[1]; }
        }
        const nomNorm = normaliserNom(c.nom);
        const isCycleur = estCycleurLotr(nomNorm);
        const isTithe = nomNorm === 'tithe';
        const isLandGrant = nomNorm === 'land grant';
        typesRecherches.forEach(type => { if (new RegExp(`\\b${type}\\b`, 'i').test(typeLine)) compteurs[type] += c.qty; });
        cartes.push({ nom: c.nom, qty: c.qty, card: info ? info.card : null, typeLine, isMDFC, backCard, isCycleur: isCycleur || isTithe, isTithe, isLandGrant });
    }

    let commanderTypeLine = '';
    let commanderCard = null;
    if (commander) {
        const info = typeMap[commander.nomComplet] || typeMap[commander.nom] || null;
        commanderTypeLine = info ? info.typeLine : '';
        commanderCard = info ? info.card : null;
        if (!commanderTypeLine) nonTrouvees.push(commander.nom);
    }

    const format = commander ? 'commander' : 'inconnu';
    const nomDeck = commander ? `Decklist TXT (${commander.nom})` : 'Decklist TXT';

    deckStats = {
        compteurs, totalCartes, typesRecherches,
        data: { name: nomDeck, format },
        commander: commander ? { nom: commander.nom, typeLine: commanderTypeLine, card: commanderCard } : null,
    };
    compteursModifies = { ...compteurs };
    afficherResultats('play');
    await preparerAnalyseCouleurs(cartes, 'scryfall', commander);
    if (nonTrouvees.length > 0) {
        const note = document.createElement('div');
        note.className = 'error'; note.style.marginTop = '0.5rem';
        note.textContent = `⚠️ Cartes non reconnues : ${nonTrouvees.join(', ')}`;
        document.getElementById('result').prepend(note);
    }
}

// Cache Scryfall pour la session (onglet du navigateur) : une carte déjà téléchargée n'est
// plus redemandée, même après un rechargement de la page. Effacé à la fermeture de l'onglet.
// On ne garde que les champs utilisés, pour rester loin de la limite de sessionStorage.
const CLE_CACHE_SCRYFALL = 'mtgstats_scryfall_session';
let cacheScryfall = null; // nom demandé → carte allégée, ou null si Scryfall ne la connaît pas
function chargerCacheScryfall() {
    if (cacheScryfall) return cacheScryfall;
    try { cacheScryfall = JSON.parse(sessionStorage.getItem(CLE_CACHE_SCRYFALL) || '{}'); } catch (e) { cacheScryfall = {}; }
    return cacheScryfall;
}
function sauverCacheScryfall() {
    try { sessionStorage.setItem(CLE_CACHE_SCRYFALL, JSON.stringify(cacheScryfall)); } catch (e) { /* plein : tant pis */ }
}
function alleger(card) {
    const champs = f => ({ name: f.name, type_line: f.type_line, oracle_text: f.oracle_text, mana_cost: f.mana_cost });
    const c = { name: card.name, type_line: card.type_line, oracle_text: card.oracle_text, mana_cost: card.mana_cost,
        produced_mana: card.produced_mana, color_identity: card.color_identity };
    if (card.card_faces) c.card_faces = card.card_faces.map(champs);
    return c;
}

async function fetchTypesFromScryfall(cartes) {
    const cache = chargerCacheScryfall();
    const demandes = new Set();
    cartes.forEach(c => [c.nomComplet, c.nom, c.nomFront].filter(Boolean).forEach(n => demandes.add(n)));
    const aTelecharger = [...demandes].filter(n => !(n in cache));
    for (let i = 0; i < aTelecharger.length; i += 75) {
        const batch = aTelecharger.slice(i, i + 75);
        const resp = await fetch('https://api.scryfall.com/cards/collection', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifiers: batch.map(name => ({ name })) }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        const trouvees = {};
        (data.data || []).forEach(card => {
            const c = alleger(card);
            [card.name, card.name.split('//')[0].trim(), card.name.split('//')[1]?.trim()].filter(Boolean)
                .forEach(n => { trouvees[n.toLowerCase()] = c; cache[n] = c; });
        });
        // Scryfall accepte la casse libre : on relie chaque nom demandé à sa carte, ou à null si inconnue
        batch.forEach(n => { if (!(n in cache)) cache[n] = trouvees[n.toLowerCase()] || null; });
    }
    if (aTelecharger.length) sauverCacheScryfall();
    const map = {};
    for (const n in cache) {
        const card = cache[n];
        if (!card) continue;
        const typeLine = (card.card_faces && card.card_faces.length > 0) ? (card.card_faces[0].type_line || '') : (card.type_line || '');
        if (typeLine) map[n] = { typeLine, card };
    }
    return map;
}

function getDeckColorIdentity(cartes, commander) {
    const identite = new Set();
    if (commander && commander.card && commander.card.color_identity) {
        commander.card.color_identity.forEach(c => identite.add(c));
    }
    if (identite.size === 0) {
        cartes.forEach(c => {
            if (c.card && c.card.color_identity) c.card.color_identity.forEach(col => identite.add(col));
        });
    }
    return Array.from(identite);
}

// Liste exacte normalisée des cycleurs LoTR (sans accents)
const CYCLEURS_LOTR = [
    'lorien revealed',
    'troll of khazad-dum',
    'troll of khazad-dûm'.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
    'generous ent',
    'oliphaunt',
    'eagles of the north',
];
function estCycleurLotr(nomNormalise) {
    return CYCLEURS_LOTR.includes(nomNormalise);
}

function extractNeedTypes(oracle) {
    const types = [];
    const matches = oracle.match(/control (?:a|an) ([a-z]+)(?: or (?:a|an) ([a-z]+))?/g) || [];
    matches.forEach(m => {
        const parts = m.match(/control (?:a|an) ([a-z]+)(?: or (?:a|an) ([a-z]+))?/);
        if (parts[1]) types.push(parts[1]);
        if (parts[2]) types.push(parts[2]);
    });
    return types;
}

// Ce que cherche un fetchland, un cycleur, Tithe ou Land Grant, d'après son texte :
//  types : sous-types acceptés (null = n'importe quel terrain) ; basic : terrain de base exigé ;
//  pose : 'cible' (arrive comme la cible : dégagée sauf si la cible arrive engagée),
//         'engage' (« onto the battlefield tapped »), 'fabled' (engagé, dégagé si on contrôle 4 terrains),
//         'main' (mis en main puis posé : arrive comme la cible).
function lireRecherche(oracle) {
    const m = oracle.match(/search your library for (?:a|an|up to one) (basic )?([a-z]+(?:, [a-z]+)*(?:,? or (?:a |an )?[a-z]+)?) card/);
    if (!m) return null;
    const mots = m[2].split(/,? or |, /).map(x => x.replace(/^(?:a|an) /, '').trim()).filter(Boolean);
    const types = mots.includes('land') ? null : mots;
    let pose = 'cible';
    if (/put (?:it|them|that card|those cards) into your hand|reveal (?:it|that card|those cards), (?:and )?put/.test(oracle) && !/onto the battlefield/.test(oracle.slice(m.index))) pose = 'main';
    else if (/onto the battlefield tapped/.test(oracle.slice(m.index))) pose = /untap that land/.test(oracle) ? 'fabled' : 'engage';
    return { types, basic: !!m[1], pose };
}

function detecterProfilTerrain(card, deckColors, nomNormalise) {
    if (!card) return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow: false, landcyclingCost: null, incertain: 'carte inconnue de Scryfall' };
    const oracle = (card.oracle_text || '').toLowerCase();
    const typeLine = (card.type_line || '').toLowerCase();
    const produced = card.produced_mana || [];
    const allColors = deckColors && deckColors.length > 0 ? deckColors : ['W','U','B','R','G'];
    const cinqCouleurs = ['W','U','B','R','G']; // « any color » sans restriction (City of Brass, Mana Confluence…)
    const snow = /\bsnow\b/.test(typeLine);
    const nom = nomNormalise || normaliserNom(card.name || '');

    if (nom === 'tithe') {
        return {
            tap: 'never',
            conditional: false,
            colors: allColors,
            conditions: { isCycler: true, cost: 'W' },
            snow: false,
            landcyclingCost: 'W',
            recherche: lireRecherche(oracle) || { types: ['plains'], basic: false, pose: 'main' },
        };
    }
    if (estCycleurLotr(nom)) {
        return {
            tap: 'never',
            conditional: false,
            colors: allColors,
            conditions: { isCycler: true, cost: '1' },
            snow: false,
            landcyclingCost: '1',
            recherche: lireRecherche(oracle),
        };
    }
    if (nom === 'land grant') {
        return { tap: 'never', conditional: false, colors: allColors, conditions: { isLandGrant: true }, snow: false, landcyclingCost: null, recherche: lireRecherche(oracle) || { types: ['forest'], basic: false, pose: 'main' } };
    }

    // Couleurs seulement en sacrifiant une créature (Lazotep Quarry, Phyrexian Tower) ou en payant
    // {2} (Nykthos) : comptés comme un simple terrain {C} dégagé.
    if (/^\{t\}: add \{c\}\.$/m.test(oracle) && (/\{t\}, sacrifice a creature: add/.test(oracle) || /\{\d+\}, \{t\}: choose a color/.test(oracle))) {
        return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
    }

    // Urborg / Yavimaya : « each land is a Swamp/Forest in addition to its other land types »
    const donneType = oracle.match(/each land is an? (plains|island|swamp|mountain|forest) in addition/);
    if (donneType) {
        const donne = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' }[donneType[1]];
        return { tap: 'never', conditional: false, colors: [donne], mana: [donne], donne, donneType: donneType[1], conditions: null, snow, landcyclingCost: null };
    }

    // Terrains à 2 manas : `mana` = les manas produits d'un coup (Ancient Tomb : C C ; Simic Growth Chamber : G U).
    // Sol lands : Ancient Tomb, City of Traitors, Crystal Vein (sacrifié), Temple of the False God (5 terrains).
    // Depletion lands (Peat Bog, Hickory Woodlot) : 2 manas, arrivent engagés.
    // Exclus : Eldrazi Temple, Shrine… (« spend this mana only ») et Phyrexian Tower (sacrifier une créature).
    const deuxManas = oracle.match(/\{t\}(?:, (?:sacrifice this land|remove a depletion counter from this land))?: add ((?:\{[wubrgc]\}){2})\./);
    if (deuxManas && !oracle.includes('spend this mana only')) {
        const mana = deuxManas[1].match(/[wubrgc]/g).map(c => c.toUpperCase());
        const colors = [...new Set(mana)];
        if (/return (?:a land|an untapped \w+) you control/.test(oracle)) {
            return { tap: 'always', conditional: false, colors, mana, bounce: true, conditions: null, snow, landcyclingCost: null };
        }
        const solCond = nom === 'temple of the false god' ? 'temple5' : null;
        const engage = oracle.includes('enters tapped') || oracle.includes('enters the battlefield tapped');
        return { tap: engage ? 'always' : 'never', conditional: false, colors, mana, city: nom === 'city of traitors', solCond, conditions: null, snow, landcyclingCost: null };
    }

    if (/\{[wubrg]\/[wubrg]\}/.test(oracle) && oracle.includes('add')) {
        const cols = produced.filter(c => c !== 'C');
        return {
            tap: 'never', conditional: true, colors: cols.length > 0 ? cols : ['C'],
            conditions: { isFilterLand: true, baseC: produced.includes('C') }, snow, landcyclingCost: null,
        };
    }
    if (nom === 'reflecting pool' || nom === 'cactus preserve') {
        return {
            tap: nom === 'cactus preserve' ? 'always' : 'never',
            conditional: false, colors: allColors,
            conditions: { isReflectingPool: true }, snow, landcyclingCost: null,
        };
    }
    if (nom === 'gemstone caverns') return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
    if (nom === 'scorched ruins') return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
    if (nom === 'lotus field' || nom === 'lotus vale') return { tap: 'always', conditional: false, colors: cinqCouleurs, conditions: null, snow, landcyclingCost: null };
    if (nom === 'planar nexus' || nom === 'shire terrace') return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
    if (nom === 'glacial chasm' || nom === 'maze of ith') return { tap: 'never', conditional: false, colors: [], conditions: null, snow, landcyclingCost: null };
    if (nom === 'multiversal passage') return { tap: 'never', conditional: false, colors: cinqCouleurs, conditions: null, snow, landcyclingCost: null };
    if (nom === 'safewright quest' || nom === 'ranger\'s path') return { tap: 'never', conditional: false, colors: [], conditions: null, snow, landcyclingCost: null };

    if (/^(?:\{t\}|when this land enters)[^\n]*search your library for/m.test(oracle)) {
        // Fetchland : ses couleurs = celles des terrains de la liste qu'il peut chercher (voir resoudreRecherches)
        const alwaysTap = oracle.includes('enters tapped') || oracle.includes('enters the battlefield tapped');
        const recherche = lireRecherche(oracle) || { types: null, basic: false, pose: 'cible' };
        if (alwaysTap || recherche.pose === 'engage') return { tap: 'always', conditional: false, colors: allColors, conditions: null, snow, landcyclingCost: null, recherche };
        // Fabled Passage : le terrain cherché est dégagé si on contrôle alors 4 terrains (3 autres avant lui)
        if (recherche.pose === 'fabled') return { tap: 'maybe', conditional: false, colors: allColors, conditions: { needTypes: [], needLandCount: null, needLandMin: 3 }, snow, landcyclingCost: null, recherche };
        return { tap: 'never', conditional: false, colors: allColors, conditions: null, snow, landcyclingCost: null, recherche };
    }
    // Command Tower & co. (« commander's color identity ») restent limités à l'identité ; les autres « any color » donnent les 5 couleurs.
    if (produced.length >= 5) {
        // « any color » réservé à certains sorts (Abundant Countryside) ou payant (Talon Gates : {1}, {T}) → {C} seulement
        if (oracle.includes('spend this mana only') || /\{\d+\}, \{t\}: add one mana of any color/.test(oracle)) {
            return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
        }
        const engage = /enters (?:the battlefield )?tapped\./.test(oracle); // Pit of Offerings (pas Starting Town : « unless »)
        // Starting Town : dégagé seulement s'il est posé à l'un de nos 3 premiers tours
        if (/enters tapped unless it's your first, second, or third turn/.test(oracle)) {
            return { tap: 'maybe', conditional: false, colors: cinqCouleurs, conditions: { needTurnMax: 3 }, snow, landcyclingCost: null };
        }
        return { tap: engage ? 'always' : 'never', conditional: false, colors: oracle.includes('color identity') ? allColors : cinqCouleurs, conditions: null, snow, landcyclingCost: null };
    }
    if (oracle.includes('pay 2 life')) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'never', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null };
    }
    if (oracle.includes('pay') && oracle.includes('life') && (oracle.includes('enters tapped') || oracle.includes('enters the battlefield tapped'))) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'never', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null };
    }
    if (oracle.includes('return a land you control')) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'always', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null };
    }

    // Verges (Floodfarm Verge : {W} ; {U} si vous contrôlez une Plaine ou une Île),
    // Nimbus Maze ({C} ; {W} si vous contrôlez une Île ; {U} si vous contrôlez une Plaine)
    const lignesAdd = oracle.split('\n').map(l => l.match(/^\{t\}: add \{([wubrgc])\}\.(.*)$/)).filter(Boolean);
    const lignesBase = lignesAdd.filter(m => !m[2].includes('activate only if'));
    const lignesCond = lignesAdd.filter(m => m[2].includes('activate only if you control'));
    if (lignesBase.length >= 1 && lignesCond.length >= 1 && lignesBase.length + lignesCond.length === lignesAdd.length) {
        const baseColors = lignesBase.map(m => m[1].toUpperCase());
        const condColors = {};
        lignesCond.forEach(m => { condColors[m[1].toUpperCase()] = { need: extractNeedTypes(m[2]) }; });
        return { tap: 'never', conditional: true, colors: [...new Set([...baseColors, ...Object.keys(condColors)])], conditions: { baseColors, condColors }, snow, landcyclingCost: null };
    }
    // Dark Fortress : {C} ; {B} ou {R} si ce terrain est arrivé ce tour ou si vous contrôlez un terrain de base
    const ligneArrive = oracle.match(/^\{t\}: add \{([wubrg])\} or \{([wubrg])\}\. activate only if this land entered this turn or if you control a basic land\.$/m);
    if (ligneArrive && /^\{t\}: add \{c\}\.$/m.test(oracle)) {
        const condColors = {};
        [ligneArrive[1], ligneArrive[2]].forEach(c => { condColors[c.toUpperCase()] = { need: ['basic'], ceTour: true }; });
        return { tap: 'never', conditional: true, colors: ['C', ...Object.keys(condColors)], conditions: { baseColors: ['C'], condColors }, snow, landcyclingCost: null };
    }

    // Hall of Storm Giants, Den of the Bugbear… : « if you control two or more other lands, this land enters tapped »
    // = dégagé si on contrôle au plus 1 autre terrain (même règle qu'une fastland avec 1)
    if (/if you control two or more other lands, (?:this land|it) enters tapped/.test(oracle)) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'maybe', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: { needTypes: [], needLandCount: 1 }, snow, landcyclingCost: null };
    }

    const entersTapped = oracle.includes('enters tapped') || oracle.includes('enters the battlefield tapped');
    const entersTappedUnless = oracle.includes('enters tapped unless') || oracle.includes('enters the battlefield tapped unless');

    if (entersTappedUnless) {
        const cols = produced.filter(c => c !== 'C');
        let needTypes = extractNeedTypes(oracle);
        let needLandCount = null;
        const mCount = oracle.match(/unless you control (\w+) or fewer other lands/);
        if (mCount) {
            const words = { 'two': 2, 'three': 3, 'one': 1, 'four': 4 };
            needLandCount = words[mCount[1]] || parseInt(mCount[1]) || 2;
        }
        // « unless you control two or more basic lands » (Cinder Glade, Vernal Fen)
        const mBasic = oracle.match(/unless you control (two|three) or more basic lands/);
        const conditions = { needTypes, needLandCount };
        if (mBasic) conditions.needBasicCount = { two: 2, three: 3 }[mBasic[1]];
        // Slowlands : « unless you control two or more other lands » ;
        // Mystic Sanctuary : « unless you control three or more other Islands »
        const mAutres = oracle.match(/unless you control (two|three|four) or more other (lands|plains|islands|swamps|mountains|forests)\b/);
        if (mAutres) {
            const n = { two: 2, three: 3, four: 4 }[mAutres[1]];
            if (mAutres[2] === 'lands') conditions.needLandMin = n;
            else conditions.needTypeCount = { type: mAutres[2] === 'plains' ? 'plains' : mAutres[2].slice(0, -1), n };
        }
        return { tap: 'maybe', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions, snow, landcyclingCost: null };
    }

    if (oracle.includes('unless you control') && !entersTappedUnless) {
        const cols = produced.filter(c => c !== 'C');
        const baseColors = cols.length > 0 ? [cols[0]] : ['C'];
        const condColors = {};
        cols.slice(1).forEach(c => { condColors[c] = { need: extractNeedTypes(oracle) }; });
        return { tap: 'never', conditional: cols.length > 1, colors: cols.length > 0 ? cols : ['C'], conditions: { baseColors, condColors }, snow, landcyclingCost: null };
    }

    if (entersTapped && !entersTappedUnless) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'always', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null };
    }

    if (oracle.includes('deals 1 damage to you')) {
        const cols = produced.slice();
        return { tap: 'never', conditional: false, colors: cols, conditions: null, snow, landcyclingCost: null };
    }
    if (produced.length === 1 && produced[0] === 'C') {
        return { tap: 'never', conditional: false, colors: ['C'], conditions: null, snow, landcyclingCost: null };
    }
    const sousTypes = { 'plains': 'W', 'island': 'U', 'swamp': 'B', 'mountain': 'R', 'forest': 'G', 'wastes': 'C' };
    const colsDepuisSousType = [];
    for (const st in sousTypes) {
        if (new RegExp(`\\b${st}\\b`, 'i').test(typeLine)) colsDepuisSousType.push(sousTypes[st]);
    }
    if (colsDepuisSousType.length > 0) {
        // Dryad Arbor : créature, ne peut pas être engagée le tour où elle arrive
        return { tap: /\bcreature\b/.test(typeLine) ? 'always' : 'never', conditional: false, colors: colsDepuisSousType, conditions: null, snow, landcyclingCost: null };
    }
    if (typeLine.includes('basic')) {
        const cols = produced.filter(c => c !== 'C');
        return { tap: 'never', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null };
    }
    const cols = produced.filter(c => c !== 'C');
    // Aucun cas reconnu : on se fie au mana produit d'après Scryfall. Si le texte parle d'arriver engagé,
    // de condition ou de mana réservé, ou si Scryfall ne donne aucun mana, c'est à vérifier par le joueur.
    const suspect = produced.length === 0 || /enters|tapped|activate only|spend this mana|unless|if you control|counter/.test(oracle);
    return { tap: 'never', conditional: false, colors: cols.length > 0 ? cols : ['C'], conditions: null, snow, landcyclingCost: null, ...(suspect ? { incertain: 'texte non reconnu' } : {}) };
}

// Description en clair de ce que le calcul fait d'un terrain (colonne « Interprété comme »).
function decrireProfil(p) {
    const nomsType = { plains: 'Plains', island: 'Island', swamp: 'Swamp', mountain: 'Mountain', forest: 'Forest', basic: 'terrain de base' };
    const cols = (p.colors || []).map(c => '{' + c + '}').join(' ou ') || 'rien';
    const c = p.conditions || {};
    if (p.simplifie) return `terrain simple (comportement spécial désactivé à la main) : ${cols}`;
    if (p.isTithe) return `Tithe : paie {W} avec un terrain déjà en jeu, puis cherche une Plains (${cols})`;
    if (p.isLandGrant) return `Land Grant : cherche une Forest gratuitement (${cols})`;
    if (p.isCycleur) return `cycleur : paie {${p.landcyclingCost || 1}} avec un terrain déjà en jeu, puis cherche un terrain (${cols})`;
    if (p.donne) return `donne {${p.donne}} et le type ${nomsType[p.donneType]} à tous les terrains en jeu ; produit lui-même un seul {${p.donne}}`;
    if (p.bounce) return `bounceland, arrive engagée : ${p.mana.map(x => '{' + x + '}').join('')} d'un coup, renvoie un terrain en main`;
    if (p.mana && p.mana.length >= 2) {
        const m = p.mana.map(x => '{' + x + '}').join('');
        if (p.city) return `City of Traitors : ${m}, une seule gardée en jeu`;
        if (p.solCond === 'temple5') return `${m} avec 5 terrains en jeu, sinon rien`;
        return `${m} d'un coup${p.tap === 'always' ? ', arrive engagé' : ''}`;
    }
    if (p.recherche) {
        const r = p.recherche;
        const quoi = (r.basic ? 'terrain de base ' : '') + (r.types ? r.types.map(t => nomsType[t] || t).join(' / ') : (r.basic ? '' : 'terrain'));
        const pose = p.tap === 'always' ? 'arrive engagé' : c.needLandMin ? `dégagé avec au moins ${c.needLandMin} autres terrains` : 'arrive comme la cible';
        return `fetch : cherche ${quoi.trim()} (${pose}) → ${cols}`;
    }
    if (c.isFilterLand) return `filter land : {C}, ou ${(p.colors || []).filter(x => x !== 'C').map(x => '{' + x + '}').join(' / ')} si un autre terrain donne une de ces couleurs`;
    if (c.isReflectingPool) return `couleurs des autres terrains piochés${p.tap === 'always' ? ', arrive engagé' : ''}`;
    if (c.baseColors && c.condColors && Object.keys(c.condColors).length) {
        const cond = Object.entries(c.condColors).map(([col, v]) => `{${col}} si ${v.ceTour ? 'posé ce tour ou si ' : ''}${(v.need || []).map(t => nomsType[t] || t).join(' / ')} en jeu`).join(' ; ');
        return `${c.baseColors.map(x => '{' + x + '}').join(' ou ')} ; ${cond}`;
    }
    let tap = p.tap === 'always' ? 'arrive engagé' : p.tap === 'never' ? 'arrive dégagé' : 'engagé ou dégagé selon la situation';
    if (p.tap === 'maybe') {
        if (c.needTurnMax) tap = `dégagé s'il est posé à l'un des ${c.needTurnMax} premiers tours`;
        else if (c.needLandCount != null) tap = `dégagé avec au plus ${c.needLandCount} autre${c.needLandCount > 1 ? 's' : ''} terrain${c.needLandCount > 1 ? 's' : ''} en jeu`;
        else if (c.needLandMin) tap = `dégagé avec au moins ${c.needLandMin} autres terrains en jeu`;
        else if (c.needBasicCount) tap = `dégagé avec au moins ${c.needBasicCount} terrains de base en jeu`;
        else if (c.needTypeCount) tap = `dégagé avec au moins ${c.needTypeCount.n} autres ${nomsType[c.needTypeCount.type] || c.needTypeCount.type}`;
        else if (c.needTypes && c.needTypes.length) tap = `dégagé si ${c.needTypes.map(t => nomsType[t] || t).join(' ou ')} en jeu`;
    }
    return `${cols}, ${tap}${p.snow ? ', neigeux' : ''}`;
}
