/* Langue (français / arabe), en-tête et pied de page communs, petites fonctions */
// La mémoire du navigateur est PARTAGÉE par tous les sites d'ah6259.github.io : n'accepter que « fr » ou « ar »
// (le site des conférences gardait « en » → textes tous cachés)
(function () {
  const html = document.documentElement;
  const racine = html.dataset.racine || "";                      // dossier des fichiers (style, scripts, images)
  // UNE ADRESSE PAR LANGUE (novembre 2026, robot/langues.py) : la page française est à son adresse, la page arabe dans ar/.
  // Sur ces pages (data-langue-fixe), la langue est celle de l'ADRESSE : le bouton de langue ouvre l'autre adresse
  // (data-autre-langue) ; un ancien lien « ?lang=ar », ou un visiteur venu d'une page du site qui avait choisi l'autre langue,
  // est renvoyé vers la bonne adresse. Jamais pour un robot (Google, visiteur simulé) ni dans un cadre.
  const FIXE = html.dataset.langueFixe === "fr" || html.dataset.langueFixe === "ar" ? html.dataset.langueFixe : "";
  const site = html.dataset.site !== undefined ? html.dataset.site : racine;   // dossier des PAGES (ar/… sur une page arabe)
  window.racinePages = () => site;
  let langue = "fr", gardee = "";
  try { gardee = /^(fr|ar)$/.test(localStorage.getItem("langue") || "") ? localStorage.getItem("langue") : ""; } catch (e) {}
  langue = gardee || ((navigator.language || "").startsWith("ar") ? "ar" : "fr");
  const demande = new URLSearchParams(location.search).get("lang");
  if (demande === "ar" || demande === "fr") langue = demande;
  const aller = (l) => {                                          // autre adresse de la même page, mêmes paramètres, même ancre
    const q = new URLSearchParams(location.search); q.delete("lang");
    const u = html.dataset.autreLangue + (q.toString() ? "?" + q : "") + location.hash;
    if (window.allerVers) return window.allerVers(u);            // pour les tests
    try { location.replace(u); } catch (e) {}
  };
  if (FIXE) {
    let robot = false;
    try { robot = navigator.webdriver === true || window.top !== window.self; } catch (e) { robot = true; }
    const duSite = (document.referrer || "").indexOf(location.origin + "/") === 0;
    const voulue = (demande === "ar" || demande === "fr") ? demande : (duSite ? gardee : "");
    langue = FIXE;
    if (voulue && voulue !== FIXE && !robot) aller(voulue);
  }

  window.T = (fr, ar) => html.lang === "ar" ? ar : fr;
  // Nombres et dates isolés dans un texte arabe (U+2066 … U+2069)
  window.iso = t => "⁦" + t + "⁩";

  // sélecteur de langue commun clicvia-ds (§ 91, lot 2 du 17/12/2026) : Fr | ع ; la langue de la page est marquée (aria-current, vrai lien),
  // l'AUTRE (class="langue") ouvre l'autre adresse (data-autre-langue) ; au téléphone, seule l'autre langue reste visible (44 px)
  function langues() {
    const autre = html.dataset.autreLangue || "?lang=" + (html.lang === "ar" ? "fr" : "ar");
    const lien = (l, court, long) => html.lang === l
      ? `<a aria-current="true" href="./" hreflang="${l}" lang="${l}" title="${long}">${court}</a>`
      : `<a class="langue" href="${autre.replace(/"/g, "&quot;")}" hreflang="${l}" lang="${l}" title="${long}">${court}</a>`;
    return `<nav class="ds-langues" aria-label="${T("Langue", "اللغة")}">${lien("fr", "Fr", "Français")}${lien("ar", "ع", "العربية")}</nav>`;
  }
  function cadre() {
    const e = document.getElementById("entete");
    if (e) e.innerHTML = `
      <div class="wrap">
        <a class="logo" href="${site || "./"}">
          <img class="logo-mark" src="${racine}assets/logo.svg" alt="" width="34" height="34">
          <span class="logo-nom">${T("Alertes appels d'offres", "تنبيهات طلبات العروض")}
            <small>${T("Tunisie · source officielle HAICOP", "تونس · المصدر الرسمي: الهيئة العليا للطلب العمومي")}</small></span>
        </a>
        <div class="entete-boutons">
          <a class="entete-pro" href="${site}abonnement/" data-clic="abonnement-entete">${T("Alertes Pro", "تنبيهات Pro")}</a>
          <button class="partager" type="button" aria-label="${T("Partager cette page", "شارك هذه الصفحة")}" title="${T("Partager", "شارك")}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg></button>
          ${langues()}
        </div>
      </div>`;
    const p = document.getElementById("pied");
    const maj = document.body.dataset.majTexte || "";
    if (p) p.innerHTML = `
      <div class="wrap">
        <a class="ds-signature" href="https://clicvia.com/${T("", "ar/")}" rel="noopener">Clicvia</a>
        <div class="pied-logo"><img src="${racine}assets/logo.svg" alt="" width="24" height="24"> ${T("Alertes appels d'offres Tunisie", "تنبيهات طلبات العروض تونس")}</div>
        <nav>
          <a href="${site || "./"}">${T("Tous les appels d'offres", "كل طلبات العروض")}</a>
          <a href="${site}#metiers">${T("Par métier", "حسب الاختصاص")}</a>
          <a href="${site}#gouvernorats">${T("Par gouvernorat", "حسب الولاية")}</a>
          <a href="${site}encheres/">${T("Ventes aux enchères", "البيوعات بالمزاد")}</a>
          <a href="${site}rapports/">${T("Rapports du mois", "تقارير الشهر")}</a>
          <a href="${site}comment-repondre/">${T("Comment répondre à un appel d'offres", "كيف تشارك في طلب عروض")}</a>
          <a href="${site}publier/">${T("Publier un appel d'offres", "نشر طلب عروض")}</a>
          <a href="${site}abonnement/" data-clic="abonnement-pied">${T("Alertes Pro (abonnement)", "تنبيهات Pro (اشتراك)")}</a>
          <a href="${site}a-propos/">${T("Comment fonctionne le site ?", "كيف يعمل الموقع؟")}</a>
          <a href="${site}#avis">${T("Votre avis", "رأيك")}</a>
        <a href="https://clicvia.com/" rel="noopener" target="_blank">${T("Tous nos services", "كل خدماتنا")}</a>
        <a href="${T("https://clicvia.com/confidentialite/", "https://clicvia.com/ar/confidentialite/")}" rel="noopener">${T("Confidentialité", "الخصوصية")}</a>
        <a href="${T("https://clicvia.com/conditions/", "https://clicvia.com/ar/conditions/")}" rel="noopener">${T("Conditions d'utilisation", "شروط الاستعمال")}</a>
        </nav>
        <p>${T(`Source : <a href="https://www.marchespublics.gov.tn/fr/appels-doffres" rel="noopener">HAICOP — Haute Instance de la Commande Publique</a> (marchespublics.gov.tn). Chaque annonce renvoie à sa fiche officielle.`,
               `المصدر: <a href="https://www.marchespublics.gov.tn/ar/appels-doffres" rel="noopener">الهيئة العليا للطلب العمومي</a> (${iso("marchespublics.gov.tn")}). كل إعلان مرفق برابط بطاقته الرسمية.`)}</p>
        ${maj ? `<p>${T("Dernière lecture de la source : ", "آخر قراءة للمصدر: ")}${iso(maj)}</p>` : ""}
        <p>${T("Ce site n'est pas officiel : résumés indicatifs, seule la fiche officielle fait foi. Les noms des organismes appartiennent à leurs propriétaires.",
               "هذا الموقع ليس رسميًا: ملخصات للإرشاد فقط، والبطاقة الرسمية هي المرجع الوحيد. أسماء الهياكل ملك لأصحابها.")}</p>
        <p>© 2026 ${T("Alertes appels d'offres Tunisie — tous droits réservés.", "تنبيهات طلبات العروض تونس — جميع الحقوق محفوظة.")}</p>
      </div>`;
    document.querySelectorAll(".langue").forEach(b =>
      b.addEventListener("click", ev => { ev.preventDefault(); FIXE ? aller(FIXE === "ar" ? "fr" : "ar") : appliquer(html.lang === "ar" ? "fr" : "ar"); }));
    // bouton Partager (demande d'Ahmed) : menu de partage du téléphone, sinon WhatsApp avec le lien de la page
    document.querySelectorAll(".partager").forEach(b => b.addEventListener("click", async () => {
      const url = location.href.split("#")[0].replace(/[?&]lang=(fr|ar)/, ""), titre = document.title.split(" | ")[0];
      try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: "partage" + location.pathname.replace(/^\/appels-offres-tunisie\//, "/"), title: "Partage", event: true }); } catch (e) {}
      return window.partagerLien();
    }));
  }

  function appliquer(l) {
    if (FIXE) l = FIXE;                                           // page à une langue : jamais changée sur place
    html.lang = l; html.dir = l === "ar" ? "rtl" : "ltr";
    try { localStorage.setItem("langue", l); } catch (e) {}
    cadre();
    document.dispatchEvent(new Event("langue"));
  }
  document.addEventListener("DOMContentLoaded", () => appliquer(langue));

  // ---- Protection légère contre la copie (sans gêner les visiteurs) -------------------------
  // 1) Pas d'affichage dans le cadre (iframe) d'un autre site.
  try {
    if (window.top !== window.self && window.top.location.hostname !== location.hostname) window.top.location = location.href;
  } catch (e) { try { window.top.location = location.href; } catch (e2) {} }
  // 2) Images et photos : ni clic droit ni glisser-déposer.
  const estImage = t => t && t.closest && t.closest("img, svg, .hero-photo, .carte-tn");
  document.addEventListener("contextmenu", e => { if (estImage(e.target) && !e.target.closest("a, input, textarea")) e.preventDefault(); });
  document.addEventListener("dragstart", e => { if (estImage(e.target)) e.preventDefault(); });
  // 3) Texte copié depuis une carte : on ajoute la source et la mention « tous droits réservés ».
  document.addEventListener("copy", e => {
    const sel = window.getSelection ? String(window.getSelection()) : "";
    const n = window.getSelection && window.getSelection().anchorNode;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (!sel || !el || !el.closest || !el.closest(".ao, .liste, main") || el.closest("input, textarea")) return;
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/plain", sel + "\n\nSource : " + location.href.split("#")[0] + " — © Alertes appels d'offres Tunisie, tous droits réservés.");
    e.preventDefault();
  });
})();

/* Bouton « Partager ce rapport » des Rapports du mois (demande d'Ahmed, 18/10/2026) : UN seul bouton, en haut et en bas.
   Menu de partage du téléphone (Facebook, WhatsApp, LinkedIn…) ; sinon (ordinateur) « texte + lien » copié dans le
   presse-papiers, sinon fenêtre avec le lien. Le texte dit de quel site vient le rapport. HTML : robot/rapports.py. */
(function () {
  var NOM = { fr: "Alertes appels d'offres Tunisie", ar: "تنبيهات طلبات العروض تونس" }, DOMAINE = "appels-offres.clicvia.com";
  function texteRapport(b) {
    var ar = document.documentElement.lang === "ar";
    var titre = (ar ? b.getAttribute("data-titre-ar") : "") || b.getAttribute("data-titre-fr") || document.title.split(" | ")[0];
    var url = b.getAttribute("data-url") || location.href.split("#")[0];
    if (ar) url += (url.indexOf("?") < 0 ? "?" : "&") + "lang=ar";
    // AUCUNE adresse dans le texte (18/10/2026, vu par Ahmed) : Facebook prendrait la 1re adresse (l'accueil) au lieu du rapport
    var texte = ar ? titre + " — تقرير الشهر من " + NOM.ar + ":"
                   : titre + " — Rapport du mois d’" + NOM.fr + " :";
    return { titre: titre, texte: texte, url: url };
  }
  function message(b, t) {
    var zone = b.parentNode && b.parentNode.querySelector(".rp-copie");
    if (!zone) return;
    zone.textContent = t; zone.hidden = false;
    clearTimeout(zone._minuteur);
    zone._minuteur = setTimeout(function () { zone.hidden = true; }, 4000);
  }
  function copier(b, p) {
    var tout = p.texte + " " + p.url, ok = function () {
      message(b, document.documentElement.lang === "ar" ? "تم نسخ الرابط ✓ — الصقه حيث تريد" : "Lien copié ✓ — collez-le où vous voulez");
    }, secours = function () { try { window.prompt(document.documentElement.lang === "ar" ? "انسخ هذا الرابط:" : "Copiez ce lien :", p.url); } catch (x) {} };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(tout).then(ok, secours);
    } catch (x) {}
    secours();
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("button[data-partage-rapport]");
    if (!b) return;
    e.preventDefault();
    try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: "partage" + location.pathname, title: "Partage", event: true }); } catch (x) {}
    var p = texteRapport(b);
    if (navigator.share) {
      navigator.share({ title: p.titre, text: p.texte, url: p.url }).catch(function (err) {
        if (!err || err.name !== "AbortError") copier(b, p);
      });
      return;
    }
    copier(b, p);
  });
})();

