// Analyseur — calculs de probabilité (sans accès à la page).
// Utilise les variables globales landProfiles, deckStats, calculMode et les caches déclarés dans analyseur-ui.js.
// Testé par : node tests/calculs.test.js

function genererVariantesCout(symbols) {
    let variantes = [[]];
    symbols.forEach(sym => {
        if (Array.isArray(sym)) {
            const newVar = [];
            variantes.forEach(v => {
                sym.forEach(opt => { newVar.push([...v, opt]); });
            });
            variantes = newVar;
        } else {
            variantes.forEach(v => v.push(sym));
        }
    });
    return variantes;
}

// mode : 'optimiste' (borne haute), 'pessimiste' (borne basse) ou 'profond'
function calculerProbabiliteCout(costSymbols, turn, role, mode) {
    const profKey = landProfiles.terrains
        .map(p => `${p.qty}:${p.colors.slice().sort().join('')}:${p.tap}:${p.conditional ? 1 : 0}:${p.snow ? 1 : 0}:${p.isCycleur ? 1 : 0}:${p.isTithe ? 1 : 0}:${p.isLandGrant ? 1 : 0}:${(p.mana || []).join('')}:${p.donne || ''}`)
        .join(';');
    // Hybride noté entre parenthèses : {B/G} ≠ {B}{G}
    const costKey = costSymbols.map(s => Array.isArray(s) ? '(' + s.join('') + ')' : s).sort().join('');
    // mulliganVersion : le résultat « avec mulligan » dépend de la stratégie de l'onglet Terrains & mulligans
    const key = `${costKey}__${turn}__${role}__${mode}__${profKey}__${mulliganVersion}`;
    if (cacheCalculProba.has(key)) return cacheCalculProba.get(key);

    // ---- Regroupement des terrains équivalents POUR CE COÛT ----
    // Seules comptent les couleurs demandées par le coût : un terrain UR et un terrain U sont
    // identiques pour payer {U}{1}. Les couleurs inutiles deviennent 'O' (« autre mana »,
    // utile seulement pour le générique). Moins de profils = beaucoup moins de combinaisons.
    const utiles = new Set();
    costSymbols.flat().forEach(s => { if (s !== '1') utiles.add(s); });
    // Tithe paie son coût en {W} : W reste utile pour le mode profond
    if (mode === 'profond' && landProfiles.terrains.some(p => p.qty > 0 && p.conditions?.isCycler && p.conditions.cost === 'W')) utiles.add('W');
    const typesRecherches = new Set();
    if (mode === 'profond') landProfiles.terrains.forEach(p => {
        if (p.qty <= 0) return;
        (p.conditions?.needTypes || []).forEach(t => typesRecherches.add(t));
        if (p.conditions?.needBasicCount) typesRecherches.add('basic');
        if (p.conditions?.needTypeCount) typesRecherches.add(p.conditions.needTypeCount.type);
        // Verges : « activez seulement si vous contrôlez une Île ou une Montagne »
        Object.values(p.conditions?.condColors || {}).forEach(cc => (cc.need || []).forEach(t => typesRecherches.add(t)));
    });
    // Fetchs / cycleurs : cibles restant dans la liste, réduites aux couleurs utiles pour ce coût
    const resumeRecherche = p => {
        const c = ciblesRecherche(p, landProfiles.terrains);
        const garde = x => (x === 'S' ? utiles.has('S') : utiles.has(x) && p.colors.includes(x));
        const filtre = o => Object.fromEntries(Object.entries(o).filter(([x]) => garde(x)).sort());
        return { tous: filtre(c.tous), deg: filtre(c.deg), n: c.n, nDeg: c.nDeg, ids: c.ids };
    };
    const estCycleurOuGrant = p => p.isCycleur || p.isTithe || p.isLandGrant || p.conditions?.isCycler || p.conditions?.isLandGrant;
    // Fetchs dont une couleur utile n'a que 1 à 3 cibles (sous SEUIL_CIBLES) : leurs cibles sont marquées
    // (ciblePour) pour savoir, main par main, s'il en reste une dans la bibliothèque.
    // Clé du groupe de chaque fetch, et cibles « rares » qu'il faut suivre.
    const infoRech = new Map();
    if (mode !== 'optimiste') landProfiles.terrains.forEach(p => {
        if (p.qty <= 0 || !p.recherche || (mode === 'pessimiste' && estCycleurOuGrant(p))) return;
        const rc = resumeRecherche(p);
        const tap = mode === 'pessimiste' ? (p.tap === 'never' ? 'never' : 'always') : p.tap;
        const cond = mode === 'pessimiste' ? null : p.conditions;
        const cyc = mode === 'profond' && estCycleurOuGrant(p);
        // (fetchs aux mêmes cibles dans ce deck regroupés : Flooded Strand et Misty Rainforest dans un deck sans Plains ni Forest)
        const cle = 'rech|' + JSON.stringify([rc, tap, cond, cyc ? [p.isCycleur, p.isTithe, p.isLandGrant] : 0]);
        const rare = n => n > 0 && n < SEUIL_CIBLES;
        const raresC = new Set([...Object.entries(rc.tous), ...Object.entries(rc.deg)].filter(([, n]) => rare(n)).map(([x]) => x));
        const tousRares = rare(rc.n) || rare(rc.nDeg);
        // Certaines couleurs seulement par des cibles qui arrivent engagées (Triome) : couleurs différentes ce tour
        const partage = p.tap === 'never' && rc.nDeg > 0 && Object.keys(rc.tous).some(c => !rc.deg[c]);
        // Sinon, ce fetch se comporte comme un terrain ordinaire (regroupé avec les autres : bien plus rapide)
        if (!tousRares && raresC.size === 0 && !partage) return;
        const { ids, ...rcSansIds } = rc;
        infoRech.set(p, { rc: { ...rcSansIds, cle }, tap, cond, cyc, cle, raresC, tousRares, ids });
    });
    // Fetch / cycleur dont les cibles ne peuvent pas manquer : terrain ordinaire avec les couleurs de ses
    // cibles, engagé si aucune cible n'arrive dégagée
    const versTerrainSimple = p => {
        const c = ciblesRecherche(p, landProfiles.terrains);
        const colors = Object.keys(c.tous).filter(x => x !== 'S' && p.colors.includes(x));
        return { ...p, colors, snow: !!c.tous.S, tap: p.tap === 'never' && c.nDeg === 0 ? 'always' : p.tap, recherche: null };
    };
    const infosRares = [...infoRech.entries()].filter(([, f]) => f.tousRares || f.raresC.size > 0);
    const ciblePourDe = q => {
        if (q.recherche || q.isMDFC || q.isCycleur || q.isLandGrant || !infosRares.length) return [];
        const cols = new Set(q.colors.filter(x => utiles.has(x)));
        if (q.snow && utiles.has('S')) cols.add('S');
        const res = new Set();
        const iq = landProfiles.terrains.indexOf(q);
        for (const [, info] of infosRares) {
            if (!info.ids.includes(iq)) continue;
            if (info.tousRares || [...cols].some(c => info.raresC.has(c))) res.add(info.cle);
        }
        return [...res].sort();
    };
    const projeter = colors => {
        const c = colors.filter(x => utiles.has(x));
        return c.length > 0 ? c.sort() : (colors.length > 0 ? ['O'] : []);
    };

    const profils = {};
    landProfiles.terrains.forEach(p => {
        if (p.qty <= 0) return;
        if (p.recherche && !infoRech.has(p)) p = versTerrainSimple(p);
        const snow = !!p.snow && utiles.has('S');
        let k, prof;
        if (p.donne) {
            // Urborg / Yavimaya : même traitement dans les 3 modes (voir payableAvecMulti)
            const mana = p.mana.map(c => utiles.has(c) ? c : 'O');
            const donne = utiles.has(p.donne) ? p.donne : 'O';
            k = 'donne|' + JSON.stringify([mana, donne, p.donneType, p.tap]);
            prof = { colors: [...new Set(mana)], mana, donne, donneType: p.donneType, tap: p.tap, conditional: false, conditions: null, snow: false, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [] };
        } else if (p.mana && p.mana.length >= 2) {
            // Terrain à 2 manas (sol land, bounceland) : même traitement dans les 3 modes,
            // sauf la borne haute qui ignore les restrictions de Temple of the False God et City of Traitors (une seule en jeu).
            const mana = p.mana.map(c => utiles.has(c) ? c : 'O');
            const solCond = mode === 'optimiste' ? null : (p.solCond || null);
            const city = mode !== 'optimiste' && !!p.city;
            k = 'multi|' + JSON.stringify([mana, p.tap, !!p.bounce, solCond, city]);
            prof = { colors: [...new Set(mana)], mana, bounce: !!p.bounce, solCond, city, tap: p.tap, conditional: false, conditions: null, snow: false, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [] };
        } else if (p.recherche) {
            // Fetch / cycleur aux cibles rares (borne basse et profond) : couleurs des cibles restant
            // dans la bibliothèque, main par main (voir probaCouleursPourK et verifierCouleurs)
            const { rc, tap, cond, cyc, cle } = infoRech.get(p);
            const colsUtiles = Object.keys(rc.tous).filter(x => x !== 'S');
            const colors = colsUtiles.length > 0 ? colsUtiles.sort() : (rc.n > 0 ? ['O'] : []);
            k = cle;
            prof = { colors, tap, conditional: false, conditions: cond, snow: !!rc.tous.S, recherche: rc,
                isCycleur: cyc && p.isCycleur, isTithe: cyc && p.isTithe, isLandGrant: cyc && p.isLandGrant, landTypes: [] };
        } else if (mode === 'optimiste') {
            // Simplifié = borne haute : seuls les terrains « always » arrivent engagés ;
            // maybe, cycleurs, Tithe, Land Grant sont supposés dégagés, conditions remplies.
            const tap = p.tap === 'always' ? 'always' : 'never';
            // (filter lands : leur {C} compte aussi)
            const colors = projeter(p.conditions?.isFilterLand && p.conditions.baseC ? [...p.colors, 'C'] : p.colors);
            k = colors.join('') + '|' + tap + '|' + (snow ? 1 : 0);
            prof = { colors, tap, conditional: false, conditions: null, snow, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [] };
        } else if (mode === 'pessimiste') {
            // Pessimiste = borne basse : tout ce qui est incertain est supposé au pire.
            //  - maybe → engagé ; checklands, fastlands… comptés comme tapped lands
            //  - cycleurs, Tithe, Land Grant, Reflecting Pool → ne produisent rien
            //  - filter lands → seulement {C} (s'ils le produisent) ; verges → couleur de base seule
            const tap = p.tap === 'never' ? 'never' : 'always';
            let base;
            if (p.isCycleur || p.isTithe || p.isLandGrant || p.conditions?.isCycler || p.conditions?.isLandGrant || p.conditions?.isReflectingPool) base = [];
            else if (p.conditions?.isFilterLand) base = p.conditions.baseC ? ['C'] : [];
            else if (p.conditional && p.conditions?.baseColors) base = p.conditions.baseColors.slice();
            else base = p.colors.slice();
            const colors = projeter(base);
            k = colors.join('') + '|' + tap + '|' + (snow ? 1 : 0);
            prof = { colors, tap, conditional: false, conditions: null, snow, isCycleur: false, isTithe: false, isLandGrant: false, landTypes: [] };
        } else {
            const special = p.tap === 'maybe' || !!p.conditions || p.conditional || p.isCycleur || p.isTithe || p.isLandGrant;
            const landTypes = (p.landTypes || []).filter(t => typesRecherches.has(t)).sort();
            if (special) {
                // Terrain à règle particulière : on garde tout son profil
                const colors = p.colors.slice().sort();
                k = 'spec|' + JSON.stringify([colors, p.tap, p.conditional, p.conditions, p.snow, p.isCycleur, p.isTithe, p.isLandGrant, landTypes]);
                prof = { colors, tap: p.tap, conditional: p.conditional, conditions: p.conditions, snow: p.snow, isCycleur: p.isCycleur, isTithe: p.isTithe, isLandGrant: p.isLandGrant, landTypes };
            } else {
                const colors = projeter(p.colors);
                k = colors.join('') + '|' + p.tap + '|' + (snow ? 1 : 0) + '|' + landTypes.join(',');
                prof = { colors, tap: p.tap, conditional: false, conditions: null, snow, isCycleur: false, isTithe: false, isLandGrant: false, landTypes };
            }
        }
        // Cible « rare » d'un fetch : groupe à part, avec les couleurs qu'elle retire à ce fetch si elle est piochée
        if (mode !== 'optimiste') {
            const cp = ciblePourDe(p);
            if (cp.length) {
                const colsCible = [...new Set(p.colors.filter(x => utiles.has(x)))].sort();
                if (p.snow && utiles.has('S')) colsCible.push('S');
                k += '|cible:' + JSON.stringify([cp, colsCible, p.tap === 'never']);
                prof = { ...prof, ciblePour: cp, colsCible, cibleDegagee: p.tap === 'never' };
            }
        }
        if (!profils[k]) profils[k] = { ...prof, count: 0 };
        profils[k].count += p.qty;
    });

    // Les terrains sans mana (Maze of Ith…) restent dans le tirage : ils occupent une place.
    const profileList = Object.values(profils);
    const totalLand = profileList.reduce((s, p) => s + p.count, 0);
    if (totalLand === 0 || profileList.every(p => p.colors.length === 0 && !p.snow)) return { proba: 0, probaCond: 0 };

    // Chaque variante = une façon de payer les hybrides. Le coût est payable
    // si AU MOINS UNE variante l'est (union, pas max des probabilités).
    const neededList = genererVariantesCout(costSymbols).map(variantSymbols => {
        const needed = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, S: 0, generic: 0 };
        variantSymbols.forEach(s => {
            if (s === '1') needed.generic++;
            else if (needed[s] !== undefined) needed[s]++;
        });
        return needed;
    }).filter((n, i, liste) => liste.findIndex(m => cleBesoins(m) === cleBesoins(n)) === i); // {R/G}{R/G} : RG = GR
    if (neededList.some(n => Object.values(n).every(v => v === 0))) {
        const r = { proba: 1, probaCond: 1 };
        cacheCalculProba.set(key, r);
        return r;
    }

    const partage = new Map();
    // Intersection : main brute (sans mulligan)
    const nBrute = distributionTerrainsAuTourBrute(turn, role);
    let probaIntersection = 0;
    for (const kStr in nBrute) {
        const k = parseInt(kStr);
        const pk = nBrute[kStr];
        if (pk === 0 || k === 0) continue;
        probaIntersection += pk * probaCouleursPourK(profileList, k, Math.min(k, turn), neededList, turn, mode, partage);
    }

    // Conditionnelle : après les décisions de mulligan (la distribution intègre déjà les mulligans)
    const nMulligan = distributionTerrainsAuTour(turn, role);
    let probaPostMulligan = 0;
    for (const kStr in nMulligan) {
        const k = parseInt(kStr);
        const pk = nMulligan[kStr];
        if (pk === 0 || k === 0) continue;
        probaPostMulligan += pk * probaCouleursPourK(profileList, k, Math.min(k, turn), neededList, turn, mode, partage);
    }

    const result = { proba: probaIntersection, probaCond: probaPostMulligan };
    cacheCalculProba.set(key, result);
    return result;
}

