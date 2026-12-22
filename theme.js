// Thème clair / sombre commun à toutes les pages MTGStats (sombre par défaut).
// À charger en tout premier dans <body> : <body class="dark"><script src="theme.js"></script>
// Le bouton se place dans <header class="site-header"> (sinon en haut à droite de l'écran).
// Ajoute aussi en bas de page la mention légale de Wizards (Fan Content Policy).
// Le choix est mémorisé une fois pour tout le site (clé localStorage 'mtgstats_theme').
(function () {
    const CLE = 'mtgstats_theme';
    let choix = null;
    try { choix = localStorage.getItem(CLE); } catch (e) {}
    document.body.classList.toggle('dark', choix !== 'light');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle';
    const majLibelle = () => {
        btn.textContent = document.body.classList.contains('dark') ? '☀️ Mode clair' : '🌙 Mode sombre';
    };
    btn.addEventListener('click', () => {
        const sombre = document.body.classList.toggle('dark');
        try { localStorage.setItem(CLE, sombre ? 'dark' : 'light'); } catch (e) {}
        majLibelle();
    });
    majLibelle();
    // Mention exigée par la Fan Content Policy de Wizards of the Coast, en bas de chaque page.
    const mention = document.createElement('p');
    mention.className = 'mention-wizards';
    mention.textContent = 'MTGStats is unofficial Fan Content permitted under the Fan Content Policy. '
        + 'Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. '
        + '©Wizards of the Coast LLC. ';
    const lienMentions = document.createElement('a');
    lienMentions.href = 'apropos.html#mentions-legales';
    lienMentions.textContent = 'Mentions légales';
    mention.appendChild(lienMentions);
    const placer = () => {
        (document.querySelector('.site-header') || document.body).appendChild(btn);
        document.body.appendChild(mention);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', placer);
    else placer();
})();