/* Clics vers la page d'achat (25/11/2026, décision d'Ahmed) : tout lien data-clic="<nom>" (bouton doré de l'en-tête, lien du pied de page,
   bouton de l'accueil, encadrés des pages métier et gouvernorat, page « Comment fonctionne le site ? ») est compté dans GoatCounter comme
   un ÉVÉNEMENT « /appels-offres-tunisie/clic/<nom> » (préfixe du site dans le compteur commun). Rien si GoatCounter est absent ou bloqué ;
   le lien s'ouvre toujours normalement. Fichier externe : aucun script en ligne (CSP). */
(function () {
  var TITRES = { "abonnement-entete": "Clic vers les Alertes Pro (bouton de l'en-tête)", "abonnement-pied": "Clic vers les Alertes Pro (pied de page)",
    "abonnement-accueil": "Clic vers les Alertes Pro (bouton de l'accueil)", "abonnement-metier": "Clic vers les Alertes Pro (page d'un métier)",
    "abonnement-gouvernorat": "Clic vers les Alertes Pro (page d'un gouvernorat)", "abonnement-a-propos": "Clic vers les Alertes Pro (Comment fonctionne le site ?)" };
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[data-clic]");
    if (!a) return;
    var nom = (a.getAttribute("data-clic") || "").replace(/[^a-z-]/g, "");
    if (!nom) return;
    try { if (window.goatcounter && typeof window.goatcounter.count === "function")
      window.goatcounter.count({ path: "/appels-offres-tunisie/clic/" + nom, title: TITRES[nom] || "Clic " + nom, event: true }); } catch (x) {}
  });
})();