function distributionTerrainsAuTour(turn, role) {
    const K = landProfiles.totalLand;
    const N = deckStats.totalCartes;
    const key = `${turn}__${role}__${K}__${N}__${mulliganVersion}`;
    if (cacheDistMulligan.has(key)) return cacheDistMulligan.get(key);

    const md = deckStats.mulliganData;
    if (!md) {
        const n = 7 + (role === 'draw' ? turn : turn - 1);
        const dist = {};
        for (let x = 0; x <= Math.min(n, K); x++) {
            const p = combinaison(K, x) * combinaison(N - K, n - x) / combinaison(N, n);
            if (p > 0) dist[x] = p;
        }
        cacheDistMulligan.set(key, dist);
        return dist;
    }

    const { mulliganProbs, distConds } = md;
    const isDraw = role === 'draw';
    const dist = {};
    for (let m = 1; m <= 4; m++) {
        const keep = 8 - m;
        const probaGarder = mulliganProbs[m - 1].probaGarder;
        if (probaGarder === 0) continue;
        const distCond = distConds[m - 1];
        const nPioches = isDraw ? turn : (turn - 1);
        for (const gStr in distCond) {
            const g = parseInt(gStr);
            const probaG = distCond[gStr];
            for (let y = 0; y <= Math.min(nPioches, K - g); y++) {
                const num = combinaison(K - g, y) * combinaison((N - keep) - (K - g), nPioches - y);
                const den = combinaison(N - keep, nPioches);
                if (den === 0) continue;
                const probaY = num / den;
                if (probaY === 0) continue;
                const total = g + y;
                dist[total] = (dist[total] || 0) + probaGarder * probaG * probaY;
            }
        }
    }
    cacheDistMulligan.set(key, dist);
    return dist;
}

