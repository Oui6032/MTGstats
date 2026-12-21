// Thème clair / sombre commun à toutes les pages MTGStats (sombre par défaut).
// À charger en tout premier dans <body> : <body class="dark"><script src="theme.js"></script>
// Le bouton se place dans <header class="site-header"> (sinon en haut à droite de l'écran).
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
    const placer = () => (document.querySelector('.site-header') || document.body).appendChild(btn);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', placer);
    else placer();
})();