/* Installation sur le téléphone : service worker PRUDENT (sw.js : réseau d'abord pour les pages et les données).
   Seulement en https (jamais en file: pendant les tests locaux). */
if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    try { navigator.serviceWorker.register(BASE_SITE + "sw.js", { scope: BASE_SITE }).catch(() => {}); } catch (e) { /* rien : le site marche sans */ }
  });
}

/* >>> vidéo de présentation : page video/ partagée par le bouton « Partager » (outil vidéos d'Ahmed) */
/* Adresse du site (11 octobre 2026) : appels-offres.clicvia.com (racine « / ») ; l'ancienne adresse ah6259.github.io/appels-offres-tunisie/ redirige
   vers elle. BASE_SITE = dossier du site selon l'adresse ; GoatCounter garde le préfixe /appels-offres-tunisie (compteur commun). */
var BASE_SITE = /\.github\.io$/.test(location.hostname) ? "/appels-offres-tunisie/" : "/";
window.goatcounter = window.goatcounter || {};
window.goatcounter.path = function (p) { return BASE_SITE === "/" ? "/appels-offres-tunisie" + p : p; };
window.VIDEO_SITE = {"base": BASE_SITE, "defaut": "fr", "nom": {"fr": "Alertes appels d'offres Tunisie", "ar": "تنبيهات طلبات العروض تونس"}};
/* Bouton « Partager » (demande d'Ahmed, octobre 2026) : partage un LIEN vers la page vidéo du site (qui montre la vidéo
   de présentation, avec un gros bouton « Ouvrir le site ») + l'adresse du site dans le texte. WhatsApp et Facebook
   affichent l'aperçu de la page vidéo (grande image, vidéo lisible sur Facebook). Menu de partage du téléphone, sinon WhatsApp.
   Espace professionnels des annuaires : page « video-pro/ ». Réglages : window.VIDEO_SITE (juste au-dessus). */