function distributionTerrainsAuTourBrute(turn, role) {
    const K = landProfiles.totalLand;
    const N = deckStats.totalCartes;
    const key = `${turn}__${role}__${K}__${N}`;
    if (cacheDistBrute.has(key)) return cacheDistBrute.get(key);

    const n = 7 + (role === 'draw' ? turn : turn - 1);
    const dist = {};
    for (let x = 0; x <= Math.min(n, K); x++) {
        const p = combinaison(K, x) * combinaison(N - K, n - x) / combinaison(N, n);
        if (p > 0) dist[x] = p;
    }
    cacheDistBrute.set(key, dist);
    return dist;
}

// partage (facultatif) : résultats partiels communs à tous les k d'un même calcul (voir payeReste)
function probaCouleursPourK(profileList, k, jouables, neededList, turn, mode, partage) {
    const profKey = profileList.map(p => `${p.colors.slice().sort().join('')}|${p.tap}|${p.conditional ? 1 : 0}|${p.snow ? 1 : 0}|${p.isCycleur ? 1 : 0}|${p.isTithe ? 1 : 0}|${p.isLandGrant ? 1 : 0}|${JSON.stringify(p.conditions || null)}|${(p.landTypes || []).join(',')}|${(p.mana || []).join('')}|${p.bounce ? 1 : 0}|${p.solCond || ''}|${p.city ? 1 : 0}|${p.donne || ''}|${p.count}|${p.recherche ? JSON.stringify(p.recherche) : ''}|${p.ciblePour ? JSON.stringify([p.ciblePour, p.colsCible, p.cibleDegagee]) : ''}`).join(';');
    const neededKey = neededList.map(n => ['W','U','B','R','G','C','S','generic'].map(c => n[c]).join(',')).join('/');
    const key = `${profKey}__${k}__${jouables}__${neededKey}__${turn}__${mode}`;
    if (cacheProbaCouleurs.has(key)) return cacheProbaCouleurs.get(key);

    const totalLand = profileList.reduce((s, p) => s + p.count, 0);
    if (totalLand === 0 || k > totalLand) return 0;
    const denom = combinaison(totalLand, k);

    // Test de payabilité pour une répartition donnée (tirage[i] terrains du profil i)
    // Pour des terrains « normaux » (dégagés ou engagés, sans condition), le modèle de
    // peutPayerSimplifie est exact : on l'utilise aussi en profond quand le tirage ne contient
    // aucun terrain à règle particulière (beaucoup plus rapide que la recherche DFS).
    const groupes = groupesSimplifies(profileList);
    const besoins = neededList.map(preparerBesoins);
    const maxAvant = Math.min(k, Math.max(0, turn - 1));

    // Fetchs (pas les cycleurs) : couleurs des cibles restant dans la bibliothèque pour CETTE main.
    // Renvoie les groupes à utiliser (ceux de base si rien ne manque) ; partage = le terrain cherché
    // n'a pas les mêmes couleurs posé avant ou ce tour (vérification détaillée en profond).
    const idxRech = [];
    profileList.forEach((p, i) => { if (p.recherche && !p.isCycleur && !p.isTithe && !p.isLandGrant) idxRech.push(i); });
    const idxCibles = [];
    profileList.forEach((p, i) => { if (p.ciblePour) idxCibles.push(i); });
    const groupesMain = tirage => {
        let g = groupes, partage = false;
        for (const i of idxRech) {
            if (!tirage[i]) continue;
            const d = dispoRechercheMain(profileList[i], tirage, profileList, idxCibles);
            if (d.avant === groupes[i].mask && (d.ceTour === d.avant) === groupes[i].degage) continue;
            if (g === groupes) g = groupes.slice();
            const p = profileList[i];
            if (p.tap !== 'never') g[i] = { mask: d.avant, degage: false };
            else if (d.ceTour === d.avant) g[i] = { mask: d.avant, degage: true };
            else if (!d.ceTour) g[i] = { mask: d.avant, degage: false };
            else { g[i] = { mask: d.ceTour, degage: true }; partage = true; }
        }
        return { g, partage };
    };
    const exact = tirage => {
        const g = idxRech.length ? groupesMain(tirage).g : groupes;
        return besoins.some(b => peutPayerSimplifie(g, tirage, b, maxAvant, k));
    };
    let estPayable;
    const special = profileList.map(p => p.tap === 'maybe' || !!p.conditions || p.conditional || p.isCycleur || p.isTithe || p.isLandGrant);
    if (mode !== 'profond') {
        estPayable = exact;
    } else {
        estPayable = tirage => {
            if (!tirage.some((x, i) => x > 0 && special[i]) && !(idxRech.length && groupesMain(tirage).partage)) return exact(tirage);
            return neededList.some(n => verifierCouleurs(tirage, profileList, jouables, n, turn));
        };
    }
    // Hypothèses des bornes basse (tout au pire) et haute (tout au mieux), pour les tests rapides
    const masqueDe = cols => cols.reduce((m, c) => m | (BIT_COULEUR[c] || 0), 0);
    const inutile = p => p.isCycleur || p.isTithe || p.isLandGrant || p.conditions?.isCycler || p.conditions?.isLandGrant;
    const gBas = profileList.map(p => {
        let cols;
        if (p.recherche && !inutile(p)) {
            const g = masqueRecherche(p, k);
            return { mask: g.mask, degage: g.degage, recoit: true };
        }
        if (inutile(p) || p.conditions?.isReflectingPool || p.bounce || p.solCond) cols = [];
        else if (p.conditions?.isFilterLand) cols = p.conditions.baseC ? ['C'] : [];
        else if (p.conditional && p.conditions?.baseColors) cols = p.conditions.baseColors;
        else cols = p.colors;
        let mask = masqueDe(cols);
        if (mask && p.snow) mask |= BIT_COULEUR.S;
        // recoit : reçoit la couleur d'Urborg / Yavimaya en jeu (pas un cycleur, qui n'est pas un terrain)
        return { mask, degage: p.tap === 'never' && !inutile(p) && !p.bounce, recoit: !inutile(p) };
    });
    const gHautSimple = profileList.map(p => {
        let mask = masqueDe(p.colors) | (p.conditions?.isFilterLand && p.conditions.baseC ? BIT_COULEUR.C : 0);
        if (p.snow) mask |= BIT_COULEUR.S;
        return { mask, degage: p.tap !== 'always' };
    });

    // Terrains à 2 manas, Urborg / Yavimaya piochés : on essaie chaque façon de les utiliser (voir payableAvecMulti)
    const multi = profileList.map(p => !!((p.mana && p.mana.length >= 2) || p.donne));
    if (multi.some(Boolean)) {
        const sansMulti = estPayable;
        // Le reste du coût, payé par les autres terrains avec B poses avant ce tour.
        // ajout : couleurs données à tous les terrains en jeu (Urborg…), ex. 'B' ; typesAjout : ['swamp']
        // Partagé entre les k : le « reste » d'une main de k terrains avec Urborg est une main de k-1 terrains
        const dejaVu = partage || new Map();
        const groupesAjout = new Map();
        const bornesAjout = new Map();
        // Clé en deux niveaux : la main restante (texte, calculé une fois par main), puis un nombre
        const payeReste = (tirageR, needed, B, sansCeTour, enJeuEnPlus, ajout, typesAjout, cleReste) => {
            let bits = 0;
            for (const c of ajout) bits |= BIT_COULEUR[c];
            const c1 = (cleReste || tirageR.join(',')) + '|' + jouables;
            let sous = dejaVu.get(c1);
            if (!sous) { sous = new Map(); dejaVu.set(c1, sous); }
            const c2 = ((((cleBesoins(needed) * 16 + B) * 2 + (sansCeTour ? 1 : 0)) * 16 + (enJeuEnPlus || 0)) * 256) + bits;
            if (sous.has(c2)) return sous.get(c2);
            const kR = tirageR.reduce((s, x) => s + x, 0);
            if (!groupesAjout.has(bits)) groupesAjout.set(bits, groupes.map(g => ({ mask: g.mask | bits, degage: g.degage })));
            const bes = preparerBesoins(needed);
            let r;
            const gm = idxRech.length ? groupesMain(tirageR) : null;
            if (mode === 'profond' && (tirageR.some((x, i) => x > 0 && special[i]) || (gm && gm.partage))) {
                // Tests rapides (bornes) avant la vérification détaillée
                if (!bornesAjout.has(bits)) bornesAjout.set(bits, {
                    bas: gBas.map(g => ({ mask: g.recoit ? g.mask | bits : g.mask, degage: g.degage })),
                    haut: gHautSimple.map(g => ({ mask: g.mask | bits, degage: g.degage })),
                });
                const bo = bornesAjout.get(bits);
                const mA = Math.min(kR, B);
                if (peutPayerSimplifie(bo.bas, tirageR, bes, mA, kR, sansCeTour)) r = true;
                else if (!peutPayerSimplifie(bo.haut, tirageR, bes, mA, kR, sansCeTour)) r = false;
                else r = verifierCouleurs(tirageR, profileList, jouables, needed, turn, B, sansCeTour, enJeuEnPlus, bits, typesAjout);
            } else {
                const gA = gm && gm.g !== groupes ? gm.g.map(g => ({ mask: g.mask | bits, degage: g.degage })) : groupesAjout.get(bits);
                r = peutPayerSimplifie(gA, tirageR, bes, Math.min(kR, B), kR, sansCeTour);
            }
            sous.set(c2, r);
            return r;
        };
        // Raccourci : Urborg / Yavimaya comptés comme un simple terrain de leur couleur, sol land
        // (hors Temple) comme un terrain à 1 mana, c'est toujours moins bien que la réalité.
        // Si la main est déjà payable ainsi, inutile d'essayer toutes les façons de les jouer.
        const sousEstime = profileList.map(p => !!p.donne || !!(p.mana && !p.bounce && !p.solCond));
        estPayable = tirage => {
            if (!tirage.some((x, i) => x > 0 && multi[i])) return neededList.some(n => payeReste(tirage, n, turn - 1, false, 0, '', []));
            if (tirage.every((x, i) => x === 0 || !multi[i] || sousEstime[i]) && sansMulti(tirage)) return true;
            return neededList.some(n => payableAvecMulti(tirage, n, profileList, multi, turn, payeReste));
        };
    }

    // Tests rapides avant la vérification détaillée (en mode simple : seulement pour les mains avec
    // terrains à 2 manas ou Urborg / Yavimaya, les autres étant déjà vérifiées directement). Main payable avec les hypothèses
    // de la borne basse (tout au pire) → payable ; pas payable avec celles de la borne haute
    // (tout au mieux) → pas payable. Pour la borne haute, un terrain à 2 manas compte comme 2 terrains
    // avec une pose gratuite de plus, et Urborg / Yavimaya piochés donnent leur couleur à tous les terrains.
    {
        const virt = []; // terrains « virtuels » : un par mana pour les terrains à 2 manas
        profileList.forEach((p, i) => {
            if (p.mana && p.mana.length >= 2) p.mana.forEach(u => virt.push({ src: i, mask: masqueDe(u.split('')), degage: p.tap !== 'always' }));
            else {
                let mask = masqueDe(p.colors) | (p.conditions?.isFilterLand && p.conditions.baseC ? BIT_COULEUR.C : 0);
                if (p.snow) mask |= BIT_COULEUR.S;
                virt.push({ src: i, mask, degage: p.tap !== 'always' });
            }
        });
        const deux = profileList.map(p => !!(p.mana && p.mana.length >= 2));
        const gHautPar = new Map();
        const complet = estPayable;
        const special2 = profileList.map(p => !!((p.mana && p.mana.length >= 2) || p.donne));
        estPayable = tirage => {
            if (mode !== 'profond' && !tirage.some((x, i) => x > 0 && special2[i])) return complet(tirage);
            if (besoins.some(b => peutPayerSimplifie(gBas, tirage, b, maxAvant, k))) return true;
            let donne = 0, nDeux = 0;
            tirage.forEach((x, i) => { if (x > 0) { if (profileList[i].donne) donne |= BIT_COULEUR[profileList[i].donne]; if (deux[i]) nDeux += x; } });
            if (!gHautPar.has(donne)) gHautPar.set(donne, virt.map(v => ({ mask: v.mask | donne, degage: v.degage })));
            const tv = virt.map(v => tirage[v.src]);
            const kv = k + nDeux;
            const maxAvantV = Math.min(kv, Math.max(0, turn - 1) + nDeux);
            if (!besoins.some(b => peutPayerSimplifie(gHautPar.get(donne), tv, b, maxAvantV, kv))) return false;
            return complet(tirage);
        };
    }

    // Énumération des mains : coefficients binomiaux précalculés, poids calculé au fur et à mesure,
    // et on coupe les branches où les groupes restants n'ont plus assez de terrains.
    // Raccourci exact : dès que les terrains déjà choisis paient le coût avec les hypothèses de la borne
    // basse (tout au pire), toute main qui les contient est payable (ajouter des terrains n'enlève rien
    // à ce test). On ajoute alors d'un coup le poids de toutes ces mains : C(terrains restants, places restantes)
    // (Vandermonde). Les groupes qui produisent sûrement sont énumérés en premier pour couper tôt.
    const nG = profileList.length;
    const ordre = profileList.map((_, i) => i).sort((a, b) =>
        (!!gBas[b].mask - !!gBas[a].mask) || (gBas[b].degage - gBas[a].degage) || (profileList[b].count - profileList[a].count));
    const tableC = ordre.map(i => Array.from({ length: profileList[i].count + 1 }, (_, x) => combinaison(profileList[i].count, x)));
    const resteApres = new Array(nG + 1).fill(0);
    for (let j = nG - 1; j >= 0; j--) resteApres[j] = resteApres[j + 1] + profileList[ordre[j]].count;
    const totalMin = Math.min(...besoins.map(b => b.total));
    let probaOk = 0;
    const current = new Array(nG).fill(0);
    function rec(pos, restant, numer) {
        if (pos === nG) {
            if (estPayable(current)) probaOk += numer / denom;
            return;
        }
        const dejaPris = k - restant;
        if (pos > 0 && restant > 0 && dejaPris >= totalMin) {
            const mA = Math.min(dejaPris, Math.max(0, turn - 1));
            if (besoins.some(b => peutPayerSimplifie(gBas, current, b, mA, dejaPris))) {
                probaOk += numer * combinaison(resteApres[pos], restant) / denom;
                return;
            }
        }
        const i = ordre[pos];
        const maxIci = Math.min(profileList[i].count, restant);
        const minIci = Math.max(0, restant - resteApres[pos + 1]);
        for (let x = minIci; x <= maxIci; x++) {
            current[i] = x;
            rec(pos + 1, restant - x, numer * tableC[pos][x]);
        }
        current[i] = 0;
    }
    rec(0, k, 1);
    cacheProbaCouleurs.set(key, probaOk);
    return probaOk;
}

