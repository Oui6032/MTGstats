// Analyseur — Web Worker : fait les calculs de probabilité hors de la page (qui reste réactive).
// Reçoit des messages de js/analyseur-taches.js :
//   { type: 'contexte', cle, donnees: { landProfiles, deckStats } }  → mémorise une liste
//   { type: 'calcul', id, cle, cost, t, role, mode }                 → renvoie { id, r } (ou { id, manque } si la liste est inconnue)
importScripts('analyseur-calculs.js');

// Variables globales utilisées par analyseur-calculs.js (déclarées dans analyseur-ui.js côté page)
let landProfiles = null, deckStats = null, calculMode = 'profond', mulliganVersion = 0;
let cacheProbaCouleurs = null, cacheCalculProba = null, cacheDistMulligan = null, cacheDistBrute = null;

// Quelques listes gardées avec leurs caches (la page Comparer en utilise deux à la fois)
const MAX_CONTEXTES = 6;
const contextes = new Map();

onmessage = e => {
    const m = e.data;
    if (m.type === 'contexte') {
        contextes.delete(m.cle);
        contextes.set(m.cle, { ...m.donnees, caches: [new Map(), new Map(), new Map(), new Map()] });
        while (contextes.size > MAX_CONTEXTES) contextes.delete(contextes.keys().next().value);
        return;
    }
    if (m.type !== 'calcul') return;
    const c = contextes.get(m.cle);
    if (!c) { postMessage({ id: m.id, manque: true }); return; }
    contextes.delete(m.cle); contextes.set(m.cle, c); // le plus récent en dernier
    landProfiles = c.landProfiles; deckStats = c.deckStats;
    [cacheProbaCouleurs, cacheCalculProba, cacheDistMulligan, cacheDistBrute] = c.caches;
    try {
        const r = calculerProbabiliteCout(m.cost, m.t, m.role, m.mode);
        postMessage({ id: m.id, r: { proba: r.proba, probaCond: r.probaCond } });
    } catch (err) {
        postMessage({ id: m.id, erreur: String(err && err.message || err) });
    }
};