(function () {
  var S = window.VIDEO_SITE, ORIGINE = S.base === "/" ? "https://appels-offres.clicvia.com" : "https://ah6259.github.io";
  function langue() { return document.documentElement.lang || S.defaut; }
  function M(o) { return o[langue()] || o[S.defaut] || o.fr; }
  // page vidéo à partager (et page du site correspondante) selon la page où l'on est
  window.pageVideo = function () {
    var chemin = location.pathname, pro = false;
    for (var i = 0; i < (S.pro || []).length; i++) if (chemin.indexOf(S.base + S.pro[i]) === 0) pro = true;
    var l = langue(), q = l !== S.defaut ? "?lang=" + l : "";
    return { page: ORIGINE + S.base + (pro ? "video-pro/" : "video/") + q, site: ORIGINE + S.base + (pro ? S.site_pro : "") + q + (pro ? (S.ancre_pro || "") : ""),
             titre: M(pro ? S.titre_pro : S.nom) };
  };
  window.partagerLien = function (titre, site) {
    var v = window.pageVideo(), t = titre || v.titre;
    if (site) v.site = site;
    var texte = t + "\n" + M({ fr: "Le site : ", ar: "الموقع: ", en: "The website: " }) + v.site + "\n" + M({ fr: "Regardez la vidéo :", ar: "شاهد الفيديو:", en: "Watch the video:" });
    function whatsapp() { window.open("https://wa.me/?text=" + encodeURIComponent(texte + " " + v.page), "_blank", "noopener"); return "whatsapp"; }
    if (navigator.share) {
      return navigator.share({ title: t, text: texte, url: v.page }).then(function () { return "lien"; }, function (e) {
        return e && e.name === "AbortError" ? "annule" : whatsapp();
      });
    }
    return Promise.resolve(whatsapp());
  };
  // page vidéo : textes dans la langue de la page (data-vfr / data-var / data-ven), vidéo de la langue (data-src-fr…)
  function traduire() {
    var l = langue();
    var el = document.querySelectorAll("[data-vfr]");
    for (var i = 0; i < el.length; i++) { var t = el[i].getAttribute("data-v" + l) || el[i].getAttribute("data-v" + S.defaut); if (t && el[i].textContent !== t) el[i].textContent = t; }
    var v = document.querySelector(".video-lecteur");
    if (v) {
      var s = v.getAttribute("data-src-" + l) || v.getAttribute("data-src-defaut") || v.getAttribute("src");
      if (!v.getAttribute("data-src-defaut")) v.setAttribute("data-src-defaut", v.getAttribute("src"));
      if (v.getAttribute("src") !== s) v.setAttribute("src", s);
      if (!v.getAttribute("data-poster-defaut")) v.setAttribute("data-poster-defaut", v.getAttribute("poster"));
      var po = v.getAttribute("data-poster-" + l) || v.getAttribute("data-poster-defaut");
      if (v.getAttribute("poster") !== po) v.setAttribute("poster", po);
    }
    // lien discret « Vidéo de présentation » en bas de l'accueil et de À propos -> la page vidéo
    var p = location.pathname.replace(/index\.html$/, "").replace(S.base + "ar/", S.base);
    if ((p === S.base || p === S.base + "a-propos/") && document.body) {   // body absent (langue posée dans <head>) : fait au DOMContentLoaded
      var b = document.getElementById("lien-video");
      if (!b) {
        b = document.createElement("p"); b.id = "lien-video"; b.className = "lien-video"; b.appendChild(document.createElement("a"));
        var m = document.querySelector("main"); if (m) m.insertAdjacentElement("afterend", b); else document.body.appendChild(b);
      }
      b.firstChild.href = S.base + "video/" + (l !== S.defaut ? "?lang=" + l : "");
      b.firstChild.textContent = M({ fr: "Vidéo de présentation", ar: "الفيديو التقديمي", en: "Presentation video" });
    }
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-partager-video]");
    if (!b) return;
    e.preventDefault();
    try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: "partage" + location.pathname.replace(S.base, "/"), title: "Partage", event: true }); } catch (x) {}
    window.partagerLien();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(traduire, 0); }); else setTimeout(traduire, 0);
  document.addEventListener("langue", function () { setTimeout(traduire, 0); });
  try { new MutationObserver(function () { setTimeout(traduire, 0); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] }); } catch (x) {}
})();
/* <<< vidéo de présentation */