// ---------- MODE SIMPLIFIÉ ----------
// Modèle : au tour T avec k terrains piochés,
//  - min(k, T-1) terrains ont été posés aux tours précédents : ils sont dégagés et produisent tous ;
//  - si k >= T, un terrain est posé ce tour : il ne produit que s'il arrive dégagé ('never').
//  - chaque terrain produit 1 seul mana, parmi ses couleurs (+ S s'il est snow).
//  - on choisit les terrains posés de façon optimale (hypothèse optimiste du mode simplifié).
// La payabilité est testée exactement par le théorème de Hall (≤ 7 couleurs → ≤ 128 sous-ensembles).
const BIT_COULEUR = { W: 1, U: 2, B: 4, R: 8, G: 16, C: 32, S: 64, O: 128 };

// Terrains de la liste qu'un fetch / cycleur peut chercher (pas les autres fetchs, pas les MDFC :
// dans la bibliothèque, ce ne sont pas des cartes de terrain).
// tous[c] / deg[c] : nombre de cibles qui produisent c (S = neigeux) / qui produisent c et arrivent dégagées.
function estCibleDe(r, landTypes) {
    if (r.basic && !landTypes.includes('basic')) return false;
    return !r.types || r.types.some(t => landTypes.includes(t));
}
function ciblesRecherche(p, terrains) {
    const r = p.recherche;
    const res = { tous: {}, deg: {}, n: 0, nDeg: 0, ids: [] };
    for (let i = 0; i < terrains.length; i++) {
        const q = terrains[i];
        if (q === p || q.qty <= 0 || q.isMDFC || q.recherche || q.isCycleur || q.isLandGrant) continue;
        if (!estCibleDe(r, q.landTypes || [])) continue;
        res.ids.push(i);
        const degage = q.tap === 'never';
        res.n += q.qty;
        if (degage) res.nDeg += q.qty;
        const cols = new Set(q.colors);
        if (q.snow) cols.add('S');
        cols.forEach(c => {
            res.tous[c] = (res.tous[c] || 0) + q.qty;
            if (degage) res.deg[c] = (res.deg[c] || 0) + q.qty;
        });
    }
    return res;
}

