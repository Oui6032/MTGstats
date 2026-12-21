// Analyseur — lien de partage : le deck et les réglages sont rangés dans l'adresse (après #),
// compressés. Rien n'est envoyé à un serveur : celui qui ouvre le lien relance l'analyse chez lui.

// Dernier deck analysé (la zone de texte est vidée après l'analyse) : { txt, cmd } ou { url }
let dernierDeck = null;
// Nom du commandant à choisir automatiquement à l'ouverture d'un lien (plusieurs candidats)
let commanderVoulu = null;

async function compresser(texte) {
    const flux = new Blob([texte]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const octets = new Uint8Array(await new Response(flux).arrayBuffer());
    let bin = '';
    octets.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function decompresser(code) {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const octets = Uint8Array.from(bin, c => c.charCodeAt(0));
    const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(flux).text();
}

// Les réglages de profil qui diffèrent de la détection automatique, par nom de carte
function differencesProfils() {
    const diff = {};
    (landProfiles?.terrains || []).forEach(p => {
        const d = {};
        if (p.qty !== p._origQty) d.q = p.qty;
        if (p.simplifie) d.x = 1;
        const ref = p.simplifie ? p._special : p._orig;
        if (p.tap !== ref.tap) d.t = p.tap;
        if (!!p.conditional !== !!(p.simplifie ? false : p._orig.conditional)) d.c = p.conditional ? 1 : 0;
        if (!!p.snow !== !!p._orig.snow) d.s = p.snow ? 1 : 0;
        if (p.colors.slice().sort().join('') !== p._orig.colors.slice().sort().join('')) d.k = p.colors.join('');
        if (p.verifie) d.v = 1;
        if (Object.keys(d).length) diff[p.nom] = d;
    });
    return diff;
}

function etatPartage() {
    const compteurs = {};
    if (deckStats && compteursModifies) {
        for (const t in compteursModifies) if (compteursModifies[t] !== deckStats.compteurs[t]) compteurs[t] = compteursModifies[t];
    }
    return {
        v: 1,
        deck: dernierDeck,
        mdfc: mdfcMode,
        min: parseInt(document.getElementById('mulliganMin')?.value ?? 2),
        max: parseInt(document.getElementById('mulliganMax')?.value ?? 5),
        jeu: document.querySelector('input[name="role"]:checked')?.value || 'play',
        role: currentRole, tour: currentTurn, proba: probaMode, calcul: calculMode,
        cout: currentCost, onglet: ongletActif,
        compteurs, profils: differencesProfils(),
    };
}

async function copierLienPartage() {
    const bouton = document.getElementById('shareBtn');
    if (!dernierDeck) return;
    const code = await compresser(JSON.stringify(etatPartage()));
    const lien = location.href.split('#')[0] + '#d=' + code;
    history.replaceState(null, '', lien);
    let copie = false;
    try { await navigator.clipboard.writeText(lien); copie = true; } catch (e) { /* page ouverte en file:// ou refus */ }
    if (copie) {
        bouton.textContent = '✅ Lien copié';
        setTimeout(() => { bouton.textContent = '🔗 Copier le lien de partage'; }, 2000);
    } else {
        prompt('Copie ce lien :', lien);
    }
}

// À l'ouverture de la page : si l'adresse contient un deck partagé, on relance l'analyse avec ses réglages.
async function ouvrirLienPartage() {
    const m = location.hash.match(/^#d=([A-Za-z0-9_-]+)$/);
    if (!m) return false;
    let e;
    try { e = JSON.parse(await decompresser(m[1])); }
    catch (err) {
        const r = document.getElementById('result');
        r.textContent = 'Lien de partage illisible (incomplet ou abîmé).';
        r.classList.add('error');
        return true;
    }
    if (!e.deck) return false;
    mdfcMode = e.mdfc || 'back';
    currentRole = e.role || 'play';
    currentTurn = e.tour || 3;
    probaMode = e.proba || 'conditionnelle';
    calculMode = e.calcul || 'simplifie';
    if (e.deck.url) {
        document.getElementById('deckUrl').value = e.deck.url;
        await analyserDeck();
    } else {
        document.getElementById('deckTxt').value = e.deck.txt;
        commanderVoulu = e.deck.cmd || null;
        await analyserTxt();
        commanderVoulu = null;
    }
    if (!landProfiles || !deckStats) return true;
    currentCost = Array.isArray(e.cout) ? e.cout : [];
    Object.assign(compteursModifies, e.compteurs || {});
    landProfiles.terrains.forEach(p => {
        const d = e.profils?.[p.nom];
        if (!d) return;
        if (d.x) simplifierProfil(p);
        if (d.q != null) p.qty = d.q;
        if (d.t) p.tap = d.t;
        if (d.c != null) p.conditional = !!d.c;
        if (d.s != null) p.snow = !!d.s;
        if (d.k != null) p.colors = d.k.split('').filter(Boolean);
        if (d.v) p.verifie = true;
    });
    recompterTerrains();
    const minI = document.getElementById('mulliganMin'), maxI = document.getElementById('mulliganMax');
    if (minI && e.min != null) minI.value = e.min;
    if (maxI && e.max != null) maxI.value = e.max;
    afficherResultats(e.jeu === 'draw' ? 'draw' : 'play');
    invaliderCaches();
    renderColorAnalysis();
    changerOnglet(e.onglet || 'terrains');
    return true;
}
