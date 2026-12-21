// Analyseur — répartit les calculs de probabilité sur quelques Web Workers (js/analyseur-worker.js).
// La page reste réactive même quand une case prend plusieurs secondes (mode Profond), et les cases
// sont calculées en parallèle. Sans Worker possible (page ouverte en file://, vieux navigateur),
// le calcul se fait sur la page, comme avant.
//
// Utilisation :
//   const ctx = preparerContexte({ landProfiles, deckStats, caches });  // une fois par passe
//   Taches.nouvellePasse();                                             // abandonne la passe précédente
//   const r = await Taches.calculer(ctx, cost, t, role, mode);          // { proba, probaCond } ou null si abandonné
//   Taches.finPasse();                                                  // après avoir tout demandé

// Exécute f avec les globales (landProfiles, deckStats, caches) d'une autre liste
function avecContexte(ctx, f) {
    const sauve = [landProfiles, deckStats, cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute];
    landProfiles = ctx.landProfiles; deckStats = ctx.deckStats;
    [cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute] = ctx.caches;
    try { return f(); }
    finally { [landProfiles, deckStats, cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute] = sauve; }
}

// Empreinte courte d'un texte (cyrb53)
function empreinte(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ctx = { landProfiles, deckStats, caches } → ajoute ce qu'il faut envoyer au Worker et sa clé
function preparerContexte(ctx) {
    const donnees = {
        landProfiles: {
            terrains: ctx.landProfiles.terrains.map(({ _orig, card, backCard, ...p }) => p),
            totalLand: ctx.landProfiles.totalLand,
        },
        deckStats: { totalCartes: ctx.deckStats.totalCartes, mulliganData: ctx.deckStats.mulliganData || null },
    };
    return { local: ctx, donnees, cle: empreinte(JSON.stringify(donnees)) };
}

const Taches = (() => {
    const TEMPS_AVANT_ABANDON = 300; // ms : un calcul devenu inutile et plus long que ça est interrompu
    const MAX_RESULTATS = 20000;
    const nbWorkers = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    let possible = typeof Worker !== 'undefined' && location.protocol !== 'file:';
    let workers = [];
    let passe = 0;
    let idSuivant = 1;
    const file = [];                 // tâches en attente, dans l'ordre des demandes
    const parCle = new Map();        // tâches en attente ou en cours, par clé (pour ne pas calculer deux fois)
    const resultats = new Map();     // résultats déjà connus, par clé

    function creerWorker() {
        const o = { w: new Worker('js/analyseur-worker.js'), contextes: new Set(), tache: null, debut: 0 };
        o.w.onmessage = e => recevoir(o, e.data);
        o.w.onerror = ev => { ev.preventDefault(); abandonnerWorkers(); };
        return o;
    }

    function demarrer() {
        if (workers.length || !possible) return;
        try { for (let i = 0; i < nbWorkers; i++) workers.push(creerWorker()); }
        catch (err) { abandonnerWorkers(); }
    }

    // Les Workers ne marchent pas : on repasse tout sur la page
    function abandonnerWorkers() {
        possible = false;
        workers.forEach(o => o.w.terminate());
        const enCours = workers.map(o => o.tache).filter(Boolean);
        workers = [];
        enCours.forEach(t => { if (!file.includes(t)) file.unshift(t); });
        lancerSurLaPage();
    }

    let boucleLocale = false;
    function lancerSurLaPage() {
        if (boucleLocale) return;
        boucleLocale = true;
        setTimeout(calculerSurLaPage, 0);
    }
    function calculerSurLaPage() {
        const t = file.shift();
        if (!t) { boucleLocale = false; return; }
        let r = null;
        try { r = avecContexte(t.ctx.local, () => calculerProbabiliteCout(t.cost, t.t, t.role, t.mode)); }
        catch (err) { console.error(err); }
        terminer(t, r);
        setTimeout(calculerSurLaPage, 0);
    }

    function terminer(t, r) {
        parCle.delete(t.cle);
        if (r) {
            if (resultats.size >= MAX_RESULTATS) resultats.clear();
            resultats.set(t.cle, r);
        }
        t.attentes.forEach(resoudre => resoudre(r));
    }

    function recevoir(o, m) {
        const t = o.tache;
        if (!t || m.id !== t.id) return;
        if (m.manque) { o.contextes.delete(t.ctx.cle); envoyer(o, t); return; }
        o.tache = null;
        if (m.erreur) console.error('Calcul :', m.erreur);
        terminer(t, m.erreur ? null : m.r);
        distribuer();
    }

    function envoyer(o, t) {
        if (!o.contextes.has(t.ctx.cle)) {
            o.w.postMessage({ type: 'contexte', cle: t.ctx.cle, donnees: t.ctx.donnees });
            o.contextes.add(t.ctx.cle);
        }
        o.tache = t;
        o.debut = performance.now();
        o.w.postMessage({ type: 'calcul', id: t.id, cle: t.ctx.cle, cost: t.cost, t: t.t, role: t.role, mode: t.mode });
    }

    function distribuer() {
        for (const o of workers) {
            if (o.tache) continue;
            const t = file.shift();
            if (!t) return;
            envoyer(o, t);
        }
    }

    function calculer(ctx, cost, t, role, mode) {
        const cle = `${ctx.cle}|${JSON.stringify(cost)}|${t}|${role}|${mode}`;
        if (resultats.has(cle)) return Promise.resolve(resultats.get(cle));
        return new Promise(resoudre => {
            let tache = parCle.get(cle);
            if (!tache) {
                tache = { id: idSuivant++, cle, ctx, cost, t, role, mode, attentes: [] };
                parCle.set(cle, tache);
                file.push(tache);
            }
            tache.passe = passe;
            tache.attentes.push(resoudre);
            demarrer();
            if (possible) distribuer();
            else lancerSurLaPage();
        });
    }

    // Une nouvelle passe commence : les demandes précédentes deviennent inutiles,
    // sauf celles que la nouvelle passe redemande (voir finPasse).
    function nouvellePasse() {
        passe++;
    }

    // Toutes les demandes de la passe sont faites : on retire de la file celles des passes
    // précédentes et on interrompt les longs calculs devenus inutiles.
    function finPasse() {
        for (let i = file.length - 1; i >= 0; i--) {
            const t = file[i];
            if (t.passe === passe) continue;
            file.splice(i, 1);
            parCle.delete(t.cle);
            t.attentes.forEach(r => r(null));
        }
        workers.forEach((o, i) => {
            const t = o.tache;
            if (!t || t.passe === passe || performance.now() - o.debut < TEMPS_AVANT_ABANDON) return;
            o.w.terminate();
            parCle.delete(t.cle);
            t.attentes.forEach(r => r(null));
            workers[i] = creerWorker();
        });
        if (possible) distribuer();
    }

    return { calculer, nouvellePasse, finPasse, nbWorkers: () => (possible ? nbWorkers : 0) };
})();

// Bornes affichées (Simple : basse–haute ; Profond : une valeur) à partir des résultats des modes
function bornesDepuis(bas, haut) {
    const cond = { lo: bas.probaCond, hi: haut.probaCond };
    const inter = { lo: bas.proba, hi: haut.proba };
    return probaMode === 'conditionnelle' ? { affiche: cond, autre: inter } : { affiche: inter, autre: cond };
}

// Version asynchrone de calculerBornes, calculée par les Workers. null si la passe a été abandonnée.
async function calculerBornesAsync(ctx, cost, t) {
    const modes = calculMode === 'profond' ? ['profond'] : ['pessimiste', 'optimiste'];
    const rs = await Promise.all(modes.map(m => Taches.calculer(ctx, cost, t, currentRole, m)));
    if (rs.some(r => !r)) return null;
    return bornesDepuis(rs[0], rs[rs.length - 1]);
}