// Une couleur que produisent au moins SEUIL_CIBLES cibles est supposée toujours disponible ; en dessous
// (une seule cible), on vérifie main par main qu'elle est encore dans la bibliothèque.
// Mesuré sur 7 decks réels : suivre aussi les couleurs à 2 ou 3 cibles ne change aucun résultat
// (écart < 0,01 point) mais rend le calcul 3 à 10 fois plus lent.
const SEUIL_CIBLES = 2;

// Fetch / cycleur t dans une main (tirage[j] terrains du profil j) : couleurs des cibles restant dans la
// bibliothèque. Seules les cibles « rares » sont marquées (ciblePour) ; une couleur ou un total d'au moins
// SEUIL_CIBLES cibles est supposé toujours disponible. avant : n'importe quelle cible ; ceTour : une cible
// qui arrive dégagée. Masques de bits (O = une cible quelconque, pour le générique).
// (Deux fetchs piochés pourraient se disputer la dernière cible d'une couleur : non compté.)
function dispoRechercheMain(t, tirage, profileList, idxCibles) {
    const r = t.recherche;
    const pris = { tous: {}, deg: {}, n: 0, nDeg: 0 };
    for (const j of idxCibles) {
        const x = tirage[j], u = profileList[j];
        if (!x || !u.ciblePour.includes(r.cle)) continue;
        pris.n += x;
        if (u.cibleDegagee) pris.nDeg += x;
        for (const c of u.colsCible) {
            pris.tous[c] = (pris.tous[c] || 0) + x;
            if (u.cibleDegagee) pris.deg[c] = (pris.deg[c] || 0) + x;
        }
    }
    const reste = (compte, prisC, total, prisN) => {
        let m = 0;
        for (const c in compte) if ((compte[c] >= SEUIL_CIBLES || compte[c] - (prisC[c] || 0) >= 1) && BIT_COULEUR[c]) m |= BIT_COULEUR[c];
        if (!m && (total >= SEUIL_CIBLES || total - prisN >= 1)) m = BIT_COULEUR.O;
        return m;
    };
    return { avant: reste(r.tous, pris.tous, r.n, pris.n), ceTour: reste(r.deg, pris.deg, r.nDeg, pris.nDeg) };
}

// Fetch / cycleur avec k terrains piochés : couleurs SÛRES (borne basse). Une couleur est sûre si
// au moins k cibles la produisent (les k-1 autres terrains piochés ne peuvent pas toutes les avoir prises)
// ou au moins SEUIL_CIBLES.
// Renvoie { mask, degage } : couleurs disponibles et terrain cherché dégagé ce tour.
function masqueRecherche(p, k) {
    const r = p.recherche;
    const seuil = Math.min(k, SEUIL_CIBLES);
    const bits = (compte, total) => {
        let m = 0;
        for (const c in compte) if (compte[c] >= seuil && BIT_COULEUR[c]) m |= BIT_COULEUR[c];
        if (!m && total >= seuil) m = BIT_COULEUR.O;
        return m;
    };
    const tousM = bits(r.tous, r.n);
    if (p.tap !== 'never') return { mask: tousM, degage: false };
    const degM = bits(r.deg, r.nDeg);
    if (degM === tousM) return { mask: degM, degage: true };
    if (!degM) return { mask: tousM, degage: false };
    return { mask: degM, degage: true };
}

function groupesSimplifies(profileList) {
    return profileList.map(p => {
        let mask = 0;
        p.colors.forEach(c => { if (BIT_COULEUR[c]) mask |= BIT_COULEUR[c]; });
        if (p.snow) mask |= BIT_COULEUR.S;
        return { mask, degage: p.tap === 'never' && !p.isCycleur && !p.isTithe && !p.isLandGrant };
    });
}

function preparerBesoins(needed) {
    const types = [];
    for (const c of ['W','U','B','R','G','C','S']) if (needed[c] > 0) types.push({ bit: BIT_COULEUR[c], n: needed[c] });
    const generic = needed.generic || 0;
    const total = types.reduce((s, t) => s + t.n, 0) + generic;
    return { types, generic, total };
}

// Hall : chaque symbole coloré doit pouvoir être affecté à un terrain distinct qui le produit,
// et il faut au moins autant de terrains que de symboles (générique compris).
function hallOk(groupes, counts, types, total) {
    let nbTerrains = 0;
    for (let i = 0; i < groupes.length; i++) if (groupes[i].mask) nbTerrains += counts[i];
    if (total > nbTerrains) return false;
    const nT = types.length;
    for (let sub = 1; sub < (1 << nT); sub++) {
        let besoin = 0, union = 0;
        for (let j = 0; j < nT; j++) if (sub & (1 << j)) { besoin += types[j].n; union |= types[j].bit; }
        let dispo = 0;
        for (let i = 0; i < groupes.length; i++) if (groupes[i].mask & union) dispo += counts[i];
        if (besoin > dispo) return false;
    }
    return true;
}

// sansCeTour : la pose de terrain de ce tour est déjà prise (par un terrain à 2 manas)
function peutPayerSimplifie(groupes, tirage, besoins, maxAvant, k, sansCeTour) {
    const { types, generic, total } = besoins;
    if (total === 0) return true;
    // Cas A : tout est payé par des terrains posés avant ce tour
    if (total <= maxAvant && hallOk(groupes, tirage, types, total)) return true;
    // Cas B : le terrain posé ce tour (dégagé) paie un symbole, les autres sont payés par ceux d'avant
    if (sansCeTour || k <= maxAvant || total > maxAvant + 1) return false;
    const counts = tirage.slice();
    for (let i = 0; i < groupes.length; i++) {
        const g = groupes[i];
        if (!g.degage || !g.mask || counts[i] === 0) continue;
        counts[i]--;
        if (generic > 0 && hallOk(groupes, counts, types, total - 1)) return true;
        for (let j = 0; j < types.length; j++) {
            if (!(g.mask & types[j].bit)) continue;
            const t2 = types.map((t, idx) => idx === j ? { bit: t.bit, n: t.n - 1 } : t).filter(t => t.n > 0);
            if (hallOk(groupes, counts, t2, total - 1)) return true;
        }
        counts[i]++;
    }
    return false;
}

// ---------- MODE PROFOND ----------
// Les tirages sans terrain particulier sont traités en amont par peutPayerSimplifie.
// Ici : au tour T, A = min(k, T-1) terrains ont été posés avant (choisis au mieux parmi la main),
// plus éventuellement UN terrain posé ce tour. On teste chaque choix possible de ce terrain,
// puis on vérifie exactement (Hall) que les terrains d'avant paient le reste.
// budgetAvant (facultatif) : poses de terrain disponibles avant ce tour (turn-1 par défaut) ;
// sansCeTour : la pose de ce tour est déjà prise (par un terrain à 2 manas) ;
// enJeuEnPlus : terrains à 2 manas déjà en jeu (comptent pour les fastlands) ;
// bitsAjout / typesAjout : couleurs et types donnés à tous les terrains (Urborg, Yavimaya en jeu).
function verifierCouleurs(tirage, profileList, jouables, needed, turn, budgetAvant, sansCeTour, enJeuEnPlus, bitsAjout, typesAjout) {
    bitsAjout = bitsAjout || 0;
    typesAjout = typesAjout || [];
    const terrains = [];
    for (let i = 0; i < profileList.length; i++) {
        if (!profileList[i].landTypes) profileList[i].landTypes = [];
        for (let n = 0; n < tirage[i]; n++) terrains.push(profileList[i]); // même objet, jamais modifié
    }
    const k = terrains.length;
    const A = Math.min(k, Math.max(0, budgetAvant === undefined ? turn - 1 : budgetAvant));
    const besoins = preparerBesoins(needed);
    if (besoins.total === 0) return true;
    if (besoins.total > A + (sansCeTour || k <= A ? 0 : 1)) return false;

    // Types de terrains piochés (Island, Mountain…) pour checklands et verges
    const nbParType = {};
    terrains.forEach(t => t.landTypes.forEach(ty => { nbParType[ty] = (nbParType[ty] || 0) + 1; }));
    // (Urborg / Yavimaya en jeu : ils sont eux-mêmes du type donné)
    const autreDeType = (t, types) => types.some(nt => typesAjout.includes(nt) || (nbParType[nt] || 0) - (t.landTypes.includes(nt) ? 1 : 0) > 0);
    // Couleurs des terrains « normaux » piochés (pour filter lands et Reflecting Pool)
    const estDependant = t => !!(t.conditions && (t.conditions.isFilterLand || t.conditions.isReflectingPool));
    const nbParCouleur = {};
    terrains.forEach(t => { if (!estDependant(t)) t.colors.forEach(c => { nbParCouleur[c] = (nbParCouleur[c] || 0) + 1; }); });
    const estCycleur = t => !!(t.isCycleur || t.isTithe || t.conditions?.isCycler);

    // Fetchs / cycleurs : couleurs des cibles qui restent dans la bibliothèque (celles piochées n'y sont plus).
    // avant : n'importe quelle cible ; ceTour : une cible qui arrive dégagée.
    // (Deux fetchs piochés pourraient se disputer la dernière cible d'une couleur : non compté.)
    const dispoRecherche = new Map();
    let idxCiblesV = null;
    function masqueRechercheMain(t, ceTour) {
        if (!dispoRecherche.has(t)) {
            if (!idxCiblesV) { idxCiblesV = []; profileList.forEach((p, j) => { if (p.ciblePour) idxCiblesV.push(j); }); }
            dispoRecherche.set(t, dispoRechercheMain(t, tirage, profileList, idxCiblesV));
        }
        const d = dispoRecherche.get(t);
        // Fabled Passage : dégagé par sa condition (4 terrains), quelle que soit la cible
        return ceTour && t.tap === 'never' ? d.ceTour : d.avant;
    }

    // Couleurs d'un terrain une fois en jeu (hypothèse : les autres terrains piochés utiles sont en jeu)
    // ceTour : le terrain est posé ce tour (Dark Fortress produit alors ses couleurs)
    function couleursEnJeu(t, ceTour) {
        const cd = t.conditions;
        if (cd && cd.isFilterLand) {
            // {T}: {C} ; ou {X/Y},{T}: deux manas X/Y → il faut un autre terrain qui produit X ou Y
            const alimente = jouables >= 2 && t.colors.some(c => (nbParCouleur[c] || 0) > 0);
            if (alimente) return cd.baseC ? [...t.colors, 'C'] : t.colors.slice();
            return cd.baseC ? ['C'] : [];
        }
        if (cd && cd.isReflectingPool) {
            // Une des couleurs que les autres terrains piochés peuvent produire (jamais C)
            if (jouables < 2) return [];
            return t.colors.filter(c => c !== 'C' && (nbParCouleur[c] || 0) > 0);
        }
        if (t.conditional && cd && cd.baseColors) {
            // Verges : couleur de base toujours, couleur conditionnelle si le type requis est en jeu
            const cols = cd.baseColors.slice();
            for (const [c, info] of Object.entries(cd.condColors || {})) {
                if (!info.need || info.need.length === 0 || (ceTour && info.ceTour) || (jouables >= 2 && autreDeType(t, info.need))) cols.push(c);
            }
            return cols;
        }
        return t.colors.slice();
    }
    const masque = cols => {
        let m = 0;
        cols.forEach(c => { if (BIT_COULEUR[c]) m |= BIT_COULEUR[c]; });
        return m;
    };
    const avecSnow = (t, m) => (m && t.snow) ? (m | BIT_COULEUR.S) : m;

    // Mana produit par chaque terrain s'il a été posé AVANT ce tour (dégagé).
    // Cycleur posé avant : il a fallu le cycler un tour précédent avec un terrain déjà en jeu.
    const masqueAvant = terrains.map(t => {
        if (estCycleur(t) && A < 2) return 0;
        if (t.recherche) { const mr = masqueRechercheMain(t, false); return mr ? mr | bitsAjout : 0; }
        return avecSnow(t, masque(couleursEnJeu(t))) | bitsAjout;
    });

    // Hall sur les terrains d'avant (sauf `exclu`), au plus A terrains utilisés
    // (terrains regroupés par masque une seule fois ; `exclu` est retiré le temps du test)
    const parMasque = new Map();
    masqueAvant.forEach(m => { if (m) parMasque.set(m, (parMasque.get(m) || 0) + 1); });
    const groupesAvant = [...parMasque.keys()].map(mask => ({ mask }));
    const comptesAvant = [...parMasque.values()];
    const indexMasque = new Map(groupesAvant.map((g, j) => [g.mask, j]));
    function payableAvant(exclu, types, total) {
        if (total > A) return false;
        const j = exclu >= 0 && masqueAvant[exclu] ? indexMasque.get(masqueAvant[exclu]) : -1;
        if (j >= 0) comptesAvant[j]--;
        const ok = hallOk(groupesAvant, comptesAvant, types, total);
        if (j >= 0) comptesAvant[j]++;
        return ok;
    }

    // Cas 1 : tout est payé par des terrains posés avant
    if (payableAvant(-1, besoins.types, besoins.total)) return true;
    if (sansCeTour || k <= A) return false;

    // Cas 2 : un terrain posé ce tour paie un symbole
    for (let i = 0; i < k; i++) {
        const t = terrains[i];
        let cols;
        if (t.tap === 'always') continue;
        if (t.tap === 'maybe') {
            let condOk = true;
            const cd = t.conditions || {};
            // « engagé sauf si vous contrôlez N autres terrains ou moins »
            if (cd.needLandCount !== null && cd.needLandCount !== undefined) condOk = A + (enJeuEnPlus || 0) <= cd.needLandCount;
            // « engagé sauf si vous contrôlez une Île ou une Montagne »
            if (cd.needTypes && cd.needTypes.length > 0) condOk = condOk && A >= 1 && autreDeType(t, cd.needTypes);
            // « engagé sauf si vous contrôlez N terrains de base ou plus » (parmi les autres terrains piochés)
            if (cd.needBasicCount) condOk = condOk && A >= cd.needBasicCount && (nbParType.basic || 0) - (t.landTypes.includes('basic') ? 1 : 0) >= cd.needBasicCount;
            // Slowlands : « engagé sauf si vous contrôlez au moins N autres terrains »
            if (cd.needLandMin) condOk = condOk && A + (enJeuEnPlus || 0) >= cd.needLandMin;
            // Mystic Sanctuary : « engagé sauf si vous contrôlez au moins 3 autres Îles » (parmi les autres terrains piochés)
            if (cd.needTypeCount) {
                const ty = cd.needTypeCount.type;
                const autres = typesAjout.includes(ty) ? A : (nbParType[ty] || 0) - (t.landTypes.includes(ty) ? 1 : 0);
                condOk = condOk && A >= cd.needTypeCount.n && autres >= cd.needTypeCount.n;
            }
            // Starting Town : dégagé seulement aux 3 premiers tours
            if (cd.needTurnMax) condOk = condOk && turn <= cd.needTurnMax;
            if (!condOk) continue;
        }
        const mr = t.recherche ? masqueRechercheMain(t, true) : 0;
        const m = t.recherche ? (mr ? mr | bitsAjout : 0) : avecSnow(t, masque(couleursEnJeu(t, true))) | bitsAjout;
        if (!m) continue;

        // Cycleur / Tithe posé ce tour : son coût ({1} ou {W}) est payé par un terrain d'avant
        let types = besoins.types.map(x => ({ ...x }));
        let total = besoins.total;
        if (estCycleur(t)) {
            const cout = t.conditions?.cost === 'W' ? 'W' : '1';
            total++;
            if (cout === 'W') {
                const e = types.find(x => x.bit === BIT_COULEUR.W);
                if (e) e.n++; else types.push({ bit: BIT_COULEUR.W, n: 1 });
            }
        }
        const generic = total - types.reduce((s, x) => s + x.n, 0);
        // Ce terrain paie du générique…
        if (generic > 0 && payableAvant(i, types, total - 1)) return true;
        // …ou un symbole coloré qu'il produit
        for (let j = 0; j < types.length; j++) {
            if (!(m & types[j].bit)) continue;
            const t2 = types.map((x, idx) => idx === j ? { bit: x.bit, n: x.n - 1 } : x).filter(x => x.n > 0);
            if (payableAvant(i, t2, total - 1)) return true;
        }
    }
    return false;
}

// ---------- TERRAINS À 2 MANAS ----------
// Sol lands (Ancient Tomb…) : 2 manas pour une pose de terrain.
// City of Traitors : sacrifiée quand on pose un autre terrain, mais on l'engage en réponse.
//   Posée avant ce tour, elle doit être la dernière posée avant ce tour → une seule en jeu.
// Bouncelands (Simic Growth Chamber…) : arrivent engagées et renvoient un terrain en main.
//   Posée avant ce tour, une bounceland donne 2 manas ; le terrain renvoyé quitte le jeu
//   (sa pose est perdue : 2 poses pour un seul terrain en jeu) et peut être rejoué plus tard
//   avec une autre pose. Il faut un autre terrain (pas une bounceland) à renvoyer.
//   Posée ce tour, elle ne donne rien (le terrain renvoyé a pu être engagé avant) : inutile.
// Urborg / Yavimaya : une fois en jeu (posé avant ou ce tour), tous les terrains en jeu produisent
//   aussi {B} / {G} et sont des Swamps / Forests. Les terrains à 2 manas gardent leurs 2 manas
//   (on ignore l'option de les engager pour un seul {B}).
// On essaie chaque rôle possible pour ces terrains (inutilisés / posés avant / sol land posée ce tour)
// et chaque façon d'employer leurs manas ; le reste du coût est vérifié sur les autres terrains
// avec les poses restantes (payeReste).
// Besoins d'un coût → un nombre (4 bits par couleur, 8 pour le générique ; 0 = rien à payer)
function cleBesoins(n) {
    return ((((((n.W * 16 + n.U) * 16 + n.B) * 16 + n.R) * 16 + n.G) * 16 + n.C) * 16 + n.S) * 256 + n.generic;
}

function payableAvecMulti(tirage, needed, profileList, multi, turn, payeReste) {
    const reste = tirage.map((x, i) => multi[i] ? 0 : x);
    const kTotal = tirage.reduce((s, x) => s + x, 0);
    const kR = reste.reduce((s, x) => s + x, 0);
    const idx = [];
    tirage.forEach((x, i) => { if (x > 0 && multi[i]) idx.push(i); });
    // Un autre terrain que les bouncelands, à renvoyer en main
    const aRenvoyer = kR >= 1 || idx.some(i => !profileList[i].bounce);
    const nBounceTotal = idx.reduce((s, i) => s + (profileList[i].bounce ? tirage[i] : 0), 0);
    const cleReste = reste.join(',');
    const totalBesoin = Object.values(needed).reduce((s, v) => s + v, 0);
    const roles = [];

    function evaluer(drops, nBounce, ceTourPris) {
        if (nBounce > 0 && !aRenvoyer) return false;
        const B = turn - 1 - drops;
        // Terrains à 2 manas déjà en jeu (pour les fastlands du reste)
        const multiAvant = roles.reduce((s, r) => s + r.nAvant, 0);
        // Terrains en jeu au mieux ce tour (Temple of the False God : 5 terrains). Chaque bounceland
        // en jeu a fait perdre une pose ; les bouncelands non posées ne comptent pas.
        const terrainsEnJeu = Math.min(kTotal - (nBounceTotal - nBounce), turn - nBounce);
        // Couleurs et types donnés par Urborg / Yavimaya en jeu
        let ajout = '';
        const typesAjout = [];
        for (const r of roles) if (r.p.donne && r.nAvant + (r.ceTour ? 1 : 0) > 0) {
            if (!ajout.includes(r.p.donne)) ajout += r.p.donne;
            typesAjout.push(r.p.donneType);
        }
        const unites = [];
        for (const r of roles) {
            const p = r.p;
            if (p.solCond === 'temple5' && terrainsEnJeu < 5) continue;
            const mana = p.donne ? [p.mana[0] + ajout] : p.mana;
            for (let j = 0; j < r.nAvant; j++) unites.push(...mana);
            if (r.ceTour) unites.push(...mana);
        }

        // Comptage rapide : pas assez de manas au total → inutile de détailler
        const manaMax = unites.length + Math.min(kR, B) + (!ceTourPris && kR > Math.min(kR, B) ? 1 : 0);
        if (manaMax < totalBesoin) return false;
        // Répartition des manas : les manas identiques sont regroupés (deux {C} de Crystal Vein sont
        // interchangeables). Pour chaque sorte, on choisit combien paient chaque couleur ; les autres
        // paient du générique tant qu'il en reste (toujours mieux que de ne pas les utiliser).
        const parSorte = new Map();
        unites.forEach(u => parSorte.set(u, (parSorte.get(u) || 0) + 1));
        const sortes = [...parSorte.entries()].map(([u, m]) => ({ cols: [...new Set(u)].filter(c => c !== 'O'), m }));
        const n = { ...needed };
        const vus = new Set();
        let ok = false;
        (function affecter(j) {
            if (ok) return;
            if (j === sortes.length) {
                const cle = cleBesoins(n);
                if (vus.has(cle)) return;
                vus.add(cle);
                if (cle === 0 || payeReste(reste, { ...n }, B, ceTourPris, multiAvant, ajout, typesAjout, cleReste)) ok = true;
                return;
            }
            const { cols, m } = sortes[j];
            (function couleur(ci, restants) {
                if (ok) return;
                if (ci === cols.length) {
                    const g = Math.min(restants, n.generic);
                    n.generic -= g; affecter(j + 1); n.generic += g;
                    return;
                }
                const c = cols[ci];
                for (let x = Math.min(restants, n[c]); x >= 0 && !ok; x--) {
                    n[c] -= x; couleur(ci + 1, restants - x); n[c] += x;
                }
            })(0, m);
        })(0);
        return ok;
    }

    function rec(g, drops, nBounce, ceTourPris, cityAvant) {
        if (g === idx.length) return evaluer(drops, nBounce, ceTourPris);
        const i = idx[g];
        const p = profileList[i];
        const cout = p.bounce ? 2 : 1;
        // Du plus grand nombre posé avant au plus petit : les solutions sont trouvées plus vite
        let maxAv = Math.min(tirage[i], Math.floor((turn - 1 - drops) / cout));
        if (p.city) maxAv = Math.min(maxAv, 1 - cityAvant);
        for (let nAv = maxAv; nAv >= 0; nAv--) {
            const d = drops + nAv * cout;
            for (const ici of [false, true]) {
                if (ici && (ceTourPris || p.tap !== 'never' || nAv === tirage[i])) continue;
                roles.push({ p, nAvant: nAv, ceTour: ici });
                const r = rec(g + 1, d, nBounce + (p.bounce ? nAv : 0), ceTourPris || ici, cityAvant + (p.city ? nAv : 0));
                roles.pop();
                if (r) return true;
            }
        }
        return false;
    }
    return rec(0, 0, 0, false, 0);
}

// London Mulligan : on garde une main si son nombre de terrains (après remise des cartes en trop,
// en remettant d'abord des terrains au-delà de 3) est entre minGarde et maxGarde ; la 4e main est gardée.
// Renvoie la probabilité de garder chaque main et la distribution des terrains gardés.
function calculerMulligan(K, N, minGarde, maxGarde) {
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
    return { mulliganProbs, distConds };
}

function combinaison(n, k) {
    if (k < 0 || k > n) return 0;
    if (k === 0 || k === n) return 1;
    let result = 1;
    for (let i = 1; i <= k; i++) result = result * (n - k + i) / i;
    return result;
}
