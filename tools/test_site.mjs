// Test automatique d'« Alertes appels d'offres Tunisie » — à lancer après chaque modification :
//   node tools/test_site.mjs                 (teste le site de ce dossier)
//   node tools/test_site.mjs --racine X      (teste une copie, ex. pour le sabotage volontaire)
// jsdom s'installe une fois par PC (dans ce dossier) :  npm install --no-save --no-package-lock jsdom
import { JSDOM } from "jsdom";
import { readFileSync, existsSync, readdirSync, statSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { createHash } from "crypto";
import { execFileSync } from "child_process";

const i = process.argv.indexOf("--racine");
const root = i > 0 ? process.argv[i + 1] : join(dirname(fileURLToPath(import.meta.url)), "..");
const URL_SITE = "https://appels-offres.clicvia.com/";
const lire = f => readFileSync(join(root, f), "utf8");
let erreurs = 0, total = 0;
const check = (desc, cond) => { total++; if (!cond) { console.log("FAIL " + desc); erreurs++; } else console.log("OK   " + desc); };
// LANGUES.LIENS (10/12/2026, même réparation que Documents) : Bing montrait la page arabe aux recherches françaises (aucun lien <a> lisible
// sans script vers l'autre langue). Chaque page à deux langues doit avoir, dans le HTML SERVI : un <a href hreflang rel="alternate"> vers
// CHAQUE autre version du <head>, <meta http-equiv="content-language"> = <html lang>, titre <= 60 (<= 70 en arabe) sans « … »,
// description 40-155 ; plan du site avec xmlns:xhtml et les mêmes xhtml:link que le <head>.
{
  const LL_BASE = "https://appels-offres.clicvia.com/";
  const plan = lire("sitemap.xml");
  const blocs = new Map([...plan.matchAll(/<url><loc>([^<]+)<\/loc>([\s\S]*?)<\/url>/g)].map(m => [m[1], m[2]]));
  const attrsDe = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1].toLowerCase(), m[2]]));
  const pb = [];
  let vues = 0;
  for (const f of (() => { const l = []; (function voir(d) { for (const x of readdirSync(join(root, d))) { const p = d ? d + "/" + x : x;
    if (["node_modules", ".git", "tools", "captures", "exemples"].includes(x) || x.startsWith(".")) continue;
    if (statSync(join(root, p)).isDirectory()) voir(p); else if (x === "index.html") l.push(p); } })(""); return l; })()) {
    const h = lire(f), url = new URL(f.replace(/index\.html$/, ""), LL_BASE).href;
    const tete = h.slice(0, h.indexOf("</head>"));
    const alt = {};
    for (const t of tete.match(/<link\b[^>]*>/g) || []) { const a = attrsDe(t); if (a.rel === "alternate" && a.hreflang && a.href) alt[a.hreflang] = a.href; }
    const autres = Object.entries(alt).filter(([l, u]) => l !== "x-default" && u !== url);
    if (!autres.length) continue;
    vues++;
    const lang = (h.match(/<html\b[^>]*\slang="([^"]+)"/) || [])[1] || "";
    const corps = h.replace(/<script\b[\s\S]*?<\/script>/g, "");
    const liens = [...corps.matchAll(/<a\b[^>]*>/g)].map(m => attrsDe(m[0])).filter(a => a.href);
    for (const [l, u] of autres)
      if (!liens.some(a => a.hreflang === l && new URL(a.href, url).href === u)) pb.push(`${f} : pas de lien <a hreflang="${l}"> vers ${u}`);
    if ((tete.match(/<meta http-equiv="content-language" content="([^"]*)">/) || [])[1] !== lang) pb.push(`${f} : content-language absent ou différent de lang="${lang}"`);
    const titre = ((tete.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');
    if (titre.length > (lang === "ar" ? 70 : 60) || /…|\.\.\./.test(titre)) pb.push(`${f} : titre ${titre.length} car. ou coupé « … »`);
    const desc = ((tete.match(/<meta name="description" content="([^"]*)">/) || [])[1] || "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');
    if (desc.length < 40 || desc.length > 155) pb.push(`${f} : description ${desc.length} car. (40-155)`);
    const b = blocs.get(url);
    if (b !== undefined) {
      const dans = new Set([...b.matchAll(/<xhtml:link\b[^>]*>/g)].map(m => attrsDe(m[0])).map(a => a.hreflang + " " + a.href));
      for (const [l, u] of Object.entries(alt)) if (!dans.has(l + " " + u)) pb.push(`sitemap.xml ${url} : xhtml:link ${l} ${u} manquant`);
    }
  }
  check(`LANGUES.LIENS : ${vues} pages à deux langues (lien <a hreflang> sans script, content-language, titre, description, xhtml:link)` + (pb.length ? " : " + pb.slice(0, 4).join(" | ") + (pb.length > 4 ? ` (+${pb.length - 4})` : "") : ""),
    vues >= 100 && !pb.length && /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/.test(plan));
}
{ // FREINS a b (10/12/2026, oui d'Ahmed) : b) « Voir un exemple : les alertes du jour » = les 3 derniers appels d'offres publiés (pages du site
  // qui existent), dans l'offre avant « Je m'inscris », replié, texte seulement ; a) choix « e-mail » CACHÉ tant que l'envoi est fermé.
  // Placé en tête : ces vérifications passent même si une partie plus bas du test s'arrête.
  for (const f of ["abonnement/index.html", "ar/abonnement/index.html"]) {
    const h = lire(f), m = h.match(/<details class="comment-pli exemples-alertes masque-si-paiement" id="exemples">([\s\S]*?)<\/details>/);
    const liens = m ? [...m[1].matchAll(/href="\.\.\/metier\/([a-z0-9-]+)\/#Tender-\d+"/g)].map(x => x[1]) : [];
    check(`${f} : 3 alertes d'exemple du jour dans l'offre (avant « Je m'inscris »), pages existantes, repliées, sans image`,
      !!m && liens.length === 3 && liens.every(x => existsSync(join(root, (f.startsWith("ar/") ? "ar/" : "") + "metier/" + x + "/index.html")))
      && h.indexOf('id="exemples"') > h.indexOf('id="offre"') && h.indexOf('id="exemples"') < h.indexOf('href="#inscription"') && !/<img|<svg/.test(m[1]));
    check(`${f} : choix « Recevoir mes alertes par » (Telegram / e-mail / les deux) présent, envoi par e-mail OUVERT le 10/12/2026`, (h.match(/name="canal"/g) || []).length >= 3 && /value="email"/.test(h) && /value="telegram"/.test(h));
  }
  check("exemple des alertes : bulle lisible en clair et en sombre (variables du thème)", /\.msg-alerte\{background:var\(--bleu-tres-clair\)[^}]*color:var\(--texte\)/.test(lire("assets/style.css")));
  // 10/12/2026 (Ahmed : « frais de 2 DT : à retirer ») : jamais de phrase sur les frais de l'application de paiement
  const frais = /environ 2\s*DT|frais de l.application|معاليم (?:تطبيق|التطبيق)/i;
  const fautifs = ["abonnement/index.html", "ar/abonnement/index.html", "abonnement/conditions/index.html", "ar/abonnement/conditions/index.html"].filter(f => frais.test(lire(f)));
  check("frais de l'application (2 DT) absents (offre, conditions)" + (fautifs.length ? " : " + fautifs.join(", ") : ""), !fautifs.length);
}

// ---- Données de référence (même règle que construire_site.py) ------------------
const etat = JSON.parse(lire("donnees/etat-source.json"));
const JOUR = etat.construit_le;
const plus = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const brut = JSON.parse(lire("donnees/appels-offres.json"));
const tous = Object.values(brut.appels_offres);
// Métiers du site = liste METIERS de robot/construire_site.py (un nouveau métier ne casse plus les tests ; 23/11/2026, Assurances)
const METIERS_SITE = (() => { const b = lire("robot/construire_site.py").split("\nMETIERS = [")[1].split("\n]")[0];
  return [...b.matchAll(/^\s*\("[^"]*",\s*"([^"]+)"/gm)].map(m => m[1]); })();
const NB_METIERS = METIERS_SITE.length;
const ouverts = tous.filter(a => a.date_limite ? a.date_limite >= JOUR : (a.date_publication && a.date_publication >= plus(JOUR, -30)));
check(`données : ${ouverts.length} appels d'offres ouverts le ${JOUR} (au moins 1)`, ouverts.length > 0);

// ---- Chargement d'une page comme un navigateur ---------------------------------
// 19/11/2026 (accueil léger, CV.3) : une longue liste n'a que ses 30 premières annonces dans la page, le reste dans liste.json (même
// langue) chargé au 1er geste. Le faux navigateur lit ce fichier (fetch) ; page() charge la liste complète sauf avec { leger: true }.
async function page(chemin, params = "", { leger = false } = {}) {
  // UNE ADRESSE PAR LANGUE (08/11/2026) : la version arabe d'une page est ar/<chemin> (video/ garde ?lang=)
  if (/(^|&)lang=ar(&|$)/.test(params) && !chemin.startsWith("ar/") && existsSync(join(root, "ar", chemin))) chemin = "ar/" + chemin;
  // chaque <script src> est remplacé par son contenu, puis tout s'exécute dans l'ordre de la page
  const dossier = dirname(join(root, chemin));
  // (les scripts externes, comme GoatCounter, ne sont pas chargés)
  const html = lire(chemin).replace(/<script([^>]*) src="(?!https?:)([^"?]+)(\?[^"]*)?"([^>]*)><\/script>/g,
    (_, a, src) => `<script>${readFileSync(join(dossier, src), "utf8").replace(/<\/script/gi, "<\\/script")}</script>`);   // « </script> » écrit dans un commentaire (pass-commun.js) ne coupe pas la balise
  const dom = new JSDOM(html, { url: URL_SITE + chemin.replace("index.html", "") + "?" + params,
                               runScripts: "dangerously", pretendToBeVisual: true });
  dom.window.fetch = async u => { const f = join(dossier, String(u).split("?")[0]); return existsSync(f) ? { ok: true, json: async () => JSON.parse(readFileSync(f, "utf8")) } : { ok: false, status: 404 }; };
  await new Promise(ok => dom.window.addEventListener("load", ok));
  const l = dom.window.document.getElementById("liste"), q = dom.window.document.getElementById("f-q");
  if (!leger && l && l.dataset.reste && q) { q.dispatchEvent(new dom.window.Event("focus")); await new Promise(r => setTimeout(r, 80)); }
  return dom.window;
}
const PASS_JS = readFileSync(join(root, "assets/pass-commun.js"), "utf8") + "\n" + readFileSync(join(root, "assets/pass-reglages.js"), "utf8");
const EMAIL_AUTO_OK = /emailAuto: true,/.test(readFileSync(join(root, "assets/pass-reglages.js"), "utf8"));   // e-mail automatique en service (A.17)
const texte = el => (el ? el.textContent : "").replace(/[⁦-⁩ ]/g, " ").replace(/\s+/g, " ").trim();
// cartes retenues par les filtres (les 15 premières sont affichées, la suite avec « Afficher plus »)
// 15/12/2026 : les cartes non montrées sont gardées HORS de la page (§ 60) : lues par le crochet window.aoCartes()
const toutesCartes = d => d.defaultView.aoCartes ? d.defaultView.aoCartes() : [...d.querySelectorAll("#liste .ao")];
const visibles = d => toutesCartes(d).filter(c => c.dataset.ok === "1");
const parId = (d, id) => toutesCartes(d).find(c => c.id === id) || d.getElementById(id);
const affichees = d => [...d.querySelectorAll("#liste .ao")].filter(c => !c.hidden);
const changer = (w, id, v) => { const s = w.document.getElementById(id); s.value = v; s.dispatchEvent(new w.Event("change")); };

// ---- 0. Lieux (règle commune § 11.11, 18/10/2026) : les gouvernorats proposés = les 24 de La Poste + les exceptions listées ici
//      (groupes qui ne sont PAS des gouvernorats : « national », « plusieurs »), dans les deux sens : toutes présentes, rien d'autre
{ const OFFICIELS = ["ariana", "beja", "ben arous", "bizerte", "gabes", "gafsa", "jendouba", "kairouan", "kasserine", "kebili", "kef", "mahdia",
    "manouba", "medenine", "monastir", "nabeul", "sfax", "sidi bouzid", "siliana", "sousse", "tataouine", "tozeur", "tunis", "zaghouan"];
  const EXCEPTIONS = { "national": "National / non précisé", "plusieurs": "Plusieurs gouvernorats" };   // relues à la main
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/-/g, " ").replace(/^(la|le) /, "").trim();
  const exact = (l, avec) => { const n = l.map(norm), att = [...OFFICIELS, ...avec.map(norm)];
    return n.length === att.length && new Set(n).size === n.length && att.every(o => n.includes(o)) && n.every(x => att.includes(x)); };
  const acc = lire("index.html");
// 08/11/2026 (plan SEO d'Ahmed, tous les sites) : titre <= 70 caractères et description <= 170 sur chaque page construite (Google coupe au-delà)
{ const dec = x => x.replace(/&#x27;|&#39;|&apos;/g, "’").replace(/&amp;/g, "&").replace(/&quot;/g, '"'), longs = [], toutes = [];
  const voir = d => { for (const x of readdirSync(join(root, d))) { const p = (d ? d + "/" : "") + x; if (x === "node_modules" || x.startsWith(".")) continue;
    if (statSync(join(root, p)).isDirectory()) voir(p); else if (x === "index.html") toutes.push(p); } }; voir("");
  for (const p of toutes) { const h = lire(p); const t = dec((h.match(/<title>([^<]*)<\/title>/) || [])[1] || ""), d = dec((h.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "");
    if (t.length > 70 || t.length < 10) longs.push(`${p} titre ${t.length}`); if (d.length > 170 || d.length < 40) longs.push(`${p} description ${d.length}`); }
  check(`SEO : titre de 10 à 70 caractères et description de 40 à 170 sur les ${toutes.length} pages` + (longs.length ? " — " + longs.slice(0, 4).join(" ; ") : ""), toutes.length > 30 && longs.length === 0); }
  const m = acc.match(/<select id="f-gouv"[^>]*>([\s\S]*?)<\/select>/);
  const vals = m ? [...m[1].matchAll(/<option value="([^"]*)"/g)].map(o => o[1]).filter(Boolean) : [];
  check("lieux : liste « Gouvernorat » de l'accueil = les 24 gouvernorats officiels + « national » et « plusieurs », rien d'autre", exact(vals, Object.keys(EXCEPTIONS)));
  check("lieux : pages de gouvernorat = les 24 officiels + « national » et « plusieurs », rien d'autre",
    exact(readdirSync(join(root, "gouvernorat")).filter(n => existsSync(join(root, "gouvernorat", n, "index.html"))), Object.keys(EXCEPTIONS)));
  check("lieux : carte de l'accueil = une bulle par gouvernorat officiel, rien d'autre", exact([...acc.matchAll(/class="tn-b[^"]*" data-gouv="([^"]+)"/g)].map(x => x[1]), []));
  check("lieux : chaque appel d'offres est rangé dans un gouvernorat officiel ou une exception listée",
    tous.every(a => OFFICIELS.includes(norm(a.gouvernorat)) || Object.values(EXCEPTIONS).includes(a.gouvernorat))); }

// ---- 1. Accueil ----------------------------------------------------------------
for (const [f, lg] of [["index.html", "fr"], ["ar/index.html", "ar"]]) {
  const wl = await page(f, `lang=${lg}&jour=${JOUR}`, { leger: true }), dl = wl.document, l = dl.getElementById("liste");
  const reste = f.replace("index.html", "liste.json"), jr = existsSync(join(root, reste)) ? JSON.parse(lire(reste)).html : "";
  check(`accueil léger (${lg}) : 30 annonces au plus dans la page, le reste dans ${reste} (même langue), vrai total affiché`,
    !!l.dataset.reste && toutesCartes(dl).length <= 30 && dl.querySelectorAll("#liste .ao").length <= 15 && toutesCartes(dl).length + (jr.match(/<article class="ao/g) || []).length === ouverts.length
    && texte(dl.getElementById("compte")).includes(String(ouverts.length))
    && (lg === "ar" ? !/data-l="fr"/.test(jr) : !/data-l="ar"/.test(jr)));
  changer(wl, "f-tri", "recent"); await new Promise(r => setTimeout(r, 80));
  check(`accueil léger (${lg}) : un filtre ou un tri charge toute la liste`, toutesCartes(dl).length === ouverts.length && dl.querySelectorAll("#liste .ao").length <= 15);
}
let w = await page("index.html", `lang=fr&jour=${JOUR}`);
let d = w.document;
let cartes = visibles(d);
check(`accueil : ${ouverts.length} cartes retenues`, cartes.length === ouverts.length);
check("accueil : 5 cartes affichées d'abord (liste courte, 30/12/2026), les suivantes cachées", affichees(d).length === Math.min(5, ouverts.length) &&
  affichees(d).every((c, k) => c === cartes[k]));
if (ouverts.length > 20) {
  check("bouton « Afficher plus » avec le nombre restant", !d.getElementById("plus").hidden && texte(d.getElementById("plus")).includes(String(ouverts.length - 5)));
  check("choix « Afficher par page : 5 · 10 · 20 » visible", !d.getElementById("par-choix").hidden && d.querySelectorAll("#par-choix [data-par]").length === 3);
  d.getElementById("plus").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  check("« Afficher plus » montre 5 cartes de plus", affichees(d).length === 10);
  d.querySelector('#par-choix [data-par="20"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  check("choix « 20 » : 20 cartes, et « Afficher plus » en ajoute 20", affichees(d).length === 20
    && (d.getElementById("plus").dispatchEvent(new w.MouseEvent("click", { bubbles: true })), affichees(d).length === Math.min(40, ouverts.length)));
  d.querySelector('#par-choix [data-par="5"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  check("choix « 5 » : retour à 5 cartes", affichees(d).length === 5);
}
// Images : icône du métier sur chaque carte, sprite, carte de la Tunisie, illustration
check("images : icône du métier sur chaque carte (symbole existant)", cartes.every(c => {
  const u = c.querySelector(".ic-m use"); return u && d.getElementById(u.getAttribute("href").slice(1)) && u.getAttribute("href") === "#i-" + c.dataset.metier; }));
check(`images : ${NB_METIERS} icônes de métier dans la page (une par métier de METIERS, au moins 10)`, NB_METIERS >= 10 && d.querySelectorAll("symbol[id^='i-']").length === NB_METIERS);
// Vraies photos : chaque fichier de assets/photos a un crédit (auteur + licence) sous la photo ET dans « À propos »
const photos = existsSync(join(root, "assets/photos")) ? readdirSync(join(root, "assets/photos")).filter(f => /\.(jpe?g|webp|png)$/i.test(f)) : [];
const cssPhotos = lire("assets/style.css").replace(/\s+/g, "");
check("photo du bandeau : mosaïque de vraies photos (téléphone 2 × 2, ordinateur 4 côte à côte), dégradé bleu, ≤ 150 Ko",
  photos.length >= 2 && !!d.querySelector(".hero.hero-photo") &&
  /hero-photo\{background:linear-gradient\([^)]*rgba[^;]*url\(photos\/marches-publics-mosaique-carre\.jpg\)/.test(cssPhotos) &&
  /@media\(min-width:700px\)\{\.hero\.hero-photo\{background-image:linear-gradient\([^;]*url\(photos\/marches-publics-mosaique\.jpg\)/.test(cssPhotos) &&
  photos.every(f => statSync(join(root, "assets/photos", f)).size <= 150000));
check("photo du bandeau : plus la photo du casque de chantier (pas que le BTP)", !photos.some(f => /chantier-monastir/.test(f)) && !/chantier-monastir/.test(cssPhotos));
const credit = d.querySelector("main .credit-photo");
const creditAuteurs = ["Habib M'henni", "Touzrimounir", "M. Rais"];
check("photo du bandeau : crédit de CHAQUE photo affiché (4 auteurs, licences CC, liens source Wikimedia)", !!credit &&
  creditAuteurs.every(a => texte(credit).includes(a)) && (texte(credit).match(/CC BY/g) || []).length === 4 &&
  [...credit.querySelectorAll("a")].filter(a => /commons\.wikimedia\.org\/wiki\/File:/.test(a.href)).length === 4 &&
  photos.every(f => (credit.dataset.photo || "").split(" ").includes("assets/photos/" + f)));
const bulles = [...d.querySelectorAll(".carte-tn .tn-b")];
{ const acc = lire("index.html"), G24 = bulles.map(b => b.dataset.gouv);
  check("carte de la Tunisie EN HAUT (bandeau) de l'accueil et de chaque page de gouvernorat, avant la liste (règle d'Ahmed du 08/10/2026, comme les annuaires)",
    /class="hero-carte"/.test(acc) && acc.indexOf('class="hero-carte"') < acc.indexOf('id="liste"')
    && G24.every(g => (h => h.indexOf('class="hero-carte petite"') > 0 && h.indexOf('class="hero-carte petite"') < h.indexOf('id="liste"')
      && new RegExp(`class="tn-b[^"]*actif" data-gouv="${g}"`).test(h))(lire(`gouvernorat/${g}/index.html`))));
  check("carte : nombres recalculés par le navigateur seulement sur l'accueil", /if \((charge && )?document\.getElementById\("f-gouv"\)\) document\.querySelectorAll\("\.tn-b\[data-gouv\] text"\)/.test(lire("assets/app.js"))); }
check("carte de la Tunisie : 24 gouvernorats, chacun lien vers sa page", bulles.length === 24 &&
  bulles.every(b => b.getAttribute("href") === `gouvernorat/${b.dataset.gouv}/`));
check("carte de la Tunisie : nombre de chaque bulle = appels d'offres ouverts du gouvernorat", bulles.every(b => {
  const t = b.querySelector("text"); const n = cartes.filter(c => c.dataset.gouv === b.dataset.gouv).length;
  return t ? +t.textContent === n : n === 0; }));
check("accueil : chaque carte a un lien « fiche officielle » HAICOP vers SON numéro",
  cartes.every(c => { const a = c.querySelector("a.officiel");
    return a && a.href === "https://www.marchespublics.gov.tn/fr/appels-doffres/" + c.id && a.target === "_blank" && a.rel.includes("noopener"); }));
check("accueil : chaque carte a objet, acheteur, date limite et caution",
  cartes.every(c => texte(c.querySelector("h3")) && c.querySelector(".acheteur") && texte(c.querySelector(".limite b")) && c.querySelectorAll(".ao-infos > div").length === 2));
check("accueil : objets laissés dans leur langue (sens arabe pour un objet arabe)",
  cartes.every(c => { const h = c.querySelector("h3"); return /[؀-ۿ]/.test(h.textContent) ? h.dir === "rtl" : h.dir === "ltr"; }));
const lims = cartes.map(c => c.dataset.limite || "9999");
check("accueil : tri par date limite la plus proche", lims.every((x, k) => !k || lims[k - 1] <= x));
const ecart = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
check("accueil : date limite en rouge si moins de 7 jours (et seulement alors)",
  cartes.every(c => c.classList.contains("urgent") === (!!c.dataset.limite && ecart(c.dataset.limite, JOUR) < 7)));
check("accueil : « dans N jours » calculé", cartes.every(c => /jours|aujourd|demain|fiche/.test(texte(c.querySelector(".reste")))));
check("accueil : compteur « nouveaux » présent", /^\d+$/.test(texte(d.querySelector("#r-nouveaux b"))) && /nouveaux/.test(texte(d.querySelector("#r-nouveaux span"))));
check("accueil : compteur des ouverts = cartes", +texte(d.querySelector("#r-ouverts b")) === ouverts.length);
check("accueil : plus de rangée de badges sans lien ; « Gratuit » dans le texte d'intro court (FR + AR, TITRES.COURTS § 93 du 16/12/2026 : « sans inscription » retiré)",
  !d.querySelector(".confiance, .badge-c") && /Gratuit\./.test(texte(d.querySelector(".intro"))) && texte(d.querySelector(".intro")).split(/\s+/).length <= 14 && /مجاني\./.test(texte((await page("index.html", `lang=ar&jour=${JOUR}`)).document.querySelector(".intro"))));   // l'arabe est sur ar/ (08/11/2026)
check("accueil : pastille « Mis à jour le … » avec la date de la dernière lecture",
  texte(d.querySelector('.maj [data-l="fr"]')) === "Mis à jour le" && /\d\d\/\d\d\/\d{4}/.test(texte(d.querySelector(".maj"))));
// 02/12/2026 : quand la lecture du jour a échoué et que les données ont 2 jours ou plus (etat-source.json « bandeau_visible »),
// l'avertissement daté DOIT être là ; sinon il ne doit pas l'être (le test supposait toujours des données du jour : rouge à tort)
check(etat.bandeau_visible ? "accueil : avertissement daté quand les données ont 2 jours ou plus (bandeau_visible)" : "accueil : pas d'avertissement quand les données sont du jour",
  etat.bandeau_visible ? d.getElementById("alerte-panne").classList.contains("on") && /depuis le \d\d\/\d\d\/\d{4}/.test(texte(d.getElementById("alerte-panne")))
    : !d.getElementById("alerte-panne").classList.contains("on"));
check("accueil : liens vers les pages métiers et gouvernorats",
  d.querySelectorAll("#grille-metiers a").length === NB_METIERS && d.querySelectorAll("#grille-gouv a").length === 26);
check("accueil : aucun lien vide ou javascript:", [...d.querySelectorAll("a")].every(a => a.getAttribute("href") && !/^javascript:/i.test(a.getAttribute("href"))));

// Filtre métier
const parMetier = {};
ouverts.forEach(a => parMetier[a.metier] = (parMetier[a.metier] || 0) + 1);
const slugM = Object.fromEntries([...d.querySelectorAll("#f-metier option")].map(o => [o.dataset.fr, o.value]));
const metierMax = Object.keys(parMetier).sort((a, b) => parMetier[b] - parMetier[a])[0];
const optM = [...d.querySelectorAll("#f-metier option")].find(o => o.value && cartes.some(c => c.dataset.metier === o.value) &&
  cartes.filter(c => c.dataset.metier === o.value).length === parMetier[metierMax]);
check(`filtre métier : option trouvée pour « ${metierMax} »`, !!optM);
changer(w, "f-metier", optM.value);
cartes = visibles(d);
check(`filtre métier : ${parMetier[metierMax]} cartes, toutes du bon métier`, cartes.length === parMetier[metierMax] && cartes.every(c => c.dataset.metier === optM.value));
check("filtre métier : compteur mis à jour", texte(d.getElementById("compte")).startsWith(String(cartes.length)));
check("filtre métier : nombre affiché dans l'option", optM.textContent.includes(`(${parMetier[metierMax]})`));
// Filtre gouvernorat combiné
const g = cartes[0].dataset.gouv;
changer(w, "f-gouv", g);
cartes = visibles(d);
check("filtres métier + gouvernorat combinés", cartes.length >= 1 && cartes.every(c => c.dataset.metier === optM.value && c.dataset.gouv === g));
d.getElementById("effacer").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
check("bouton « Tout afficher » remet tout", visibles(d).length === ouverts.length);
// Gouvernorat seul
changer(w, "f-gouv", g);
check("filtre gouvernorat seul", visibles(d).every(c => c.dataset.gouv === g) && visibles(d).length === ouverts.filter(a => parId(d, a.numero).dataset.gouv === g).length);
check("la carte suit le filtre : le gouvernorat choisi, et lui seul, est entouré sur la carte (règle § 11.11)",
  (a => g === "national" || g === "plusieurs" ? a.length === 0 : a.length === 1 && a[0].dataset.gouv === g)([...d.querySelectorAll(".carte-tn .tn-b.actif")]));
changer(w, "f-gouv", "");
// Tri « plus récents »
changer(w, "f-tri", "recent");
const pubs = visibles(d).map(c => c.dataset.pub);
check("tri « plus récents d'abord »", pubs.every((x, k) => !k || pubs[k - 1] >= x));
changer(w, "f-tri", "limite");
// Filtre dans l'adresse
w = await page("index.html", `lang=fr&jour=${JOUR}&metier=${optM.value}`);
check("filtre dans l'adresse (?metier=…)", visibles(w.document).length === parMetier[metierMax]);

// ---- Recherche « au son » (règle commune § 27, 18/10/2026, demande d'Ahmed) : deux écritures d'un même nom = même résultat
{ const w2 = await page("index.html", `lang=fr&jour=${JOUR}`), d2 = w2.document, fq = d2.getElementById("f-q"), S = w2.sonRecherche;
  const chercher = t => { fq.value = t; fq.dispatchEvent(new w2.Event("input")); return visibles(d2).map(c => c.id); };
  const commun = join(root, "..", "projets-ahmed", "outils communs", "recherche-au-son", "son.js");
  check("recherche au son : assets/son.js chargé avant app.js (copie identique de l'outil commun quand il est présent)", !!S &&
    (!existsSync(commun) || readFileSync(commun, "utf8") === lire("assets/son.js")));
  const paires = [["Djerba", "Jerba"], ["Kairouan", "Qairouan"], ["Hammamet", "Hamamet"], ["Houmt Souk", "Houmet Essouk"]];
  check("recherche au son : Djerba = Jerba, Kairouan = Qairouan, Hammamet = Hamamet, Houmt Souk = Houmet Essouk (même résultat)",
    paires.every(([a, b]) => chercher(a).join() === chercher(b).join()) &&
    paires.every(([a, b]) => S.trouve(S.cle("Commune de " + a), b) && S.trouve(S.cle("Commune de " + b), a)));
  // une paire tirée des VRAIES cartes : un mot d'un titre écrit avec une consonne doublée (« travaux » -> « travvaux »)
  const mots = toutesCartes(d2).flatMap(c => ((c._q || c.textContent.toLowerCase()).match(/\b[a-z]{6,}\b/g) || []).map(m => [m, c.id]));
  const [mot, id] = mots.find(([m]) => /(?<=[a-z])[aeiou][bcdfglmnprstv][aeiou]/.test(m)) || ["", ""];
  const double = mot.replace(/(?<=[a-z])([aeiou])([bcdfglmnprstv])(?=[aeiou])/, "$1$2$2");
  const triple = mot.replace(/(?<=[a-z])([aeiou])([bcdfglmnprstv])(?=[aeiou])/, "$1$2$2$2");   // lettre triplée (« demisssion ») ; jamais au début du mot : « ettudes » y serait lu comme l'article (« Ettadhamen » = « Tadhamen »)
  const r1 = chercher(mot), r2 = chercher(double);
  check(`recherche au son : « ${mot} » écrit « ${double} » ou « ${triple} » trouve les mêmes cartes ; « demisssion » = « Démission »`, !!mot && r2.includes(id) && r2.length > 0 && r2.every(x => r1.includes(x))
    && chercher(triple).join() === r2.join() && S.trouve(S.cle("Démission"), "demisssion"));
  check("recherche au son : une recherche absurde (« zzzzqqq ») ne trouve toujours rien", chercher("zzzzqqq").length === 0);
  chercher(""); }

// Expiration et ancienneté selon la date du VISITEUR
const premier = ouverts.filter(a => a.date_limite).sort((a, b) => a.date_limite.localeCompare(b.date_limite))[0];
w = await page("index.html", `lang=fr&jour=${plus(premier.date_limite, 1)}`);
d = w.document;
check("un appel d'offres expiré (date du visiteur) est masqué", parId(d, premier.numero).hidden);
// date fixe (3 jours après les données) : le 09/10/2026 un appel d'offres fermait le jour même, « 1er délai + 1 » ne faisait qu'1 jour
w = await page("index.html", `lang=fr&jour=${plus(JOUR, 3)}`);
d = w.document;
check("données de plus de 2 jours : avertissement daté visible",
  d.getElementById("alerte-panne").classList.contains("on") && /depuis le \d\d\/\d\d\/\d{4}/.test(texte(d.getElementById("alerte-panne"))));
const dernier = ouverts.map(a => a.date_limite || "").sort().pop();
// une fiche SANS date limite reste montrée 30 jours après sa publication, quelle que soit la date du visiteur : elle ne peut pas « expirer »
const sansDate = ouverts.filter(a => !a.date_limite).length;
w = await page("index.html", `lang=fr&jour=${plus(dernier, 1)}`);
d = w.document;
check("tout expiré : plus aucune carte à date limite, message « aucun appel d'offres » si rien d'autre, site non vide (grilles, sources)",
  visibles(d).length === sansDate && affichees(d).length === sansDate && (sansDate > 0 || !d.getElementById("vide").hidden) && d.querySelectorAll("#grille-metiers a").length === NB_METIERS);
// le lendemain de la DERNIÈRE LECTURE RÉUSSIE (pas du jour de construction : le 16/11/2026, source HAICOP en panne d'un jour,
// le test prenait « construit le + 1 » = 2 jours après la lecture et sonnait rouge à tort ; règle § 51 : panne d'un jour = pas d'alerte)
const LU = (etat.derniere_lecture_reussie || JOUR).slice(0, 10);
w = await page("index.html", `lang=fr&jour=${plus(LU, 1)}`);
// page construite avec le bandeau (bandeau_visible) : il reste affiché quelle que soit la date du visiteur (data-panne="1")
check(etat.bandeau_visible ? "données d'hier, page construite en panne : avertissement gardé" : "données d'hier : pas encore d'avertissement",
  w.document.getElementById("alerte-panne").classList.contains("on") === !!etat.bandeau_visible);

// ---- 2. Arabe -------------------------------------------------------------------
w = await page("index.html", `lang=ar&jour=${JOUR}`);
d = w.document;
check("arabe : lang=ar et dir=rtl", d.documentElement.lang === "ar" && d.documentElement.dir === "rtl");
check("arabe : en-tête et pied en arabe", /طلبات العروض/.test(texte(d.getElementById("entete"))) && /جميع الحقوق محفوظة/.test(texte(d.getElementById("pied"))));
check("arabe : options des filtres en arabe", /كل الاختصاصات/.test(d.querySelector("#f-metier option").textContent));
check("arabe : compteur en arabe avec nombre isolé", /⁦\d+⁩ طلب عروض/.test(d.getElementById("compte").textContent));
check("arabe : « بعد N يومًا » sur les cartes", visibles(d).some(c => /يومًا|اليوم|غدًا/.test(c.querySelector(".reste").textContent)));
check("arabe : bouton court « Fr » vers le français (titre « Français »)", texte(d.querySelector(".langue")) === "Fr" && d.querySelector(".langue").title === "Français");
w = await page("index.html", `lang=fr&jour=${JOUR}`);
check("français par défaut avec ?lang=fr", w.document.documentElement.lang === "fr" && w.document.documentElement.dir === "ltr");

// ---- 3. Toutes les pages : SEO, sources, ©, cache ----------------------------
// Tuiles « icône + petit texte » qui ont l'air de boutons mais ne mènent nulle part (supprimées le 06/10/2026, demande d'Ahmed)
const tuilesSansLien = doc => [...doc.body.querySelectorAll("*")].filter(el => {
  if (/^(a|button|label|summary|svg|h[1-6]|b|strong|em|small|i|option|select|input|textarea|form|header|footer|nav|main|figure|img|section|article)$/i.test(el.tagName)) return false;
  if (el.closest("a,button,label,summary,header,footer,nav,form,svg,h1,[hidden],template")) return false; // h1 : logos du titre (§ 104, 30/12/2026)
  const f = el.firstElementChild;
  if (!f || f.tagName.toLowerCase() !== "svg" || el.querySelector("a,button,input,select,textarea")) return false;
  const t = el.textContent.replace(/\s+/g, " ").trim();
  return t.length > 0 && t.length < 90;
}).map(el => el.textContent.replace(/\s+/g, " ").trim().slice(0, 40));
const sitemap = lire("sitemap.xml");
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
check("sitemap : au moins 43 pages (accueil, 10 métiers, 26 gouvernorats, à propos, publier, enchères, abonnement, conditions, page vidéo)", urls.length >= 43 && urls.includes(URL_SITE + "video/"));
const v = createHash("sha1").update(Buffer.concat(["clicvia-ds/clicvia-ds.css", "style.css", "page.js", "moteur-commun.js", "son.js", "app.js", "avis.js", "pass-commun.js", "pass-reglages.js"].map(f => Buffer.from(readFileSync(join(root, "assets", f), "latin1").replace(/\r\n/g, "\n"), "latin1")))).digest("hex").slice(0, 8);
let okSeo = true, okSrc = true, okV = true, okH1 = true, okFichiers = true, okCopy = true, okTrad = true, okTuiles = true;
for (const u of urls) {
  const chemin = u.replace(URL_SITE, "") + "index.html";
  if (!existsSync(join(root, chemin))) { okFichiers = false; console.log("   page manquante : " + chemin); continue; }
  const h = lire(chemin);
  const seo = /<title>[^<]{20,}<\/title>/.test(h) && /<meta name="description" content="[^"]{50,}"/.test(h) &&
    h.includes(`<link rel="canonical" href="${u}">`) && (/^(ar\/)?rapports\/\d{4}-\d{2}\//.test(chemin) ? h.includes(`property="og:image" content="${u.replace(URL_SITE + "ar/", URL_SITE)}apercu-`) : h.includes(`property="og:image" content="${URL_SITE}${chemin === "video/index.html" ? "assets/video/apercu-video.jpg" : "assets/og-image-v6.jpg"}"`)) && h.includes(`<meta property="og:image:type" content="image/jpeg">`) &&
    /property="og:title"/.test(h) && /name="viewport"/.test(h);
  if (!seo) { okSeo = false; console.log("   SEO incomplet : " + chemin); }
  if (!(h.match(/\?v=([0-9a-f]+)/g) || []).every(x => x === "?v=" + v)) { okV = false; console.log("   ?v= périmé : " + chemin); }
  // une adresse par langue (08/11/2026) : page française = H1 français seul ; sa page ar/ = H1 arabe seul
  const estAr = chemin.startsWith("ar/");
  if (!(estAr ? /<h1><span data-l="ar">[^<]+(?:<br>[^<]+)?<\/span><\/h1>/.test(h) && !/data-l="fr"/.test(h) : /<h1><span data-l="fr">[^<]+(?:<br>[^<]+)?<\/span><\/h1>/.test(h) && !/data-l="ar"/.test(h))
      && !(/<h1 class="titre-alerte">/.test(h) && !(estAr ? /data-l="fr"/ : /data-l="ar"/).test(h)) // titre 2 lignes avec logos (§ 104)
      && !(chemin === "video/index.html" && /<h1 data-vfr="[^"]+" data-var="[^"]+">/.test(h))) { okH1 = false; console.log("   h1 une langue : " + chemin); }
  if (!/HAICOP/.test(h) || !/marchespublics\.gov\.tn/.test(h)) okSrc = false;
  if (!/©/.test(h)) okCopy = false;
  const morts = tuilesSansLien(new JSDOM(h).window.document);
  if (morts.length) { okTuiles = false; console.log("   tuile avec icône sans lien : " + chemin + " → " + morts.join(" | ")); }
  if (!/<html [^>]*translate="no"/.test(h) || !h.includes('<meta name="google" content="notranslate">')) { okTrad = false; console.log("   traduction automatique non bloquée : " + chemin); }
}
check("toutes les pages du sitemap existent", okFichiers);
// ---- UNE ADRESSE PAR LANGUE (08/11/2026, plan SEO d'Ahmed, phase 2 point 7 ; robot/langues.py) ----------
{ const dec = x => x.replace(/&#x27;|&#39;|&apos;/g, "’").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
  const existe = (depuis, rel) => { const c = rel.split("#")[0].split("?")[0]; if (!c) return true; return existsSync(join(root, dirname(depuis), c, c.endsWith("/") ? "index.html" : "")); };
  const pb = [], titres = new Map(), descs = new Map();
  const frs = urls.filter(u => !u.includes("/ar/") && !u.endsWith("/video/")).map(u => u.replace(URL_SITE, "") + "index.html");
  for (const p of frs) {
    const ar = "ar/" + p, chemin = p.replace("index.html", "");
    if (!existsSync(join(root, ar))) { pb.push(`${p} : pas de page arabe`); continue; }
    if (!urls.includes(URL_SITE + "ar/" + chemin)) pb.push(`${p} : page arabe absente du plan du site`);
    const f = lire(p), a = lire(ar);
    if (!/<html lang="fr" dir="ltr"[^>]*data-langue-fixe="fr"[^>]*data-autre-langue="([^"]*)"/.test(f)) pb.push(`${p} : data-langue-fixe`);
    if (!/<html lang="ar" dir="rtl"[^>]*data-site="[^"]*"[^>]*data-langue-fixe="ar"[^>]*data-autre-langue="([^"]*)"/.test(a)) pb.push(`${ar} : lang / dir / data-langue-fixe`);
    const versAr = (f.match(/data-autre-langue="([^"]*)"/) || [])[1], versFr = (a.match(/data-autre-langue="([^"]*)"/) || [])[1];
    if (!versAr || !existe(p, versAr) || !/ar\//.test(versAr)) pb.push(`${p} : bouton de langue -> ${versAr}`);
    if (!versFr || !existe(ar, versFr) || /ar\//.test(versFr)) pb.push(`${ar} : bouton de langue -> ${versFr}`);
    for (const [page_, url] of [[f, URL_SITE + chemin], [a, URL_SITE + "ar/" + chemin]]) {
      if (!page_.includes(`<link rel="canonical" href="${url}">`)) pb.push(`${url} : canonical`);
      if (!page_.includes(`<link rel="alternate" hreflang="fr" href="${URL_SITE}${chemin}">`) || !page_.includes(`<link rel="alternate" hreflang="ar" href="${URL_SITE}ar/${chemin}">`)
          || !page_.includes(`<link rel="alternate" hreflang="x-default" href="${URL_SITE}${chemin}">`)) pb.push(`${url} : hreflang`);
      const t = dec((page_.match(/<title>([^<]*)<\/title>/) || [])[1] || ""), dsc = dec((page_.match(/name="description" content="([^"]*)"/) || [])[1] || "");
      if (t.length < 10 || t.length > 70) pb.push(`${url} : titre de ${t.length} caractères`);
      if (dsc.length < 30 || dsc.length > 165) pb.push(`${url} : description de ${dsc.length} caractères`);
      if (titres.has(t)) pb.push(`${url} : même titre que ${titres.get(t)}`); titres.set(t, url);
      if (descs.has(dsc)) pb.push(`${url} : même description que ${descs.get(dsc)}`); descs.set(dsc, url);
    }
    if (!/[\u0600-\u06FF]/.test((a.match(/<title>([^<]*)<\/title>/) || [])[1] || "")) pb.push(`${ar} : titre pas en arabe`);
    if (/application\/ld\+json/.test(a)) pb.push(`${ar} : données Google françaises laissées sur la page arabe`);
    for (const m of a.matchAll(/\b(?:href|src|poster)="([^"]*)"/g)) { const u = m[1]; if (/^(https?:|mailto:|tel:|data:|#|\?)/.test(u) || /^\//.test(u)) continue; if (!existe(ar, u)) pb.push(`${ar} : ${u} introuvable`); }
  }
  check(`une adresse par langue : ${frs.length} pages françaises, chacune avec sa page arabe ar/ (une langue par page, hreflang, canonical, titres et descriptions <= 70 / 165 uniques, titres arabes, liens valides)` + (pb.length ? " — " + pb.slice(0, 6).join(" ; ") : ""), pb.length === 0);
// 08/11/2026 (leçon de Concours, robot Tests rouge) : TOUTE page française du site qui annonce une page arabe (hreflang ar) doit l'avoir sur le
// disque, même hors des pages du jour (langues.nettoyer ne retire une page arabe que si la page française a disparu).
{ const orphelines = []; (function parcourir(d, rel) { for (const f of readdirSync(d)) { if (f === "node_modules" || f === ".git" || f === "ar" || f === "tools") continue;
    const c = join(d, f), r = rel ? rel + "/" + f : f;
    if (statSync(c).isDirectory()) parcourir(c, r); else if (f === "index.html" && /hreflang="ar"/.test(readFileSync(c, "utf8")) && !existsSync(join(root, "ar", r))) orphelines.push(r); } })(root, "");
  check("une adresse par langue : toute page française qui annonce une page arabe l'a bien sur le disque" + (orphelines.length ? " — " + orphelines.slice(0, 5).join(" ; ") : ""), orphelines.length === 0); }
// 28/11/2026 (règle commune § 73 d'Ahmed : « une page = une seule langue, y compris les textes cachés ») : la carte de la Tunisie avait
// « <title>Ariana · أريانة : 26</title> » sur les pages françaises et « aria-label="Carte de la Tunisie : …" » sur les pages arabes ;
// « Voir comment faire » (bouton « ? » du paiement) restait en français sur ar/abonnement/. TOUTES les pages fabriquées (FR + ar/) :
// textes CACHÉS (<title> de la page et des dessins SVG, alt, aria-label, title, placeholder, meta description / og / twitter) ;
// page non arabe : aucune lettre arabe (sauf élément marqué lang="…" et bouton de langue) ; page arabe : aucune phrase française ;
// aucun data-ar-<attribut> laissé (robot/langues.py attributs_langue le traite).
{ const TEXTES_CACHES = h => { const out = []; const sans = h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
    for (const m of sans.matchAll(/<title\b([^>]*)>([^<]*)<\/title>/g)) if (!/\blang="ar"/.test(m[1])) out.push(["title", m[2]]);
    for (const m of sans.matchAll(/<[a-zA-Z][^<>]*>/g)) { const b = m[0];
      if ((/\slang="/.test(b) && !/^<html\b/i.test(b)) || /class="[^"]*\blangue-btn\b|\shreflang=|data-autre-langue/.test(b)) continue;
      for (const a of b.matchAll(/\s(alt|aria-label|title|placeholder)="([^"]*)"/g)) out.push([a[1], a[2]]);
      if (/^<meta\b/.test(b) && /(?:name|property)="(?:description|og:title|og:description|og:image:alt|twitter:title|twitter:description)"/.test(b)) {
        const c = b.match(/\scontent="([^"]*)"/); if (c) out.push(["meta", c[1]]); } }
    return out; };
  const FRANCAIS = v => { const t = v.replace(/&[a-z#0-9]+;/gi, " "); if (/[\u0600-\u06FF]/.test(t)) return false;
    const mots = t.match(/[A-Za-zÀ-ÿ’']{2,}/g) || [];
    return mots.length >= 2 && /[a-zàâçéèêëîïôûù]{3}/.test(t); };
  const pages = []; (function parcourir(d, rel) { for (const f of readdirSync(d)) { if (["node_modules", ".git", "tools", "captures"].includes(f)) continue;
    const c = join(d, f), r = rel ? rel + "/" + f : f; if (statSync(c).isDirectory()) parcourir(c, r); else if (f === "index.html") pages.push(r); } })(root, "");
  const fautes = [];
  for (const p of pages) { const h = lire(p), ar = p.startsWith("ar/");
    if (/\sdata-ar-(?:aria-label|title|alt|placeholder)=/.test(h)) fautes.push(`${p} : data-ar-… laissé`);
    for (const [k, v] of TEXTES_CACHES(h)) if (ar ? FRANCAIS(v) : /[\u0600-\u06FF]/.test(v)) { fautes.push(`${p} : ${k} « ${v.slice(0, 50)} »`); break; } }
  check(`une seule langue aussi dans les textes CACHÉS (titres SVG, alt, aria-label, title, placeholder, meta) : ${pages.length} pages FR + ar/`
    + (fautes.length ? " — " + fautes.slice(0, 6).join(" ; ") : ""), pages.filter(p => p.startsWith("ar/")).length > 50 && fautes.length === 0); }
  const wa = await page("index.html", "lang=ar"), allees = []; wa.allerVers = u => allees.push(u);
  wa.document.querySelector("#entete .langue").dispatchEvent(new wa.window.Event("click"));
  check("page arabe ar/ : lang=ar, en-tête en arabe, menu vers les pages arabes, bouton de langue -> page française", wa.document.documentElement.lang === "ar"
    && /طلبات العروض/.test(texte(wa.document.getElementById("entete"))) && wa.document.querySelector('#pied a[href="rapports/"]') !== null && allees[0] === "../"); }
check("toutes les pages : titre, description, canonical, og:image, og:title, viewport", okSeo);
check(`toutes les pages : ?v=${v} (empreinte des fichiers assets, change à chaque modification)`, okV);
check("toutes les pages : titre h1 en français ET en arabe", okH1);
check("toutes les pages : mention de la source HAICOP + lien officiel", okSrc);
check("toutes les pages : mention © (même sans JavaScript)", okCopy);
check("toutes les pages : aucune carte avec une icône sans lien (pas de faux bouton)", okTuiles);
check("toutes les pages : pas de traduction automatique par Chrome (translate=\"no\" + meta google notranslate)", okTrad);
w = await page("index.html", `jour=${JOUR}`);
check("pied de page : source HAICOP, « pas officiel », ©", /Source : HAICOP/.test(texte(w.document.getElementById("pied"))) &&
  /n'est pas officiel/.test(texte(w.document.getElementById("pied"))) && /© 2026/.test(texte(w.document.getElementById("pied"))));
try {
  const ld = JSON.parse(lire("index.html").match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  check("accueil : FAQ JSON-LD valide", ld["@type"] === "FAQPage" && ld.mainEntity.length >= 3);
} catch (e) { check("accueil : FAQ JSON-LD valide", false); }
check("accueil : seulement 9 balises <script> dont GoatCounter, moteur-commun.js, son.js, avis.js, theme.js (§ 100) et 2 données Google (aucun script venu des données)", (lire("index.html").match(/<script/g) || []).length === 9);
// 21/11/2026 (Google + IA) : données Google du site avec son éditeur Clicvia (signal de confiance)
try {
  const lds = [...lire("index.html").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const ws = lds.find(j => j["@type"] === "WebSite");
  check("accueil : JSON-LD WebSite avec l'éditeur Clicvia (Organization, clicvia.com)", !!ws && ws.url === "https://appels-offres.clicvia.com/" && ws.publisher && ws.publisher["@type"] === "Organization" && ws.publisher.url === "https://clicvia.com/");
} catch (e) { check("accueil : JSON-LD WebSite avec l'éditeur Clicvia (Organization, clicvia.com)", false); }

// ---- 4. Pages métier et gouvernorat ------------------------------------------
let okM = true, okG = true;
for (const u of urls.filter(x => x.startsWith(URL_SITE) && /^(metier|gouvernorat)\//.test(x.slice(URL_SITE.length)))) {   // pas les sous-pages des rapports
  const chemin = u.replace(URL_SITE, "") + "index.html";
  const [, type, slug] = chemin.match(/^(metier|gouvernorat)\/([^/]+)\//);
  const pw = await page(chemin, `jour=${JOUR}`);
  const cs = visibles(pw.document);
  const attendu = ouverts.filter(a => { const c = parId(d, a.numero); return c && c.dataset[type === "metier" ? "metier" : "gouv"] === slug; }).length;
  const ok = cs.every(c => c.dataset[type === "metier" ? "metier" : "gouv"] === slug) && cs.length === attendu &&
    (cs.length > 0 || !pw.document.getElementById("vide").hidden);
  if (!ok) { console.log(`   ${chemin} : ${cs.length} cartes, attendu ${attendu}`); type === "metier" ? okM = false : okG = false; }
}
check("pages métier : seulement les appels d'offres du métier (ou message « aucun »)", okM);
check("pages gouvernorat : seulement ceux du gouvernorat (ou message « aucun »)", okG);
w = await page("gouvernorat/tunis/index.html", `jour=${JOUR}`);
check("page gouvernorat : filtre métier présent, pas de filtre gouvernorat", !!w.document.getElementById("f-metier") && !w.document.getElementById("f-gouv"));
w = await page("metier/informatique/index.html", `jour=${JOUR}`);
check("page métier : grande icône du métier dans le bandeau", !!w.document.querySelector(".hero .hero-ic.ic-informatique use"));

// ---- 5. À propos, fichiers de base ------------------------------------------
w = await page("a-propos/index.html", "lang=fr");
const ap = texte(w.document.querySelector("main"));
check("à propos : avertissement « pas officiel » + « vérifiez toujours la fiche officielle »", /n'est pas officiel/.test(ap) && /vérifiez toujours la fiche officielle/.test(ap));
check("à propos : source HAICOP, TUNEPS, lecture lente", /HAICOP/.test(ap) && /TUNEPS/.test(ap) && /lentement/.test(ap));
check("robots.txt avec le sitemap", /Sitemap: https:\/\/appels-offres\.clicvia\.com\/sitemap\.xml/.test(lire("robots.txt")));
check("LICENSE « tous droits réservés »", /Tous droits réservés/i.test(lire("LICENSE")));
// taille d'une image JPEG : lue dans son en-tête SOF (marqueurs FFC0 à FFC2)
const tailleJpeg = b => { for (let o = 2; o < b.length - 9;) { const m = b[o + 1], n = b.readUInt16BE(o + 2);
  if (m >= 0xC0 && m <= 0xC2) return [b.readUInt16BE(o + 7), b.readUInt16BE(o + 5)]; o += 2 + n; } return [0, 0]; };
const jpg = readFileSync(join(root, "assets/og-image-v6.jpg"));
const [lj, hj] = tailleJpeg(jpg);
check("image d'aperçu v6 (mosaïque) 1200 × 630, source tools/og-image.html à jour", lire("tools/og-image.html").includes("og-image-v6.jpg") &&
  lire("tools/og-image.html").includes("marches-publics-mosaique") && creditAuteurs.every(a => lire("tools/og-image.html").includes(a)) && lj === 1200 && hj === 630);
check(`image d'aperçu JPEG < 250 Ko (sinon WhatsApp n'affiche qu'une petite vignette) : ${Math.round(jpg.length / 1024)} Ko`,
  jpg[0] === 0xFF && jpg[1] === 0xD8 && jpg.length < 250000);
check("logo, favicon, icône iPhone", ["assets/logo.svg", "favicon.ico", "assets/apple-touch-icon.png"].every(f => existsSync(join(root, f))));
// manifeste : id UNIQUE = chemin du site (sinon Chrome croit le site « déjà installé » : tous les sites partagent ah6259.github.io)
let man = {}; try { man = JSON.parse(lire("manifest.webmanifest")); } catch (e) {}
check("manifeste présent, id unique = chemin du site, start_url/scope ./, icônes 192, 512 et maskable existantes",
  man.id === "/" && man.start_url === "./" && man.scope === "./" && man.display === "standalone" && !!man.name && !!man.short_name
  && ["192x192", "512x512"].every(t => man.icons?.some(i => i.sizes === t)) && man.icons?.some(i => i.purpose === "maskable")
  && man.icons.every(i => existsSync(join(root, i.src))));
check("toutes les pages : lien vers le manifeste, icône iPhone et theme-color", urls.every(u => { const c = u.replace(URL_SITE, ""), r = "../".repeat(c.split("/").length - 1), h = lire(c + "index.html");
  return h.includes(`<link rel="manifest" href="${r}manifest.webmanifest">`) && h.includes(`<link rel="apple-touch-icon" href="${r}assets/apple-touch-icon.png">`) && h.includes('<meta name="theme-color"'); }));
check(".gitignore : node_modules et captures", /node_modules/.test(lire(".gitignore")) && /captures/.test(lire(".gitignore")));

// ---- 6. Recherche par mots-clés (FR + AR, accents, casse, numéro, résumé) ----------
const tape = (w, v) => { const q = w.document.getElementById("f-q"); q.value = v; q.dispatchEvent(new w.Event("input")); };
const norm = t => t.toLowerCase().normalize("NFKD").replace(/[\p{M}ـ]/gu, "")
  .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
// Appels d'offres de référence pris dans les données du jour (un numéro fixe finit par expirer : 11/11/2026, Tender-104049) :
// le résumé ATTENDU de chaque objet ouvert est calculé par le glossaire du robot lui-même (robot/glossaire.py).
const OUV = Object.entries(brut.appels_offres).filter(([, a]) => ouverts.includes(a)).map(([k, a]) => ({ ...a, id: k }));   // la clé = numéro (id de la carte)
const RESUMES = JSON.parse(execFileSync(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"), ["-c",
  "import json,sys; sys.path.insert(0, sys.argv[1]); import glossaire; " +
  "d = json.load(sys.stdin); print(json.dumps({k: glossaire.resumer(v) for k, v in d.items()}))", join(root, "robot")],
  { input: JSON.stringify(Object.fromEntries(OUV.map(a => [a.id, a.objet || ""]))), encoding: "utf8" }));
const motsFr = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z]+/).filter(m => m.length >= 5);
// objet en arabe avec un résumé français dont un mot (≥ 5 lettres) n'est pas dans l'objet : 104049 (« Grombalia ») tant qu'il est ouvert
const refAr = ["Tender-104049", ...OUV.map(a => a.id)].map(id => OUV.find(a => a.id === id))
  .find(a => a && RESUMES[a.id] && RESUMES[a.id].langue === "fr" && motsFr(RESUMES[a.id].texte).some(m => !motsFr(a.objet || "").includes(m)));
const ID_AR = refAr ? refAr.id : "(aucun)";
const MOT_TRAD = refAr ? motsFr(RESUMES[ID_AR].texte).find(m => !motsFr(refAr.objet || "").includes(m)) : "zzz";
const sansResume = ["Tender-104043", ...OUV.map(a => a.id)].find(id => OUV.some(a => a.id === id) && RESUMES[id] === null);
// 20/12/2026 : test fragile (§ 64, robots-tests-fragiles) : un jour sans objet arabe à résumé français OUVERT, les 3 essais de recherche qui en dépendent sont sautés (et le disent)
const SAUTE_AR = refAr ? "" : " — SAUTÉ : aucun objet arabe avec résumé français ouvert aujourd'hui";
check(`données : un objet arabe avec résumé français (${ID_AR}, mot « ${MOT_TRAD} ») et un objet sans résumé (${sansResume})${SAUTE_AR}`, !!sansResume);
w = await page("index.html", `lang=fr&jour=${JOUR}`);
d = w.document;
check("recherche : champ présent sur l'accueil, les pages métier, gouvernorat et enchères",
  !!d.getElementById("f-q") && ["metier/btp-genie-civil/index.html", "gouvernorat/sfax/index.html", "encheres/index.html"].every(c => /id="f-q"/.test(lire(c))));
tape(w, ID_AR);
check(`recherche : par numéro « ${ID_AR} » -> 1 carte${SAUTE_AR}`, !refAr || visibles(d).length === 1 && visibles(d)[0].id === ID_AR);
tape(w, "ETUDE");
check(`recherche : insensible aux accents et à la casse (« ETUDE » trouve « Étude », ${visibles(d).length} cartes)`,
  visibles(d).length >= 1 && visibles(d).some(c => /Étude/.test(c.querySelector("h3").textContent)));
// Cas pris dans les données du jour (un appel d'offres fixe finit par expirer) : un titre dont les 2 premiers mots ont un accent
tape(w, "");
const sansAcc = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const carteAcc = toutesCartes(d).filter(c => /^Tender-/.test(c.id)).find(c => {
  const m = c.querySelector("h3")?.textContent.trim().split(/\s+/).slice(0, 2);
  return m && m.length === 2 && /[éèêàâîôûç]/i.test(m.join(" ")) && m.every(x => x.length > 2);
});
const reqAcc = carteAcc ? sansAcc(carteAcc.querySelector("h3").textContent.trim().split(/\s+/).slice(0, 2).join(" ")) : "";
tape(w, reqAcc);
check(`recherche : « ${reqAcc} » (sans accent) retrouve le titre accentué (${carteAcc ? carteAcc.id : "aucune carte accentuée"})`,
  !!carteAcc && visibles(d).some(c => c.id === carteAcc.id));
tape(w, "تهيئه");
const nAm = visibles(d).length;
check(`recherche : en arabe, « تهيئه » trouve « تهيئة » (${nAm} cartes, toutes contiennent le mot)`,
  nAm >= 3 && visibles(d).every(c => norm(c.textContent).includes(norm("تهيئه"))));
tape(w, MOT_TRAD);
check(`recherche : trouve aussi dans le résumé traduit (« ${MOT_TRAD} » -> objet en arabe ${ID_AR})${SAUTE_AR}`,
  !refAr || visibles(d).some(c => c.id === ID_AR) && !motsFr(parId(d, ID_AR).querySelector("h3").textContent).includes(MOT_TRAD));
tape(w, "travaux bizerte");
check("recherche : plusieurs mots = tous présents", visibles(d).length >= 1 && visibles(d).every(c => /travaux/.test(norm(c.textContent)) && /bizerte|بنزرت/.test(norm(c.textContent))));
tape(w, "nabeul");
changer(w, "f-metier", "btp-genie-civil");
check("recherche + filtre métier combinés", visibles(d).length >= 1 && visibles(d).every(c => c.dataset.metier === "btp-genie-civil" && /nabeul|نابل/.test(norm(c.textContent))));
tape(w, "zzzqqq");
check("recherche sans résultat : message « aucun » + compteur 0", visibles(d).length === 0 && !d.getElementById("vide").hidden && texte(d.getElementById("compte")).startsWith("0"));
d.getElementById("effacer").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
check("« Tout afficher » vide aussi la recherche", d.getElementById("f-q").value === "" && visibles(d).length === ouverts.length);
w = await page("index.html", `lang=fr&jour=${JOUR}&q=${ID_AR}`);
check("recherche dans l'adresse (?q=…)" + SAUTE_AR, !refAr || visibles(w.document).length === 1 && visibles(w.document)[0].id === ID_AR);

// ---- 7. Résumé traduit (glossaire maison) --------------------------------------
w = await page("index.html", `lang=fr&jour=${JOUR}`);
d = w.document;
const tr = (parId(d, ID_AR) || d).querySelector(".trad");
check(`résumé traduit : objet arabe -> « ${refAr ? RESUMES[ID_AR].texte : ""} » (${ID_AR})`,
  !!tr && tr.lang === "fr" && texte(tr.querySelector(".trad-t")) === "≈ " + RESUMES[ID_AR].texte);
// le glossaire lui-même reste vérifié sur l'exemple connu (indépendant des données du jour)
check("résumé traduit : glossaire « مشروع تهيئة مركز رعاية المسنين بقرمبالية » -> « Aménagement — centre pour personnes âgées — Grombalia »",
  JSON.parse(execFileSync(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"), ["-c", "import json,sys; sys.path.insert(0, sys.argv[1]); import glossaire; print(json.dumps(glossaire.resumer(sys.argv[2])))",
    join(root, "robot"), "مشروع تهيئة مركز رعاية المسنين بقرمبالية"], { encoding: "utf8" }))?.texte === "Aménagement — centre pour personnes âgées — Grombalia");
// chaque carte affichée a exactement le résumé calculé par le glossaire (ou aucun)
const cartesTrad = toutesCartes(d).filter(c => c.id.startsWith("Tender-"));   // 30/12 : 5 cartes seulement dans la page (liste courte), les autres hors page
check(`résumé traduit : chaque carte ouverte = résumé du glossaire (ou rien) (${cartesTrad.length} cartes)`, cartesTrad.length >= 10 && cartesTrad.every(c => {
  const r = RESUMES[c.id], t = c.querySelector(".trad .trad-t");
  return r === undefined || (r === null ? !t : !!t && texte(t) === "≈ " + r.texte);
}));
check("résumé traduit : mention « traduction automatique approximative » sur chaque résumé",
  toutesCartes(d).flatMap(c => [...c.querySelectorAll(".trad")]).length >= 10 && toutesCartes(d).flatMap(c => [...c.querySelectorAll(".trad")]).every(t => /traduction automatique approximative/.test(texte(t))));
// un appel d'offres de l'exemple (104006, Carthage) peut être expiré un jour : sinon on prend un objet français quelconque affiché avec un résumé
check("résumé traduit : objet français -> résumé arabe (rtl)", (() => {
  const t = d.querySelector("#Tender-104006 .trad");
  if (t) return t.dir === "rtl" && /قرطاج/.test(t.textContent);
  const autres = [...d.querySelectorAll("#liste .ao .trad")].filter(x => x.dir === "rtl" && /[؀-ۿ]/.test(x.textContent));
  return autres.length > 0;
})());
check(`résumé traduit : rien d'affiché quand l'objet est trop peu reconnu (${sansResume})`, !!sansResume && !!parId(d, sansResume) && !parId(d, sansResume).querySelector(".trad"));

// ---- 8. Rappels avant la date limite (date du téléphone) -------------------------
const ref = ouverts.filter(a => a.date_limite).sort((a, b) => a.date_limite.localeCompare(b.date_limite)).pop();
const etiquette = async (n, lang = "fr") => { const pw = await page("index.html", `lang=${lang}&jour=${plus(ref.date_limite, -n)}`);
  return [pw, parId(pw.document, ref.numero).querySelector(".rappel")]; };
let [pw, r] = await etiquette(7);
check("étiquette « J-7 » 7 jours avant", !r.hidden && texte(r) === "J-7" && !r.classList.contains("fort"));
[pw, r] = await etiquette(2);
check("étiquette « J-2 » (rouge) 2 jours avant", !r.hidden && texte(r) === "J-2" && r.classList.contains("fort"));
[pw, r] = await etiquette(0);
check("étiquette « Dernier jour » le jour même", !r.hidden && texte(r) === "Dernier jour");
[pw, r] = await etiquette(2, "ar");
check("étiquette en arabe « بقي يومان »", texte(r) === "بقي يومان");
[pw, r] = await etiquette(8);
check("pas d'étiquette 8 jours avant", r.hidden);
[pw, r] = await etiquette(1);
const bt = pw.document.getElementById("bientot");
const items = [...pw.document.querySelectorAll("#bientot-liste li a")];
check("« Clôturent bientôt » : visible, au plus 5, la plus proche d'abord, lien vers la carte",
  !bt.hidden && items.length >= 1 && items.length <= 5 &&
  items.every(a => /^#Tender-\d+$/.test(a.getAttribute("href")) && !!pw.document.querySelector(a.getAttribute("href"))) &&
  ["Dernier jour", "J-1"].includes(texte(items[0].querySelector(".rappel"))));
w = await page("index.html", `lang=fr&jour=${plus(JOUR, -60)}`);
check("« Clôturent bientôt » caché quand rien ne clôture dans les 7 jours", w.document.getElementById("bientot").hidden);
// lien direct #Tender-… : carte montrée même au-delà des 15 premières
const loin = ouverts.slice().sort((a, b) => (b.date_limite || "9").localeCompare(a.date_limite || "9"))[0];
w = await page("index.html", `lang=fr&jour=${JOUR}`);
w.location.hash = "#" + loin.numero;
w.dispatchEvent(new w.HashChangeEvent("hashchange"));
check("lien direct #Tender-… (Telegram) : la carte est montrée et mise en avant",
  !w.document.getElementById(loin.numero).hidden && w.document.getElementById(loin.numero).classList.contains("visee"));

// ---- 9. Telegram, entreprises privées, ventes aux enchères --------------------------
const reglagesPy = lire("robot/reglages.py");
const canalVide = /^TELEGRAM_CANAL_URL = ""/m.test(reglagesPy);
check("bouton Telegram : caché tant que l'adresse du canal est vide (réglage unique robot/reglages.py)",
  canalVide ? urls.every(u => !/btn-telegram/.test(lire(u.replace(URL_SITE, "") + "index.html"))) : /btn-telegram/.test(lire("index.html")));
w = await page("publier/index.html", "lang=fr");
d = w.document;
const formVide = /^FORMULAIRE_PRIVES_URL = ""/m.test(reglagesPy);
check("page « Publier » : « Bientôt » tant que le formulaire n'est pas réglé, sinon bouton vers Google Forms",
  formVide ? /Bientôt/.test(texte(d.getElementById("btn-publier"))) : /^https:\/\/(forms\.gle|docs\.google\.com\/forms)\//.test(d.getElementById("btn-publier").href));
check("page « Publier » : mention « non vérifié par HAICOP » + liens refusés expliqués",
  /non vérifié par HAICOP/.test(texte(d.querySelector("main"))) && /liens Internet ne sont pas acceptés/.test(texte(d.querySelector("main"))));
const prives = (existsSync(join(root, "donnees/prives.json")) ? JSON.parse(lire("donnees/prives.json")).publies : []).filter(p => p.date_limite >= JOUR);
w = await page("index.html", `lang=fr&jour=${JOUR}`);
d = w.document;
check(`entreprises privées : ${prives.length} carte(s) sur l'accueil, chacune « non vérifié par HAICOP », section cachée si aucune`,
  d.querySelectorAll("#liste-prives .ao.prive").length === prives.length && [...d.querySelectorAll("#liste-prives .ao")].every(c => /non vérifié par HAICOP/.test(texte(c))) &&
  d.getElementById("prives").hidden === (prives.length === 0));
const ench = Object.values(JSON.parse(lire("donnees/encheres.json")).ventes).filter(x => x.date_limite >= JOUR);
w = await page("encheres/index.html", `lang=fr&jour=${JOUR}`);
d = w.document;
check(`ventes aux enchères : ${ench.length} cartes ouvertes, chacune avec l'avis officiel de la Douane`,
  // aucune vente ouverte (ex. source de la Douane injoignable, anciennes ventes toutes expirées) : la page doit le dire
  (ench.length > 0 || !d.getElementById("vide").hidden) && visibles(d).length === ench.length &&
  visibles(d).every(c => /^https:\/\/www\.douane\.gov\.tn\//.test(c.querySelector("a.officiel").href) && c.querySelector("a.officiel").rel.includes("noopener")));
check("ventes aux enchères : source « Douane tunisienne » + « pas officiel »", /Douane tunisienne/.test(texte(d.querySelector("main"))) && /n'est pas officiel/.test(texte(d.querySelector("main"))));
check("ventes aux enchères : compteur « ventes aux enchères ouvertes »", /ventes? aux enchères ouvertes?/.test(texte(d.getElementById("compte"))));
const premiereE = ench.slice().sort((a, b) => a.date_limite.localeCompare(b.date_limite))[0];
if (premiereE) {
  w = await page("encheres/index.html", `lang=fr&jour=${plus(premiereE.date_limite, 1)}`);
  check("ventes aux enchères : une vente expirée (date du visiteur) est masquée", parId(w.document, premiereE.id).hidden);
} else {
  w = await page("encheres/index.html", `lang=fr&jour=${JOUR}`);
  check("ventes aux enchères : aucune vente ouverte, aucune carte visible", visibles(w.document).length === 0);
}
check("pied de page : liens « Ventes aux enchères » et « Publier un appel d'offres »",
  !!w.document.querySelector('#pied a[href="../encheres/"]') && !!w.document.querySelector('#pied a[href="../publier/"]'));
w = await page("a-propos/index.html", "lang=fr");
const lisCredits = [...w.document.querySelectorAll("#credits-photos li")];
check("à propos : crédit de chaque photo de la mosaïque (4 photos : auteur, licence, source)", lisCredits.length === 4 &&
  creditAuteurs.every(a => lisCredits.some(li => texte(li).includes(a))) &&
  lisCredits.every(li => /CC BY/.test(texte(li)) && li.querySelector('a[href*="commons.wikimedia.org/wiki/File:"]')) &&
  photos.every(f => lisCredits.every(li => (li.dataset.photo || "").split(" ").includes("assets/photos/" + f))));

// ---- 10. Sécurité, anti-robots d'IA, anti-copie --------------------------------
const robots = lire("robots.txt");
const blocs = robots.split(/\n\s*\n/).map(b => b.trim());
const interdit = ua => blocs.some(b => b.split("\n").some(l => l.trim().toLowerCase() === "user-agent: " + ua.toLowerCase()) && /^Disallow: \/\s*$/m.test(b));
const IA = ["GPTBot", "ClaudeBot", "Claude-Web", "anthropic-ai", "CCBot", "Google-Extended", "Applebot-Extended",
  "Bytespider", "Amazonbot", "Meta-ExternalAgent", "FacebookBot", "Diffbot", "Omgilibot", "cohere-ai", "ImagesiftBot",
  "HTTrack", "WebCopier", "WebZIP", "Offline Explorer", "wget", "SiteSnagger"];
check(`robots.txt : les ${IA.length} robots d'IA et aspirateurs sont interdits`, IA.every(interdit));
check("robots.txt : Googlebot, Bingbot et les autres robots restent autorisés", ["Googlebot", "Bingbot", "*"].every(u => !interdit(u)));
let okMeta = true, okGc = true;
for (const u of urls) {
  const h = lire(u.replace(URL_SITE, "") + "index.html");
  if (!/<meta name="robots" content="noai, noimageai">/.test(h) || !/<meta name="referrer" content="strict-origin-when-cross-origin">/.test(h)) okMeta = false;
  const csp = (h.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || "";
  if (!/script-src 'self' https:\/\/gc\.zgo\.at;/.test(csp) || !/object-src 'none'/.test(csp) || !/form-action 'self' https:\/\/docs\.google\.com/.test(csp) ||
      /unsafe-eval/.test(csp) || /script-src[^;]*unsafe-inline/.test(csp)) { okMeta = false; console.log("   CSP : " + u); }
  if (!h.includes('<script data-goatcounter="https://prix-eaux-tunisie.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>') ||
      !/connect-src[^;]*https:\/\/prix-eaux-tunisie\.goatcounter\.com/.test(csp) || !/img-src[^;]*https:\/\/prix-eaux-tunisie\.goatcounter\.com/.test(csp)) {
    okGc = false; console.log("   GoatCounter : " + u); }
  if ([...h.matchAll(/<a [^>]*href="https?:\/\/[^"]+"[^>]*>/g)].some(m => !/rel="[^"]*noopener/.test(m[0]))) { okMeta = false; console.log("   lien externe sans noopener : " + u); }
}
check("toutes les pages : meta noai, referrer, CSP stricte (scripts du site seulement, formulaires Google permis), liens externes noopener", okMeta);
check("toutes les pages : statistiques GoatCounter (sans cookies) chargées, CSP compatible (script gc.zgo.at, envoi vers le compteur)", okGc);
const pj = (lire("assets/page.js") + lire("assets/moteur-commun.js")), css = lire("assets/style.css").replace(/\s+/g, "");
check("anti-copie : script commun chargé (clic droit/glisser sur images, source ajoutée au texte copié, anti-iframe)",
  /contextmenu/.test(pj) && /dragstart/.test(pj) && /clipboardData\.setData/.test(pj) && /Source : /.test(pj) && /window\.top !== window\.self/.test(pj));
check("anti-copie : cartes non sélectionnables, mais numéros, liens, contacts et champs le restent",
  /\.ao,[^{]*\{-webkit-user-select:none;user-select:none/.test(css) && /\.aoa,\.ao\.ao-type,\.ao\.contact,input,textarea,select\{-webkit-user-select:text;user-select:text/.test(css));
w = await page("index.html", `lang=fr&jour=${JOUR}`);
let copie = "";
const h3 = w.document.querySelector("#liste .ao h3");
const sel = w.getSelection(); const rg = w.document.createRange(); rg.selectNodeContents(h3); sel.removeAllRanges(); sel.addRange(rg);
const ev = new w.Event("copy", { bubbles: true, cancelable: true }); ev.clipboardData = { setData: (t, v) => { copie = v; } };
h3.dispatchEvent(ev);
check("anti-copie : le texte copié d'une carte reçoit « Source : … — © … tous droits réservés »",
  /Source : https:\/\/appels-offres\.clicvia\.com\//.test(copie) && /tous droits réservés/.test(copie));
check("formulaires toujours utilisables : recherche et filtres actifs", !w.document.getElementById("f-q").disabled && !w.document.getElementById("f-metier").disabled);
// Aucun secret dans le dépôt (jetons Telegram, clés Google, clés privées, jetons GitHub, e-mails privés)
const fichiers = [];
const parcourir = dossier => { for (const f of readdirSync(join(root, dossier))) {
  if (["node_modules", ".git", "captures", "__pycache__"].includes(f)) continue;
  const c = join(dossier, f);
  if (statSync(join(root, c)).isDirectory()) parcourir(c); else if (/\.(py|js|mjs|json|md|yml|yaml|txt|html|css|xml|csv)$/.test(f)) fichiers.push(c); } };
parcourir(".");
const secrets = fichiers.filter(f => { const t = lire(f);
  return /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/.test(t) || /AIza[0-9A-Za-z_-]{35}/.test(t) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t) ||
    /gh[pousr]_[A-Za-z0-9]{30,}/.test(t) || /[A-Za-z0-9._%+-]+@(yahoo|gmail|hotmail|outlook)\.[a-z]{2,}/i.test(t); });
check(`aucun secret dans le dépôt (${fichiers.length} fichiers vérifiés : jetons, clés, e-mails privés)`, secrets.length === 0);
if (secrets.length) console.log("   à vérifier : " + secrets.join(", "));

// ---- 11. Alertes Pro (abonnement payant, 06/10/2026) -----------------------------
// Bouton doré « Alertes Pro » dans l'en-tête de chaque page (fait par page.js, lien selon la profondeur de la page)
for (const [chemin, lien] of [["index.html", "abonnement/"], ["metier/informatique/index.html", "../../abonnement/"],
  ["a-propos/index.html", "../abonnement/"], ["abonnement/index.html", "../abonnement/"], ["abonnement/conditions/index.html", "../../abonnement/"]]) {
  const fw = await page(chemin, `lang=fr&jour=${JOUR}`), aw = await page(chemin, `lang=ar&jour=${JOUR}`);
  const b = fw.document.querySelector("#entete .entete-pro"), ba = aw.document.querySelector("#entete .entete-pro");
  check(`en-tête de ${chemin} : bouton doré « Alertes Pro » vers abonnement/ (FR + AR)`, !!b && b.getAttribute("href") === lien &&
    texte(b) === "Alertes Pro" && !!ba && texte(ba) === "تنبيهات Pro" && b.href === URL_SITE + "abonnement/");
}
check("pied de page : lien « Alertes Pro (abonnement) »", /entete-pro/.test((lire("assets/page.js") + lire("assets/moteur-commun.js"))) && /\$\{site\}abonnement\/" data-clic="abonnement-pied">\$\{T\("Alertes Pro \(abonnement\)"/.test((lire("assets/page.js") + lire("assets/moteur-commun.js"))));
w = await page("index.html", `lang=fr&jour=${JOUR}`);
d = w.document;
const gros = d.querySelector(".hero #btn-pro-accueil");
check("accueil : gros bouton doré « Alertes Pro » en haut (dans le bandeau) vers abonnement/, avec le prix",
  !!gros && gros.getAttribute("href") === "abonnement/" && /Alertes Pro/.test(texte(gros)) && /25 DT \/ mois/.test(texte(gros)));
const hAcc = lire("index.html");
check("accueil : titre « consultation gratuite » et description « Gratuit, sans inscription » gardés",
  /<title>[^<]*consultation gratuite[^<]*<\/title>/.test(hAcc) && /<meta name="description" content="[^"]*Gratuit, sans inscription/.test(hAcc));
check("accueil : la FAQ dit vrai (consultation gratuite, Alertes Pro payantes, sans essai)", (() => {
  const q = JSON.parse(hAcc.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]).mainEntity.find(x => /gratuit/.test(x.name));
  return q && /consultation des appels d'offres est gratuite/.test(q.acceptedAnswer.text) && /25 DT/.test(q.acceptedAnswer.text) && !/essai/.test(q.acceptedAnswer.text); })());

w = await page("abonnement/index.html", "lang=fr");
d = w.document;
const mainA = texte(d.querySelector("main"));
check("abonnement : prix 25 DT / mois ou 199 DT / an affiché tout de suite", /25 DT \/ mois/.test(texte(d.getElementById("abo-prix"))) && /199 DT \/ an/.test(texte(d.getElementById("abo-prix"))));
// 20/12/2026 (Ahmed) : « Pas de renouvellement automatique » retiré de la page d'inscription (gardé dans les conditions et « À propos »)
check("abonnement : alertes dès réception du paiement, sans engagement au-delà d'un an, plus de « Pas de renouvellement automatique » ni de ruban sur la page d'inscription",
  /dès réception du paiement/.test(mainA) && /sans engagement au-delà d'un an/i.test(mainA) && !/Pas de renouvellement automatique/.test(mainA) && !d.querySelector(".ruban"));
check("abonnement : plus de bloc « la consultation du site reste gratuite » (Ahmed, 16/12/2026)", !/consultation du site reste gratuite/.test(mainA));
const det = d.getElementById("paiement");
const paie = texte(det);
check("abonnement : lien « Déjà inscrit ? Payer avec votre code » (fermé) qui déplie l'étape de paiement commune (30/11/2026, § 74 : D17, izi, Flouci, Wafacash, liens officiels Google Play / App Store) au 24 321 390, montant et motif",
  det && det.tagName === "DETAILS" && !det.open && texte(det.querySelector('summary [data-l="fr"]')) === "Déjà inscrit ? Payer avec votre code" &&
  ["Faites un transfert", "24 321 390", "25 DT / mois", "votre code personnel", "Wafacash"].every(x => paie.includes(x)) && ["tn.mobipost", "tn.izi.consumer", "com.kaoun.flouci", "com.b3g.wafacash.jibi"].every(u => det.querySelector(`a[href*="${u}"]`))
  && ["id1475640303", "id1603653941", "id1486786024", "id1200782472"].every(u => det.querySelector(`a[data-ios*="${u}"]`)));
{ // 30/11/2026 (Ahmed : « tous les sites ont la même chose ») : textes communs du parcours d'achat = ceux du module (bloc PARCOURS de
  // assets/pass-commun.js), écrits dans des éléments data-pc ; aucun message WhatsApp ni texte commun écrit à la main (pages et scripts)
  const { verifierSite } = await import((await import("node:url")).pathToFileURL(join(root, "tools/pass_commun_textes.mjs")).href);
  const pb = verifierSite(root);
  check("textes communs du parcours d'achat = module commun (data-pc), aucun écrit à la main" + (pb.length ? " : " + pb.slice(0, 3).join(" | ") : ""), !pb.length); }

// 06/12/2026 (Ahmed : « Comment ça marche ? » prend trop de place) : bloc COMPACT (§ 66) : replié au départ, titre + nombre d'étapes, détails dedans
for (const f of ["index.html", "ar/index.html", "publier/index.html", "ar/publier/index.html"])
  check(`${f} : « Comment ça marche ? » compact (§ 66) : replié au départ, titre + nombre d'étapes`, /<section class="carte comment-pass" id="comment-pass">\s*<details class="comment-pli"><summary><h2>[\s\S]{0,120}?(?:Comment ça marche|كيف يعمل)[\s\S]{0,80}?<\/h2><span class="comment-n">[\s\S]{0,80}?(?:étapes|خطوات)[\s\S]{0,40}?<\/summary>[\s\S]*?class="etapes"[\s\S]*?<\/details>\s*<\/section>/.test(lire(f)));
{ // 06/12/2026 (étude « Pass sans achat », « plus de confiance ») : formulaire d'achat JUSTE sous le prix (offre), avant « Comment ça marche ? »,
  // « J'ai un code » toujours avant l'offre ; vendeur nommé (Clicvia, clicvia.com) dans l'étape de paiement ; FR et AR
  for (const f of ["abonnement/index.html", "ar/abonnement/index.html"]) {
    const h = lire(f), iForm = h.indexOf('id="abo-form"'), iOffre = h.search(/<section class="offre-pro" id="offre"/);
    check(`${f} : formulaire d'achat juste sous l'offre (avant « Comment ça marche ? »), « J'ai un code » avant l'offre`,
      iOffre > 0 && iForm > iOffre && h.indexOf('id="code-acces"') < iOffre && h.indexOf('class="etapes"') > iForm
      && !/<section\b/.test(h.slice(h.indexOf("</section>", iOffre), h.lastIndexOf("<section", iForm))));
    check(`${f} : « Comment ça marche ? » compact (§ 66) : replié au départ, titre + nombre d'étapes, détails dedans`,
      /<section class="carte comment-pass" id="comment-pass">\s*<details class="comment-pli"><summary><h2>[\s\S]{0,120}?(?:Comment ça marche|كيف يعمل)[\s\S]{0,80}?<\/h2><span class="comment-n">[\s\S]{0,80}?(?:étapes|خطوات)[\s\S]{0,40}?<\/summary>[\s\S]*?class="etapes"[\s\S]*?<\/details>\s*<\/section>/.test(h));
    check(`${f} : vendeur nommé (Clicvia, clicvia.com) dans l'étape de paiement`, /<p class="paie-vendeur"><span[^>]*data-pc="paieVendeur">[^<]*Clicvia[^<]*clicvia\.com/.test(h));
  }
}

check("paiement : 4 logos dans des boutons « Ouvrir › », « ? » sur D17 et izi (écrans d'exemple du module), plus d'ancien modèle", ["d17.webp", "izi.webp", "flouci.webp", "wafacash.webp", "transfert2-d17.svg", "transfert2-izi.svg"].every(f => existsSync(join(root, "assets/paiement", f))) && /class="btn-appli"[^>]*><img src="\.\.\/assets\/paiement\/d17\.webp"/.test(lire("abonnement/index.html")) && /data-aide="izi"/.test(lire("abonnement/index.html")) && !/aide-transfert|Transfert d’argent|appli-btn/.test(lire("abonnement/index.html")));
{ // 18/10/2026 : le motif du paiement est le CODE PERSONNEL donné à l'inscription (#abo-code) — jamais « votre nom » / « nom de l'entreprise » ailleurs sur la page ou dans les conditions
  const sansBalises = f => lire(f).replace(/<[^>]*>/g, " ");
  const contradictions = [/pour motif (votre nom|le nom)/, /name as reference/, /motif du paiement et facture/];
  check("paiement : motif = code personnel partout (page d'abonnement + conditions), aucune phrase « motif = nom »",
    /id="abo-code"/.test(lire("abonnement/index.html")) && /motif[^.]{0,40}code personnel/.test(sansBalises("abonnement/index.html")) && /code personnel/.test(sansBalises("abonnement/conditions/index.html")) &&
    ["abonnement/index.html", "abonnement/conditions/index.html"].every(f => contradictions.every(r => !r.test(sansBalises(f)))));
}
check("paiement simple et rassurant (règle commune du 08/10/2026) : 3 étapes numérotées, phrase de confiance, description de l'offre cachée quand « Paiement » est ouvert", /<ol class="paie-etapes">/.test(lire("abonnement/index.html")) && /class="paie-confiance"/.test(lire("abonnement/index.html")) && /class="avantages[^"]*masque-si-paiement/.test(lire("abonnement/index.html")) && lire("assets/style.css").includes(":has(> details.paiement[open]) > .masque-si-paiement{display:none}"));
const wa = d.getElementById("abo-preuve");
check("abonnement : bouton vert « J'ai payé : envoyer la capture du reçu » (+ « Sans capture… ») vers wa.me/21624321390 avec texte prérempli",
  !!wa && texte(wa.querySelector('[data-l="fr"]')) === "J'ai payé : envoyer la capture du reçu" && texte(wa.nextElementSibling).includes("Sans capture et sans paiement reçu, les alertes ne sont pas activées.") && wa.href.startsWith("https://wa.me/21624321390?text=") &&
  /capture du paiement/.test(decodeURIComponent(wa.href.split("text=")[1])) && wa.rel.includes("noopener") && wa.classList.contains("btn-wa"));
check("abonnement : « une facture vous est adressée »", /facture vous est adressée/.test(paie));
const fa = d.getElementById("abo-form");
const nomsM = [...d.querySelectorAll('#abo-metiers input[name="metiers"]')].map(x => x.value);
const nomsG = [...d.querySelectorAll('#abo-gouv input[name="gouvernorats"]')].map(x => x.value);
const metiersSite = urls.filter(u => /\/metier\//.test(u)).map(u => u.match(/metier\/([^/]+)\//)[1]);
check("abonnement : formulaire Formspree (mwlpakqj) nom, entreprise, téléphone 8 chiffres, e-mail obligatoires",
  fa && fa.getAttribute("action") === "https://formspree.io/f/mwlpakqj" && fa.method.toLowerCase() === "post" &&
  ["nom", "entreprise", "telephone", "email"].every(n => fa.querySelector(`[name="${n}"]`)?.required) && fa.querySelector('[name="telephone"]').getAttribute("pattern") === "[0-9 ]{8,11}" &&
  fa.querySelector('[name="email"]').type === "email" && fa.querySelector('[name="site"]').value === "Alertes appels d'offres Tunisie" && !!fa.querySelector('[name="_gotcha"]'));
check(`abonnement : cases des ${NB_METIERS} métiers du site + 24 gouvernorats + « Toute la Tunisie »`,
  nomsM.length === NB_METIERS && METIERS_SITE.every(m => nomsM.includes(m)) && metiersSite.every(m => nomsM.includes(m)) && nomsG.length === 25 && nomsG[0] === "tous" && nomsG.includes("sfax") && !nomsG.includes("national"));
const radios = [...fa.querySelectorAll('[name="formule"]')];
check("abonnement : choix « 1 mois » (par défaut) ou « 1 an », plus de formule « essai »", radios.length === 2 && radios[0].checked && radios[0].value === "1 mois" && radios[1].value === "1 an");
const cond = fa.querySelector('[name="conditions"]');
check("abonnement : case obligatoire « J'accepte les conditions » avec lien vers abonnement/conditions/",
  cond?.type === "checkbox" && cond.required && cond.closest("label").querySelector("a")?.href === URL_SITE + "abonnement/conditions/" && existsSync(join(root, "abonnement/conditions/index.html")));
check("abonnement : confirmation cachée avant l'envoi + style : [hidden] reste caché, fieldset min-width:0 (pas de débordement en arabe)",
  d.getElementById("apres-abo").hidden && /\[hidden\]\{display:none!important\}/.test(css) && /\.abofieldset\{[^}]*min-width:0/.test(css));
// 25/11/2026 (PASS.1, module commun du parcours d'achat) : assets/pass-commun.js = COPIE EXACTE du module de projets-ahmed
// (« outils communs/pass-commun/pass-commun.js », recopié par synchroniser.py) ; assets/pass-reglages.js = ce qui est propre au site.
check("abonnement : module commun du Pass (pass-commun.js) puis réglage du site (pass-reglages.js), seulement sur cette page (FR + AR), ancien abonnement.js retiré, aucun script en ligne",
  ["abonnement/index.html", "ar/abonnement/index.html"].every(f => /<script src="\.\.\/(\.\.\/)?assets\/pass-commun\.js\?v=[^"]+"><\/script>\s*<script src="\.\.\/(\.\.\/)?assets\/pass-reglages\.js\?v=/.test(lire(f)))
  && !/pass-commun\.js|pass-reglages\.js|abonnement\.js/.test(lire("index.html")) && !existsSync(join(root, "assets/abonnement.js")) && !/abonnement\.js/.test(lire("abonnement/index.html")));
{ // la copie du module n'est jamais modifiée dans le site : empreinte écrite par synchroniser.py ; projets-ahmed à côté (PC, cloud) = copie identique au module ; absent (GitHub) = contrôle sauté
  const copie = readFileSync(join(root, "assets/pass-commun.js")), emp = createHash("sha256").update(copie).digest("hex");
  const attendue = existsSync(join(root, "assets/pass-commun.empreinte")) ? lire("assets/pass-commun.empreinte").trim() : "";
  check("module commun du Pass : assets/pass-commun.js NON modifié dans le site (empreinte écrite par synchroniser.py)", emp === attendue);
  const original = [process.env.PROJETS_AHMED, join(root, "..", "projets-ahmed"), join(root, "..", "..", "projets-ahmed"), join(root, "..", "..")]   // dépôts VOISINS seulement (un vieux clone ailleurs ne compte pas)
    .filter(Boolean).map(x => join(x, "outils communs", "pass-commun", "pass-commun.js")).find(x => existsSync(x));
  if (original) check("module commun du Pass : copie identique au module de projets-ahmed (sinon : python3 synchroniser.py)", readFileSync(original).equals(copie));
  else console.log("SAUTÉ copie du module commun : projets-ahmed absent (normal sur GitHub)"); }
// « Toute la Tunisie » et les gouvernorats s'excluent
const caseG = v => fa.querySelector(`[name="gouvernorats"][value="${v}"]`);
const cocher = (el, val = true) => { el.checked = val; el.dispatchEvent(new w.Event("change", { bubbles: true })); };
cocher(caseG("sfax")); cocher(caseG("tous"));
check("abonnement : cocher « Toute la Tunisie » décoche les gouvernorats", caseG("tous").checked && !caseG("sfax").checked);
cocher(caseG("sfax"));
check("abonnement : cocher un gouvernorat décoche « Toute la Tunisie »", caseG("sfax").checked && !caseG("tous").checked);
// envoi simulé (aucun vrai message)
let emailFR = null, emailAR = null;   // JSON envoyés au service d'e-mail (FR, AR), contrôlés plus bas par le vrai verifier() du Worker
const envois = [], emails = [];   // emails = demandes au service d'e-mail automatique (A.17), gardées à part des envois Formspree
w.fetch = (url, o) => { if (/api-email\.clicvia\.com/.test(url)) emails.push([url, o]); else envois.push([url, o]); return Promise.resolve({ ok: true, status: 200 }); };
fa.querySelector('[name="nom"]').value = "Test Essai";
fa.querySelector('[name="entreprise"]').value = "Société Essai SARL";
fa.querySelector('[name="telephone"]').value = "24 321 390";
fa.querySelector('[name="email"]').value = "essai@example.com";
const envoyerAbo = async () => { fa.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); await new Promise(ok => setTimeout(ok, 30)); };
{ // 25/11/2026 : e-mail automatique EN SERVICE -> l'étiquette et l'erreur annoncent « vous y recevez votre code et les étapes du paiement »
  const cache = d.querySelector('label[for="abo-email"] [data-email-auto]');
  check("formulaire (FR) : étiquette « E-mail » + promesse « vous y recevez votre code et les étapes du paiement » AFFICHÉE (EMAIL_AUTO = true)",
    cache && !cache.hidden && /vous y recevez votre code et les étapes du paiement/.test(cache.textContent) && EMAIL_AUTO_OK);
  fa.querySelector('[name="email"]').value = "";
  await envoyerAbo();
  check("abonnement : sans e-mail -> « Indiquez votre e-mail : vous y recevez votre code et les étapes du paiement. », rien n'est envoyé (ni Formspree, ni e-mail)",
    envois.length === 0 && emails.length === 0 && d.getElementById("abo-status").textContent === "Indiquez votre e-mail : vous y recevez votre code et les étapes du paiement.");
  fa.querySelector('[name="email"]').value = "essai@example.com"; }
await envoyerAbo();
// § 87 (14/12/2026) : choix PLIÉS, facultatifs (rien coché = tous) : plus d'erreur « métier », l'étape suivante (conditions) répond
check("§ 87 : sans métier coché -> pas d'erreur « métier » (= tous), rien n'est envoyé tant que les conditions manquent", envois.length === 0 && d.getElementById("abo-status").className === "err"
  && !/métier/.test(texte(d.getElementById("abo-status"))) && /conditions/.test(texte(d.getElementById("abo-status"))));
check("§ 87 : nom, téléphone, e-mail = 3 premières cases (entreprise ensuite) ; métiers et gouvernorats dans un <details> FERMÉ ; bouton « Je m'inscris, puis je paie »",
  [...fa.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea")].slice(0, 4).map(x => x.name).join() === "nom,telephone,email,entreprise"
  && fa.querySelector("details#abo-choix-pli #abo-metiers") && fa.querySelector("details#abo-choix-pli #abo-gouv") && !fa.querySelector("details#abo-choix-pli").open
  && texte(fa.querySelector("button[type=submit]")).trim() === "Je m'inscris, puis je paie");
cocher(fa.querySelector('[name="metiers"][value="informatique"]')); cocher(fa.querySelector('[name="metiers"][value="btp-genie-civil"]'));
await envoyerAbo();
check("abonnement : conditions non acceptées -> rien n'est envoyé", envois.length === 0 && /conditions/.test(texte(d.getElementById("abo-status"))));
cond.checked = true;
await envoyerAbo();
const corps = envois[0] && envois[0][1].body;
check("abonnement : envoi à Formspree avec métiers et gouvernorats sur une ligne, téléphone 8 chiffres, ligne « pour_activer »",
  envois.length === 1 && envois[0][0] === "https://formspree.io/f/mwlpakqj" && envois[0][1].headers.Accept === "application/json" &&
  corps.get("metiers") === "btp-genie-civil, informatique" && corps.get("gouvernorats") === "sfax" && corps.get("telephone") === "24321390" &&
  corps.getAll("metiers").length === 1 && /telephone: 24321390 ; metiers: btp-genie-civil,informatique ; gouvernorats: sfax/.test(corps.get("pour_activer")) &&
  corps.get("conditions") === "oui" && corps.get("formule") === "1 mois");
const apresA = d.getElementById("apres-abo");
const robotVide = /^TELEGRAM_ROBOT_ALERTES = ""/m.test(reglagesPy);
// 14/10/2026 (règle commune § 15 : inscription immédiate ; plus d'essai depuis le 20/10/2026) : code créé sur place, lien Telegram avec les choix, gestes expliqués avant
const codeA = d.getElementById("abo-code").textContent, lienA = d.getElementById("abo-ouvrir-tg").getAttribute("href");
check("abonnement : après l'envoi -> inscription IMMÉDIATE : code de 6 caractères, « Ouvrir Telegram » avec les choix, 3 gestes (DÉMARRER, réponse le matin suivant), paiement, WhatsApp avec le code",
  fa.hidden && !apresA.hidden && /^[A-HJ-NP-Z2-9]{6}$/.test(codeA) && !robotVide
  && lienA === `https://t.me/${fa.getAttribute("data-robot")}?start=e${codeA}_${w.ESSAI_ALERTES.encoder(["btp-genie-civil", "informatique"], fa.getAttribute("data-metiers").split(","))}_${w.ESSAI_ALERTES.encoder(["sfax"], fa.getAttribute("data-gouv").split(","))}`
  && lienA.split("start=")[1].length <= 64 && corps.get("code") === codeA
  && apresA.querySelectorAll(".etapes-tg li").length === 3 && /DÉMARRER/.test(texte(apresA)) && /le matin suivant, vers 8 h/.test(texte(apresA))
  && ["D17", "izi", "Flouci", "Wafacash", "24 321 390"].every(x => texte(apresA).includes(x))
  && decodeURIComponent(d.getElementById("abo-preuve-apres").href).includes("— code " + codeA + " —"));
// 25/11/2026 (parcours commun des Pass, règle commune § 70) : page « Dernière étape » + mémoire « pass-commande » (FR puis AR)
{ const txt = texte(apresA);
  check("dernière étape (FR) : code en gros + « numéro de commande … motif du paiement » + « Vous le recevez aussi par e-mail » AFFICHÉ (e-mail automatique en service, EMAIL_AUTO = true) + motif = le code + filet « oublié le code ? » + code dans « pour_activer »",
    apresA.querySelector(".code-commande #abo-code").textContent === codeA && txt.includes("C'est votre numéro de commande : écrivez-le dans le motif du paiement, il nous sert à reconnaître votre paiement.")
    && apresA.querySelectorAll("[data-email-auto]").length === 1 && !apresA.querySelector("[data-email-auto]").hidden && /Vous le recevez aussi par e-mail/.test(apresA.querySelector("[data-email-auto]").textContent) && apresA.querySelectorAll(".paie-etapes .paie-code").length === 1 && apresA.querySelector(".paie-etapes .paie-code").textContent === codeA
    && /Vous avez oublié le code dans le motif \? Ce n'est pas grave/.test(txt) && corps.get("pour_activer").endsWith("code: " + codeA));
  { const e = emails[0], j = e ? JSON.parse(e[1].body) : {};
    emailFR = j;
    check("e-mail automatique (FR) : UNE demande à https://api-email.clicvia.com/inscription (JSON) avec site appels-offres, langue fr, nom, entreprise, e-mail, CE code, métiers, gouvernorats, formule et lien Telegram",
      emails.length === 1 && e[0] === "https://api-email.clicvia.com/inscription" && e[1].method === "POST" && /application\/json/.test(e[1].headers["Content-Type"])
      && j.site === "appels-offres" && j.langue === "fr" && j.nom === "Test Essai" && j.entreprise === "Société Essai SARL" && j.email === "essai@example.com" && j.code === codeA
      && JSON.stringify(j.metiers) === JSON.stringify(["btp-genie-civil", "informatique"]) && j.gouvernorats.join() === "sfax" && j.formule === "1 mois" && j.lien_telegram === lienA); }
  check("CSP des pages abonnement/ (FR + AR) : connect-src autorise https://api-email.clicvia.com (sinon le navigateur bloque l'e-mail automatique)",
    /connect-src[^;"]*https:\/\/api-email\.clicvia\.com/.test(lire("abonnement/index.html")) && /connect-src[^;"]*https:\/\/api-email\.clicvia\.com/.test(lire("ar/abonnement/index.html")));
  check("dernière étape (FR) : WhatsApp pré-rempli « J'ai payé 25 DT, je joins la capture du paiement pour Alertes appels d'offres Tunisie — code <CODE> — 1 mois — <entreprise>. » (29/11/2026)",
    [...d.querySelectorAll("a.btn-wa")].every(a => decodeURIComponent(a.getAttribute("href")) === `https://wa.me/21624321390?text=J'ai payé 25 DT, je joins la capture du paiement pour Alertes appels d'offres Tunisie — code ${codeA} — 1 mois — Société Essai SARL.`));
  const memo = w.localStorage.getItem("pass-commande"), m = JSON.parse(memo || "{}");
  check("mémoire pass-commande : code, formule, date, lien Telegram — rien de personnel (ni nom, ni entreprise, ni téléphone, ni e-mail)",
    m.code === codeA && m.formule === "1 mois" && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && m.tg === lienA && Object.keys(m).sort().join() === "code,date,formule,tg"
    && !/Test Essai|Société Essai|24321390|24 321 390|essai@example/.test(JSON.stringify(Object.assign({}, w.localStorage))));
  const abo = lire("abonnement/index.html"), aboAr = lire("ar/abonnement/index.html");
  const revenir = (html, url, valeur) => { const dd = new JSDOM(html, { runScripts: "outside-only", url, pretendToBeVisual: true });
    if (valeur) dd.window.localStorage.setItem("pass-commande", valeur); dd.window.fetch = () => Promise.resolve({ ok: true });
    dd.window.eval((lire("assets/page.js") + lire("assets/moteur-commun.js"))); dd.window.eval(PASS_JS); dd.window.document.dispatchEvent(new dd.window.Event("DOMContentLoaded")); return dd.window; };
  { const w2 = revenir(abo, URL_SITE + "abonnement/", memo), d2 = w2.document, at = d2.getElementById("abo-attente");
    check("retour sur la page (FR) : bandeau « Votre commande en attente : code … — 1 mois » + 3 étapes du paiement (motif = code) + WhatsApp avec le code + « Ouvrir Telegram » (même lien), formulaire caché",
      !at.hidden && d2.getElementById("abo-form").hidden && /Votre commande en attente :/.test(texte(at)) && at.querySelector("[data-code]").textContent === codeA
      && at.querySelector("[data-formule]").textContent === "1 mois" && at.querySelectorAll(".paie-etapes li").length === 3 && at.querySelector(".paie-code").textContent === codeA
      && decodeURIComponent(at.querySelector("a.btn-wa").getAttribute("href")) === `https://wa.me/21624321390?text=J'ai payé 25 DT, je joins la capture du paiement pour Alertes appels d'offres Tunisie — code ${codeA} — 1 mois.` && d2.getElementById("abo-attente-tg").getAttribute("href") === lienA
      && /oublié le code/.test(texte(at)));
    d2.getElementById("abo-nouvelle").dispatchEvent(new w2.Event("click"));
    check("« Nouvelle commande » : mémoire effacée, bandeau caché, formulaire de nouveau visible", w2.localStorage.getItem("pass-commande") === null && at.hidden && !d2.getElementById("abo-form").hidden); }
  { const vieux = JSON.stringify(Object.assign({}, m, { date: new Date(Date.now() - 61 * 864e5).toISOString().slice(0, 10) }));
    const w3 = revenir(abo, URL_SITE + "abonnement/", vieux), w4 = revenir(abo, URL_SITE + "abonnement/", JSON.stringify(Object.assign({}, m, { code: "abc" })));
    check("mémoire pass-commande : gardée 60 jours (au-delà : effacée, pas de bandeau) ; code au mauvais format ignoré",
      w3.document.getElementById("abo-attente").hidden && w3.localStorage.getItem("pass-commande") === null && !w3.document.getElementById("abo-form").hidden
      && w4.document.getElementById("abo-attente").hidden && w4.localStorage.getItem("pass-commande") === null); }
  { // page arabe : mêmes protections, textes en arabe
    const envAr = [], wA = revenir(aboAr, URL_SITE + "ar/abonnement/", null), D2 = wA.document;
    const emAr = [];
    wA.fetch = (url, o) => { if (/api-email\.clicvia\.com/.test(url)) emAr.push(JSON.parse(o.body)); else envAr.push(o.body); return Promise.resolve({ ok: true }); };
    const fA = D2.getElementById("abo-form");
    { const cacheA = D2.querySelector('label[for="abo-email"] [data-email-auto]');
      fA.querySelector('[name="nom"]').value = "اختبار"; fA.querySelector('[name="entreprise"]').value = "شركة"; fA.querySelector('[name="telephone"]').value = "24321390";
      fA.dispatchEvent(new wA.Event("submit", { cancelable: true })); await new Promise(r => setTimeout(r, 30));
      check("formulaire (AR) : promesse « يصلك عليه رمزك وخطوات الدفع » AFFICHÉE ; sans e-mail : « اكتب بريدك الإلكتروني: يصلك عليه رمزك وخطوات الدفع. », rien n'est envoyé",
        cacheA && !cacheA.hidden && /يصلك عليه رمزك وخطوات الدفع/.test(cacheA.textContent)
        && D2.getElementById("abo-status").textContent === "اكتب بريدك الإلكتروني: يصلك عليه رمزك وخطوات الدفع." && envAr.length === 0 && emAr.length === 0); }
    fA.querySelector('[name="nom"]').value = "اختبار"; fA.querySelector('[name="entreprise"]').value = "شركة"; fA.querySelector('[name="telephone"]').value = "24321390";
    fA.querySelector('[name="email"]').value = "a@example.com"; fA.querySelector('[name="metiers"][value="informatique"]').checked = true;
    fA.querySelector('[name="gouvernorats"][value="sfax"]').checked = true; fA.querySelector('input[name="formule"][value="1 an"]').checked = true; fA.querySelector('[name="conditions"]').checked = true;
    fA.dispatchEvent(new wA.Event("submit", { cancelable: true })); await new Promise(r => setTimeout(r, 30));
    const cA = D2.getElementById("abo-code").textContent, tA = D2.getElementById("apres-abo").textContent;
    check("dernière étape (AR) : code en gros, « هذا رقم طلبك… » + « يصلك أيضًا… » affiché + filet, WhatsApp « دفعت 199 دينارًا، وأرفق صورة الوصل لـ… — الرمز <CODE> — سنة — <المؤسسة>. » + «بدون صورة الوصل…», code envoyé à Formspree",
      /^[A-HJ-NP-Z2-9]{6}$/.test(cA) && tA.includes("هذا رقم طلبك: اكتبه في خانة سبب الدفع، يساعدنا على التعرّف على دفعتك.") && !D2.querySelector("#apres-abo [data-email-auto]").hidden
      && tA.includes("نسيت الرمز في سبب الدفع؟") && decodeURIComponent(D2.getElementById("abo-preuve-apres").getAttribute("href")) === `https://wa.me/21624321390?text=دفعت 199 دينارًا، وأرفق صورة الوصل لـطلبات العروض تونس — الرمز ${cA} — سنة — شركة.` && tA.includes("بدون صورة الوصل وبدون وصول الدفع، لا تُفعَّل التنبيهات.")
      && envAr.length === 1 && envAr[0].get("code") === cA && envAr[0].get("pour_activer").endsWith("code: " + cA));
    emailAR = emAr[0];
    check("e-mail automatique (AR) : demande au service en langue ar, avec CE code, le nom et l'entreprise en arabe, la formule « 1 an », métier et gouvernorat",
      emAr.length === 1 && emAr[0].site === "appels-offres" && emAr[0].langue === "ar" && emAr[0].code === cA && emAr[0].nom === "اختبار" && emAr[0].entreprise === "شركة"
      && emAr[0].formule === "1 an" && emAr[0].metiers.join() === "informatique" && emAr[0].gouvernorats.join() === "sfax" && emAr[0].email === "a@example.com");
    const mA = wA.localStorage.getItem("pass-commande"), wB = revenir(aboAr, URL_SITE + "ar/abonnement/", mA), atB = wB.document.getElementById("abo-attente");
    check("retour sur la page (AR) : bandeau « طلبك في الانتظار » avec le code et « سنة », formulaire caché, rien de personnel dans la mémoire",
      !atB.hidden && /طلبك في الانتظار/.test(atB.textContent) && atB.querySelector("[data-code]").textContent === cA && atB.querySelector("[data-formule]").textContent === "سنة"
      && wB.document.getElementById("abo-form").hidden && !/اختبار|شركة|24321390|example/.test(mA)); } }
check("inscription immédiate : plus d'« activation sous 24 heures » ; listes triées du formulaire = cases",
  !/24 heures/.test(lire("abonnement/index.html")) && JSON.stringify([...fa.querySelectorAll('[name="metiers"]')].map(x => x.value).sort()) === JSON.stringify(fa.getAttribute("data-metiers").split(",")));
w = await page("abonnement/index.html", "lang=ar");
check("abonnement en arabe : titre, prix en دينار, lien « مسجّل من قبل؟ ادفع برمزك » (frein 6, 10/12/2026)", /تنبيه طلبات العروض/.test(texte(w.document.querySelector("h1"))) &&
  /دينار/.test(texte(w.document.getElementById("abo-prix"))) && texte(w.document.querySelector('#paiement summary [data-l="ar"]')) === "مسجّل من قبل؟ ادفع برمزك");
w = await page("abonnement/conditions/index.html", "lang=fr");
// 25/11/2026 (A.17) : le JSON envoyé par la page est ACCEPTÉ par le vrai verifier() du Worker « email-clients » (worker.js + sites.json
// du dépôt privé projets-ahmed, assemblés comme deployer.py). Dépôt absent (GitHub) : contrôle sauté, jamais en échec.
{ const { mkdtempSync, writeFileSync } = await import("fs"), { tmpdir } = await import("os"), { pathToFileURL } = await import("url");
  const candidats = [process.env.PROJETS_AHMED, join(root, "..", "projets-ahmed"), join(root, "..", "..", "projets-ahmed"), join(root, "..", ".."), "/home/user/projets-ahmed"]
    .filter(Boolean).map(x => join(x, "outils communs", "email-clients"));
  const dos = candidats.find(x => existsSync(join(x, "worker.js")) && existsSync(join(x, "sites.json")));
  if (!dos) console.log("SAUTÉ e-mail automatique : worker.js de projets-ahmed absent (normal sur GitHub)");
  else {
    const wk = readFileSync(join(dos, "worker.js"), "utf8"), st = readFileSync(join(dos, "sites.json"), "utf8").trim();
    const f = join(mkdtempSync(join(tmpdir(), "email-")), "worker.mjs");
    writeFileSync(f, wk.replace("/*SITES_ICI*/ {}", st));
    const W = await import(pathToFileURL(f).href), ORI = "https://appels-offres.clicvia.com";
    for (const [nom, j, langue, formule] of [["FR", emailFR, "fr", "1 mois"], ["AR", emailAR, "ar", "1 an"]]) {
      const v = j ? W.verifier(j, ORI) : { erreur: "rien envoyé" }, dd = v.d || {};
      check(`e-mail automatique (${nom}) : le JSON envoyé est ACCEPTÉ par le vrai verifier() du Worker (site appels-offres, origine du site)${v.erreur ? " — refus : " + v.erreur : ""}`,
        !!v.d && dd.cle === "appels-offres" && dd.langue === langue && dd.code === j.code && dd.formule === formule && dd.valeurs.entreprise === j.entreprise
        && dd.valeurs.metiers.join() === j.metiers.join() && dd.valeurs.gouvernorats.join() === j.gouvernorats.join() && dd.lienTg === j.lien_telegram);
    }
  }
}
const tc = texte(w.document.querySelector("main"));
check("conditions : prix, paiement D17/IZI (période payée dès l'activation), pas de renouvellement automatique, données personnelles, résiliation",
  /25 DT par mois ou 199 DT par an/.test(tc) && /commence le jour de l'activation/.test(tc) && !/gratuits/.test(tc) && /D17, izi, Flouci ou Wafacash/.test(tc) &&
  /aucun renouvellement automatique/.test(tc) && /Sans engagement au-delà d'un an/.test(tc) && /Données personnelles/.test(tc) && /résiliation/.test(tc) && /facture/.test(tc));
// Aucune donnée d'abonné dans le dépôt PUBLIC (elles vivent dans le dépôt privé Ah6259/appels-offres-abonnes)
const fichiersAbo = fichiers.filter(f => /abonn[ée]s?[^/\\]*\.json$/i.test(f) || /memoire[^/\\]*\.json$/i.test(f));
const avecChat = fichiers.filter(f => /"chat_?id"\s*:\s*-?\d/.test(lire(f)) || /"fin_essai"\s*:\s*"\d{4}/.test(lire(f)));
check("aucune donnée d'abonné dans le dépôt public (pas de abonnes.json, aucun chat_id ni fin d'essai)", !fichiersAbo.length && !avecChat.length);
if (fichiersAbo.length || avecChat.length) console.log("   à retirer : " + [...fichiersAbo, ...avecChat].join(", "));
{ // 20/10/2026 (décision d'Ahmed : « Enlève tous les essais gratuits ») : aucune page, aucun script, ni le manifeste ne parle d'essai gratuit
  const ESSAI = /essais? gratuits?|jours? d(?:'|&#x27;|&#39;|’)essai|(?:votre|pendant l(?:'|&#x27;|&#39;|’)|après l(?:'|&#x27;|&#39;|’)|fin de l(?:'|&#x27;|&#39;|’))essai\b|free[ -]trial|trial (?:until|period)|تجربة مجانية|التجربة المجانية|تجربتك|بعد التجربة|نهاية التجربة/i;
  const publics = [...fichiers.filter(f => /\.(html|js|json|txt|xml)$/.test(f) && !/^(\.\/)?(tools|robot)[\/\\]/.test(f)), "manifest.webmanifest"].filter(f => existsSync(join(root, f)));
  const fautifs = publics.filter(f => ESSAI.test(lire(f)));
  check(`aucune page ne parle d'essai gratuit / free trial / تجربة مجانية (${publics.length} fichiers lus)` + (fautifs.length ? " : " + fautifs.slice(0, 5).join(", ") : ""),
    publics.length > 50 && !fautifs.length);
}

// ---- 12. Bouton « Partager » (demande d'Ahmed, 06/10/2026 : plus de partages entre visiteurs) ----
{
  const pagesHtml = fichiers.map(f => f.replace(/\\/g, "/").replace(/^\.\//, "")).filter(f => /(^|\/)index\.html$/.test(f));
  const ko = [];
  for (const p of pagesHtml) for (const lang of ["fr", "ar"]) {
    if (p.startsWith("ar/") && lang === "fr") continue;        // une page arabe est arabe (une adresse par langue, 08/11/2026)
    const wx = await page(p, "lang=" + lang), b = wx.document.querySelector("#entete button.partager");
    if (!b || b.getAttribute("aria-label") !== (lang === "fr" ? "Partager cette page" : "شارك هذه الصفحة") || !b.querySelector("svg")) ko.push(p + " " + lang);
  }
  check(`en-tête : bouton « Partager » (« Partager cette page » / « شارك هذه الصفحة ») sur les ${pagesHtml.length} pages ${ko.join(", ")}`, pagesHtml.length >= 40 && ko.length === 0);
  for (const p of ["index.html", "abonnement/index.html"]) {
    const wx = await page(p, "lang=ar"), ouverts = [], comptes = [];
    wx.open = (...a) => { ouverts.push(a); return null; };
    wx.goatcounter = { count: o => comptes.push(o) };
    wx.document.querySelector("#entete button.partager").click();
    await new Promise(ok => setTimeout(ok, 0));
    // partage par lien (demande d'Ahmed) : la page vidéo du site + l'adresse du site, dans la langue de la page
    const adresse = URL_SITE + "video/?lang=ar";
    check(`${p} : sans navigator.share, « Partager » ouvre wa.me avec la page vidéo + l'adresse du site et compte le clic`, !wx.navigator.share && ouverts.length === 1
      && ouverts[0][0].startsWith("https://wa.me/?text=") && decodeURIComponent(ouverts[0][0].slice(20)).endsWith(" " + adresse)
      && decodeURIComponent(ouverts[0][0]).includes(URL_SITE + "?lang=ar") && ouverts[0][1] === "_blank"
      && comptes.length === 1 && comptes[0].path.startsWith("partage/") && comptes[0].event === true);
  }
}

// ---- 13. Rapports du mois : UN bouton « Partager ce rapport » (demande d'Ahmed, 18/10/2026) ----
{
  const pr = "rapports/" + readdirSync(join(root, "rapports")).filter(x => /^\d{4}-\d{2}$/.test(x)).sort().pop() + "/index.html";
  const adresse = URL_SITE + pr.replace("index.html", "");
  // 1) téléphone : navigator.share avec le titre, un texte qui nomme le site et le lien
  let wr = await page(pr, "lang=fr"), partages = [], comptes = [];
  const btns = [...wr.document.querySelectorAll("button[data-partage-rapport]")];
  check(`${pr} : 2 boutons « Partager ce rapport » (haut et bas), adresse de la page`, btns.length === 2 && btns.every(b => b.dataset.url === adresse)
    && texte(btns[0]).includes("Partager ce rapport") && wr.document.querySelectorAll('a[href*="wa.me"], a[href*="sharer"]').length === 0);
  Object.defineProperty(wr.navigator, "share", { value: o => { partages.push(o); return Promise.resolve(); }, configurable: true });
  wr.goatcounter = { count: o => comptes.push(o) };
  btns[1].click();
  await new Promise(ok => setTimeout(ok, 0));
  check(`${pr} : clic → menu de partage du téléphone (titre, « Rapport du mois d’Alertes appels d’offres Tunisie : » SANS adresse dans le texte, lien à part) + clic compté`,
    partages.length === 1 && partages[0].url === adresse && partages[0].title === btns[0].dataset.titreFr
    && partages[0].text === btns[0].dataset.titreFr + " — Rapport du mois d’Alertes appels d'offres Tunisie :" && !/clicvia|https?:/.test(partages[0].text)
    && comptes.length === 1 && comptes[0].path === "partage/" + pr.replace("index.html", "") && comptes[0].event === true);
  // 2) ordinateur : pas de navigator.share → « texte + lien » copié, message « Lien copié ✓ »
  wr = await page(pr, "lang=fr");
  let copie = null;
  Object.defineProperty(wr.navigator, "clipboard", { value: { writeText: t => { copie = t; return Promise.resolve(); } }, configurable: true });
  wr.document.querySelector(".rp-partage-haut button[data-partage-rapport]").click();
  await new Promise(ok => setTimeout(ok, 10));
  const msg = wr.document.querySelector(".rp-partage-haut .rp-copie");
  check(`${pr} : sans navigator.share, texte + lien copiés et « Lien copié ✓ — collez-le où vous voulez » affiché`, !wr.navigator.share
    && copie && copie.endsWith(" " + adresse) && copie.includes("Rapport du mois d’Alertes appels d'offres Tunisie :") && msg && !msg.hidden && texte(msg).startsWith("Lien copié ✓"));
  // 3) arabe : titre arabe et lien ?lang=ar
  wr = await page(pr, "lang=ar"); partages = [];
  Object.defineProperty(wr.navigator, "share", { value: o => { partages.push(o); return Promise.resolve(); }, configurable: true });
  wr.document.querySelector("button[data-partage-rapport]").click();
  await new Promise(ok => setTimeout(ok, 0));
  check(`${pr} (arabe) : titre arabe, nom du site en arabe, lien ?lang=ar`, partages.length === 1 && partages[0].url === adresse + "?lang=ar"
    && partages[0].text.includes("تنبيهات طلبات العروض تونس") && partages[0].title === wr.document.querySelector("button[data-partage-rapport]").dataset.titreAr);
}

// ---- og:locale lisible par Facebook (18/10/2026) : « fr_TN » / « ar_TN » sont REJETÉS par Facebook (« n'a pas pu être analysée en tant
// que type enum ») et l'aperçu partagé était faux ; valeurs admises : fr_FR, ar_AR, en_US.
{ const pagesLoc = [...sitemap.matchAll(/<loc>https:\/\/[^/]+\/([^<]*)<\/loc>/g)].map(m => m[1] + "index.html").filter(f => existsSync(join(root, f)));
  const mauvaises = pagesLoc.filter(f => { const h = lire(f); return /_TN"/.test(h) || [...h.matchAll(/property="og:locale(?::alternate)?" content="([^"]+)"/g)].some(m => !["fr_FR", "ar_AR", "en_US"].includes(m[1])); });
  check(`og:locale admis par Facebook (fr_FR / ar_AR / en_US, jamais fr_TN ni ar_TN) sur les ${pagesLoc.length} pages du plan du site`, pagesLoc.length > 3 && mauvaises.length === 0);
  if (mauvaises.length) console.log("   og:locale refusé : " + mauvaises.slice(0, 5).join(", "));
}

// ---- 25/11/2026 (décision d'Ahmed : amener les visiteurs vers la page d'achat, PAS de gratuité) : encadré au-dessus de la liste des
//      pages métier et gouvernorat (FR + ar/), « N appels d'offres … ouverts. Recevez les prochains chaque matin sur Telegram »,
//      vrai bouton vers abonnement/?metier=…|?gouv=…#inscription ; cases cochées d'après l'adresse sur abonnement/ ;
//      clics vers la page d'achat comptés dans GoatCounter (événements /appels-offres-tunisie/clic/<nom>).
{ const enc = h => (h.match(/<!--encadre-abo-->([\s\S]*?)<!--\/encadre-abo-->/) || [])[1] || "";
  const lien = h => ((enc(h).match(/<a class="btn-pro" id="encadre-btn" href="([^"]*)" data-clic="([a-z-]+)">/) || []).slice(1));
  const SPECIAUX = ["plusieurs", "national"];
  const ko = [];
  let vus = 0;
  for (const [dos, cle, clic] of [["metier", "metier", "abonnement-metier"], ["gouvernorat", "gouv", "abonnement-gouvernorat"]])
    for (const s of readdirSync(join(root, dos)).filter(n => existsSync(join(root, dos, n, "index.html"))))
      for (const pref of ["", "ar/"]) {
        const f = `${pref}${dos}/${s}/index.html`;
        if (!existsSync(join(root, f))) { ko.push(f + " (absente)"); continue; }
        const h = lire(f), e = enc(h), [href, c] = lien(h); vus++;
        const compte = Number((h.match(/id="compte"[^>]*><span>(\d+) appel/) || [])[1]);
        const n = pref ? (e.match(/⁦(\d+)⁩ طلب عروض/) || [])[1] : (e.match(/🔔<\/span> <span data-l="fr">(\d+) appels? d'offres/) || [])[1];
        const nombreOk = compte > 0 ? Number(n) === compte : (pref ? /لا يوجد اليوم/.test(e) : /Aucun appel d'offres/.test(e));
        const attendu = "../../abonnement/" + (dos === "gouvernorat" && SPECIAUX.includes(s) ? "" : `?${cle}=${s}`) + "#inscription";
        const langueOk = pref ? /تلقَّ الطلبات القادمة كل صباح على تيليغرام/.test(e) && !/Recevez|Recevoir/.test(e) && /⁦25⁩.دينار.\/.شهر أو ⁦199⁩.دينار.\/.سنة/.test(e)
                              : /Recevez les prochains chaque matin sur Telegram/.test(e) && !/[؀-ۿ]/.test(e) && /25.DT.\/.mois ou 199.DT.\/.an/.test(e);
        // au-dessus de la liste, une seule fois
        const avant = h.indexOf("<!--encadre-abo-->") >= 0 && h.indexOf("<!--encadre-abo-->") < h.indexOf('id="liste"') && (h.match(/id="encadre-abo"/g) || []).length === 1;
        if (!nombreOk || href !== attendu || c !== clic || !langueOk || !avant) ko.push(`${f} (${n} / ${compte}, ${href}, ${c})`);
      }
  check(`encadré Alertes Pro au-dessus de la liste des ${vus} pages métier et gouvernorat (FR + ar/) : N = le nombre de la liste, texte de la langue, prix, vrai bouton vers abonnement/?metier= ou ?gouv= (rien pour « national » / « plusieurs »), clic compté` + (ko.length ? " — " + ko.slice(0, 4).join(" ; ") : ""), vus > 60 && !ko.length);
  // prix de l'encadré jamais coupé au téléphone (25/11/2026) : nombre, unité et « / mois », « / an » collés par des espaces insécables (FR et AR)
  { const prixKo = [];
    for (const f of ["metier/informatique/index.html", "ar/metier/informatique/index.html", "gouvernorat/sfax/index.html", "ar/gouvernorat/national/index.html"]) {
      const p = ((enc(lire(f)).match(/class="encadre-prix">([\s\S]*?)<\/p>/) || [])[1] || "").replace(/<[^>]+>/g, "");
      const morceaux = p.match(/⁦?\d+⁩?[\s\u00a0]*(DT|دينار)[\s\u00a0]*\/[\s\u00a0]*(mois|an|شهر|سنة)/g) || [];
      if (morceaux.length !== 2 || morceaux.some(m => / /.test(m))) prixKo.push(f + " : " + JSON.stringify(morceaux)); }
    check("encadré : « 25 DT / mois » et « 199 DT / an » jamais coupés (espaces insécables, FR + AR)" + (prixKo.length ? " — " + prixKo.join(" ; ") : ""), !prixKo.length); }
  // arrivée sur abonnement/#inscription : le titre « Inscription » sous l'en-tête collant, jamais caché (25/11/2026)
  { const css = lire("assets/style.css").replace(/\s+/g, "");
    const hEntete = Number((css.match(/\.entete\.wrap\{[^}]*height:(\d+)px/) || [])[1] || 0) + 1;     // + bordure du bas
    const marge = Number((css.match(/#inscription[^{]*\{scroll-margin-top:(\d+)px/) || [])[1] || 0);
    check(`abonnement/#inscription : scroll-margin-top (${marge} px) > hauteur de l'en-tête collant (${hEntete} px) et la page fait défiler vers la carte « Inscription » (titre visible)`,
      hEntete > 40 && marge >= hEntete + 8 && /getElementById\("inscription"\)[^;]*;\s*var voir = function \(\) \{ if \(typeof cible\.scrollIntoView/.test(lire("assets/pass-reglages.js"))); }
  // N = vrai nombre des données (indépendant de la page)
  const nM = ouverts.filter(a => a.metier === "Informatique").length;
  check(`metier/informatique : l'encadré annonce ${nM} appels d'offres, le nombre des données`, !nM || enc(lire("metier/informatique/index.html")).includes(`>${nM} appel`));
  // pas de gratuité (décision d'Ahmed du 25/11/2026) : aucun encadré ne promet un essai, un canal ou une formule gratuite
  const textes = ["metier/informatique/index.html", "ar/metier/informatique/index.html", "gouvernorat/sfax/index.html", "gouvernorat/national/index.html"].map(f => enc(lire(f))).join(" ");
  check("encadrés : aucune gratuité promise (ni essai, ni canal, ni formule gratuite)", textes.length > 500 && !/gratuit|offert|essai|مجان/i.test(textes));
  // bouton de l'accueil et lien de la page « Comment fonctionne le site ? » marqués pour le comptage
  check("bouton doré de l'accueil (FR + ar/) et « Voir les Alertes Pro » d'a-propos/ : clics marqués (abonnement-accueil, abonnement-a-propos)",
    ["index.html", "ar/index.html"].every(f => /id="btn-pro-accueil" href="(\.\.\/)?abonnement\/" data-clic="abonnement-accueil"/.test(lire(f)))
    && /href="\.\.\/abonnement\/" data-clic="abonnement-a-propos"/.test(lire("a-propos/index.html")));
  const PAGE_JS = (lire("assets/page.js") + lire("assets/moteur-commun.js"));
  check("page.js : bouton doré de l'en-tête et lien du pied vers abonnement/ marqués (abonnement-entete, abonnement-pied)",
    /class="entete-pro" href="\$\{site\}abonnement\/" data-clic="abonnement-entete"/.test(PAGE_JS) && /href="\$\{site\}abonnement\/" data-clic="abonnement-pied"/.test(PAGE_JS));
  // aucun script en ligne ni onclick= ajouté (CSP)
  check("encadrés : aucun script en ligne ni gestionnaire onclick= (CSP)", !/onclick=|<script>/.test(textes));

  // abonnement/ : cases cochées d'après l'adresse ; valeurs inconnues ignorées sans erreur ; « tous » exclusif
  const essaiAbo = (f, q) => {
    const erreurs = [];
    const dom = new JSDOM(lire(f).replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ""), { runScripts: "outside-only", url: URL_SITE + f.replace(/index\.html$/, "") + q, pretendToBeVisual: true });
    const w = dom.window; w.allerVers = () => {}; w.fetch = () => Promise.resolve({ ok: true, json: async () => ({}) });
    w.addEventListener("error", e => erreurs.push(e.message));
    try { w.eval(PAGE_JS); w.eval(PASS_JS); w.document.dispatchEvent(new w.Event("DOMContentLoaded")); } catch (e) { erreurs.push(String(e)); }
    const d = w.document, coches = n => [...d.querySelectorAll(`input[name="${n}"]:checked`)].map(x => x.value);
    return { m: coches("metiers"), g: coches("gouvernorats"), info: !d.getElementById("abo-repris").hidden, erreurs };
  };
  for (const f of ["abonnement/index.html", "ar/abonnement/index.html"]) {
    const a = essaiAbo(f, "?metier=informatique&gouv=sfax#inscription");
    check(`${f} : ?metier=informatique&gouv=sfax → « Informatique » et « Sfax » cochés, phrase « vos choix … déjà cochés » affichée`, a.m.join() === "informatique" && a.g.join() === "sfax" && a.info && !a.erreurs.length);
    const b = essaiAbo(f, "?metier=zzz,%3Cscript%3E&gouv=atlantide");
    check(`${f} : paramètres inconnus (métier zzz, gouvernorat atlantide) ignorés sans erreur, rien coché, aucune phrase`, !b.m.length && !b.g.length && !b.info && !b.erreurs.length);
    const c = essaiAbo(f, "?gouv=tous,sfax&metier=informatique,medical");
    check(`${f} : ?gouv=tous,sfax → seulement « Toute la Tunisie » ; deux métiers cochés`, c.g.join() === "tous" && c.m.join() === "informatique,medical" && !c.erreurs.length);
    const s = essaiAbo(f, "");
    check(`${f} : sans paramètre → rien de coché, phrase cachée`, !s.m.length && !s.g.length && !s.info && !s.erreurs.length);
  }
  // chaque lien d'encadré ouvre abonnement/ avec les BONNES cases (vrai parcours : adresse lue dans la page)
  { const ko2 = [];
    for (const f of ["metier/btp-genie-civil/index.html", "ar/metier/medical/index.html", "gouvernorat/sousse/index.html", "ar/gouvernorat/le-kef/index.html"]) {
      if (!existsSync(join(root, f))) { ko2.push(f + " (absente)"); continue; }
      const href = (lien(lire(f))[0] || "").replace(/&amp;/g, "&"), q = href.slice(href.indexOf("?"));
      const r = essaiAbo((f.startsWith("ar/") ? "ar/" : "") + "abonnement/index.html", q);
      const m = q.match(/metier=([a-z-]+)/), g = q.match(/gouv=([a-z-]+)/);
      if (!((m ? r.m.join() === m[1] : !r.m.length) && (g ? r.g.join() === g[1] : !r.g.length) && r.info)) ko2.push(`${f} -> ${q} (${r.m}/${r.g})`);
    }
    check("lien de l'encadré → abonnement/ avec ce métier ou ce gouvernorat cochés (4 pages FR + ar/)" + (ko2.length ? " — " + ko2.join(" ; ") : ""), !ko2.length); }

  // clic compté (faux GoatCounter) ; rien (et aucune erreur) sans GoatCounter
  const essaiClic = (f, avecGc, choisir) => {
    const dom = new JSDOM(lire(f).replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ""), { runScripts: "outside-only", url: URL_SITE + f.replace(/index\.html$/, ""), pretendToBeVisual: true });
    const w = dom.window, comptes = [], erreurs = []; w.allerVers = () => {};
    w.addEventListener("error", e => erreurs.push(e.message));
    w.eval(PAGE_JS);
    if (avecGc) w.goatcounter.count = o => comptes.push(o); else delete w.goatcounter.count;
    w.document.dispatchEvent(new w.Event("DOMContentLoaded"));
    const a = w.document.querySelector(choisir);
    if (a) { a.addEventListener("click", e => e.preventDefault()); a.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true })); }
    return { a, comptes, erreurs };
  };
  for (const [f, sel, nom] of [["metier/informatique/index.html", "#encadre-btn", "abonnement-metier"], ["ar/gouvernorat/sfax/index.html", "#encadre-btn", "abonnement-gouvernorat"],
    ["index.html", "#btn-pro-accueil", "abonnement-accueil"], ["gouvernorat/tunis/index.html", "#entete .entete-pro", "abonnement-entete"],
    ["ar/metier/medical/index.html", '#pied a[data-clic="abonnement-pied"]', "abonnement-pied"], ["a-propos/index.html", 'a[data-clic="abonnement-a-propos"]', "abonnement-a-propos"]]) {
    const r = essaiClic(f, true, sel);
    check(`clic compté (faux GoatCounter) sur ${f} ${sel} → événement « /appels-offres-tunisie/clic/${nom} »`,
      !!r.a && r.comptes.length === 1 && r.comptes[0].path === "/appels-offres-tunisie/clic/" + nom && r.comptes[0].event === true && !!r.comptes[0].title && !r.erreurs.length);
    const s = essaiClic(f, false, sel);
    check(`sans GoatCounter (bloqué) sur ${f} ${sel} : aucun compte, aucune erreur`, !!s.a && !s.comptes.length && !s.erreurs.length);
  }
  check("a-propos/ arabe : l'encadré vers les Alertes Pro et le comptage des clics expliqués", /إطار <b>«تلقَّ الطلبات القادمة كل صباح على تيليغرام»<\/b>[\s\S]*محدّدين مسبقًا/.test(lire("ar/a-propos/index.html"))
    && /النقرات على الأزرار التي تؤدي إلى تنبيهات Pro/.test(lire("ar/a-propos/index.html")));
}

// 25/10/2026 (RÈGLE d'Ahmed : « la page Comment fonctionne le site doit être mise à jour chaque fois qu'on modifie le site », règle commune § 44) :
// chaque fonction visible du site (repère dans les pages ou le code) doit être expliquée dans a-propos/ ; nouvelle fonction = une ligne ici + la page
{ const apx = lire("a-propos/index.html"), acc2 = lire("index.html"), js = lire("assets/app.js") + (lire("assets/page.js") + lire("assets/moteur-commun.js"));
  const FONCTIONS = [
    ["liste courte (5 par page, 30/12/2026)", /id="par-choix"/.test(acc2), /Liste courte<\/b>/],
    ["page « Comment répondre à un appel d'offres » (30/12/2026)", existsSync(join(root, "comment-repondre/index.html")) && /comment-repondre\//.test(acc2), /Comment répondre à un appel d'offres<\/b>/],
    ["e-mail de confirmation automatique (A.17, 25/11/2026)", EMAIL_AUTO_OK, /E-mail de confirmation/],
    ["résumé du jour (ouverts, nouveaux, bientôt)", /id="r-nouveaux"/.test(acc2), /Résumé du jour/],
    ["carte de la Tunisie", /class="carte-tn"/.test(acc2), /Carte de la Tunisie/],
    ["clôturent bientôt + étiquettes J-7 / Dernier jour", /id="bientot"/.test(acc2) && /Dernier jour/.test(js), /Clôturent bientôt<\/b>[\s\S]*Dernier jour/],
    ["recherche FR + AR (aussi « au son »)", /id="f-q"/.test(acc2) && existsSync(join(root, "assets/son.js")), /Rechercher<\/b>[^<]*écritures proches/],
    ["filtres métier / gouvernorat et tri", /id="f-metier"/.test(acc2) && /id="f-gouv"/.test(acc2) && /value="recent"/.test(acc2), /Filtres<\/b> par métier et par gouvernorat[\s\S]*plus récents/],
    ["caution provisoire + fiche officielle", true, /caution provisoire<\/b>[^<]*Voir la fiche officielle/],
    ["résumé traduit (glossaire)", existsSync(join(root, "robot/glossaire.py")), /Résumé traduit/],
    ["bouton « Afficher plus »", /id="plus"/.test(acc2), /Afficher plus/],
    ["une page par métier", existsSync(join(root, "metier")), /Une page par métier/],
    ["une page par gouvernorat (+ National, Plusieurs)", existsSync(join(root, "gouvernorat/plusieurs/index.html")), /Une page par gouvernorat[\s\S]*Plusieurs gouvernorats/],
    ["ventes aux enchères (Douane)", existsSync(join(root, "encheres/index.html")), /Ventes aux enchères<\/b> de la Douane/],
    ["appels d'offres privés / publier", existsSync(join(root, "publier/index.html")), /Appels d'offres d'entreprises privées<\/b>|Appels d&#x27;offres d&#x27;entreprises privées<\/b>/],
    ["rapports du mois", existsSync(join(root, "rapports/index.html")), /Rapports du mois<\/b>/],
    ["Alertes Pro payantes (Telegram)", existsSync(join(root, "abonnement/index.html")), /Payant : Alertes Pro sur Telegram/],
    ["encadré vers les Alertes Pro (pages métier et gouvernorat, choix déjà cochés)", /id="encadre-abo"/.test(lire("metier/informatique/index.html") + lire("gouvernorat/sfax/index.html")), /« Recevez les prochains chaque matin sur Telegram »<\/b>[\s\S]*déjà cochés/],
    ["clics vers les Alertes Pro comptés (GoatCounter, sans savoir qui)", /\/clic\//.test((lire("assets/page.js") + lire("assets/moteur-commun.js"))), /clics sur les boutons qui mènent aux Alertes Pro/],
    ["paiement avec le code personnel, sans renouvellement automatique", /abo-code/.test(lire("abonnement/index.html") + PASS_JS), /code personnel[\s\S]*Pas de renouvellement automatique/],
    ["commande en attente gardée par le téléphone (code, paiement, WhatsApp, Telegram)", /pass-commande/.test(PASS_JS) && /id="abo-attente"/.test(lire("abonnement/index.html")), /Commande en attente<\/b>[\s\S]*numéro de commande[\s\S]*60.jours[\s\S]*Nouvelle commande/],
    ["bouton Partager", /class="partager"/.test(js), /Partager<\/b>/],
    ["français / arabe", /class="langue"/.test(js), /ع \/ Fr/],
    ["vidéo de présentation", existsSync(join(root, "video/index.html")), /Vidéo de présentation/],
    ["votre avis", /id="avis-form"/.test(acc2), /Votre avis<\/b>/],
    ["installation sur le téléphone (service worker)", existsSync(join(root, "sw.js")) && /serviceWorker/.test(js), /Installer le site/],
    ["vos données (GoatCounter, Formspree)", true, /GoatCounter[\s\S]*Formspree/],
    ["mises à jour automatiques", true, /Mises à jour automatiques/],
    ["confidentialité et conditions d'utilisation (pages communes)", true, /Confidentialité et conditions d(&#x27;|&#39;|')utilisation/],
    ["site indépendant", true, /Ce site est indépendant/]];
  const manque = FONCTIONS.filter(([, sur, re]) => sur && !re.test(apx)).map(([n]) => n);
  check(`page « Comment fonctionne le site ? » à jour : chaque fonction du site y est expliquée (${FONCTIONS.length} fonctions)` + (manque.length ? " — manque : " + manque.join(", ") : ""),
    manque.length === 0);
  check("page « Comment fonctionne le site ? » : titre h1, lien dans le pied de page (page.js) et sur l'accueil, dans le plan du site",
    /<h1><span data-l="fr">Comment fonctionne le site \?<\/span><\/h1>/.test(apx) && /<h1><span data-l="ar">كيف يعمل الموقع؟<\/span><\/h1>/.test(lire("ar/a-propos/index.html"))
    && /a-propos\/">\$\{T\("Comment fonctionne le site \?"/.test((lire("assets/page.js") + lire("assets/moteur-commun.js"))) && /<a href="a-propos\/"><span data-l="fr">Comment fonctionne le site \?/.test(acc2)
    && lire("sitemap.xml").includes("https://appels-offres.clicvia.com/a-propos/")); }

// ---- Robot : il enregistre TOUS les dossiers de pages qu'il fabrique (11/11/2026 : « ar » oublié depuis le 08/11,
// des pages françaises annonçaient des pages arabes jamais publiées) ----------------------------------
if (existsSync(join(root, ".github/workflows/maj.yml"))) {
  const ligne = (lire(".github/workflows/maj.yml").match(/^\s*git add (.+)$/m) || ["", ""])[1].split(/\s+/);
  const dossiers = readdirSync(root).filter(n => !n.startsWith(".") && n !== "node_modules" && n !== "captures"
    && statSync(join(root, n)).isDirectory() && existsSync(join(root, n, "index.html")));
  const oublies = dossiers.filter(n => !ligne.includes(n));
  check(`robot maj : « git add » enregistre chaque dossier de pages (${dossiers.join(", ")})` + (oublies.length ? ` — oubliés : ${oublies.join(", ")}` : ""), dossiers.length > 0 && !oublies.length);
}

// ---- Page 404 du site + liens Confidentialité / Conditions en bas de CHAQUE page (17/11/2026, règle commune § 58 ; § 55 : test qui bloque) ----
check("page 404 du site : 404.html + 404.js (« Recherche de la page »)", existsSync(join(root, "404.html")) && existsSync(join(root, "404.js"))
  && /src="\/404\.js"/.test(lire("404.html")) && /Recherche de la page/.test(lire("404.js")));
{
  const LIENS = { fr: ["https://clicvia.com/confidentialite/", "https://clicvia.com/conditions/"], ar: ["https://clicvia.com/ar/confidentialite/", "https://clicvia.com/ar/conditions/"] };
  const pages = [];
  const parcourir = d => { for (const n of readdirSync(join(root, d))) { const r = d ? d + "/" + n : n;
    if (["node_modules", "tools", "captures", ".git"].includes(n)) continue;
    if (statSync(join(root, r)).isDirectory()) parcourir(r); else if (n === "index.html") pages.push(r); } };
  parcourir("");
  const sans = pages.filter(p => { const h = lire(p); const pied = (h.match(/<footer id="pied"[^>]*>[\s\S]*?<\/footer>/) || [""])[0];
    const l = /<html[^>]*lang="ar"/.test(h) ? "ar" : "fr"; return !LIENS[l].every(u => pied.includes(`href="${u}"`)); });
  check(`pied de page : liens Confidentialité + Conditions d'utilisation sur les ${pages.length} pages` + (sans.length ? " — manquent : " + sans.slice(0, 5).join(", ") : ""), pages.length > 50 && !sans.length);
  const js = (lire("assets/page.js") + lire("assets/moteur-commun.js"));
  check("pied de page (page.js) : liens Confidentialité + Conditions d'utilisation, FR et AR",
    js.includes('T("https://clicvia.com/confidentialite/", "https://clicvia.com/ar/confidentialite/")') && js.includes('T("https://clicvia.com/conditions/", "https://clicvia.com/ar/conditions/")')
    && js.includes('T("Confidentialité", "الخصوصية")') && js.includes(`T("Conditions d'utilisation", "شروط الاستعمال")`));
  for (const [ch, l, mot] of [["index.html", "fr", "Confidentialité"], ["ar/index.html", "ar", "الخصوصية"]]) {
    const w = await page(ch); const p = w.document.getElementById("pied");
    check(`pied affiché (${ch}) : « ${mot} » et conditions vers clicvia.com`, LIENS[l].every(u => p.querySelector(`a[href="${u}"]`)) && texte(p).includes(mot));
  }
}


// ---- 25/11/2026 (plan Google B.1 + B.2) : plan du site HONNÊTE.
//      B.2 : <lastmod> = dernier VRAI changement de la page (robot/lastmod.py, mémoire donnees/lastmod.json), jamais « aujourd'hui » partout ;
//      B.1 : page maigre (enchères sans aucune vente ouverte) = en ligne, mais noindex et hors du plan du site.
{
  const sm = lire("sitemap.xml");
  const urls = [...sm.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)];
  const jour = new Date().toISOString().slice(0, 10), datesSm = urls.map(m => m[2]);
  check(`plan du site : chaque adresse a sa date (${urls.length} adresses)`, urls.length > 10 && datesSm.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  check("plan du site : les dates ne sont pas toutes celles du jour, ni toutes identiques (date du dernier vrai changement)",
    !datesSm.every(d => d === jour) && new Set(datesSm).size > 1);
  const LMJ = existsSync(join(root, "donnees/lastmod.json")) ? JSON.parse(lire("donnees/lastmod.json")) : {};
  const fichierDe = u => u.replace(URL_SITE, "") + "index.html";
  const faux = urls.filter(m => !/\/rapports\//.test(m[1]) && (!LMJ[fichierDe(m[1])] || LMJ[fichierDe(m[1])].date !== m[2])).map(m => m[1]);
  check("plan du site : la date de chaque page = celle de donnees/lastmod.json (rapports du mois : date de leurs chiffres)" + (faux.length ? " — " + faux.slice(0, 3).join(", ") : ""), !faux.length);
  const cs = lire("robot/construire_site.py");
  check("robot/construire_site.py : dates fabriquées par robot/lastmod.py (pas la date du jour pour tout)", /import lastmod as LM/.test(cs) && !/lastmod = jour\n/.test(cs));
  const noidx = f => /<meta name="robots" content="[^"]*noindex/.test(lire(f));
  const avecNoindex = urls.filter(m => existsSync(join(root, fichierDe(m[1]))) && noidx(fichierDe(m[1]))).map(m => m[1]);
  check("plan du site : aucune page en noindex" + (avecNoindex.length ? " — " + avecNoindex.slice(0, 3).join(", ") : ""), !avecNoindex.length);
  const jamais = ["index.html", "a-propos/index.html", "abonnement/index.html", "rapports/index.html", ...readdirSync(join(root, "gouvernorat")).map(g => `gouvernorat/${g}/index.html`),
    ...readdirSync(join(root, "metier")).map(g => `metier/${g}/index.html`)].flatMap(f => [f, "ar/" + f]).filter(f => existsSync(join(root, f.replace(/^ar\//, ""))) && (!existsSync(join(root, f)) || noidx(f)));
  check("accueil, gouvernorats, métiers, alertes, a-propos, rapports : jamais en noindex" + (jamais.length ? " — " + jamais.slice(0, 3).join(", ") : ""), !jamais.length);
  const nVentes = (lire("encheres/index.html").match(/<article class="ao/g) || []).length;
  check(`enchères : noindex seulement si aucune vente n'est ouverte (${nVentes} aujourd'hui), sinon dans le plan du site`,
    ["encheres/index.html", "ar/encheres/index.html"].every(f => noidx(f) === (nVentes === 0)) && sm.includes(URL_SITE + "encheres/</loc>") === (nVentes > 0));
  // données inventées : une page inchangée garde sa date (même si sa date / heure de relevé, son ?v= et son compte à rebours changent)
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const tmp = mkdtempSync(join(tmpdir(), "lastmod-"));
  try {
    mkdirSync(join(tmp, "a"), { recursive: true }); mkdirSync(join(tmp, "b"), { recursive: true });
    writeFileSync(join(tmp, "a/index.html"), '<p>Mis à jour le 01/11/2026 16:42</p><small class="reste">encore 5 jours</small><link href="s.css?v=1">');
    writeFileSync(join(tmp, "b/index.html"), "<p>Appel d'offres 12 : informatique</p>");
    const py = jr => JSON.parse(execFileSync(process.platform === "win32" ? "python" : "python3", ["-c",
      `import sys,json,re;sys.path.insert(0,${JSON.stringify(join(root, "robot"))});import lastmod;print(json.dumps(lastmod.dates(${JSON.stringify(tmp)},["a/index.html","b/index.html"],"${jr}","m.json",[re.compile(r'<small class="reste">.*?</small>')])))`], { encoding: "utf-8" }));
    const j1 = py("2026-11-01");
    writeFileSync(join(tmp, "a/index.html"), '<p>Mis à jour le 02/11/2026 07:05</p><small class="reste">encore 4 jours</small><link href="s.css?v=2">');
    writeFileSync(join(tmp, "b/index.html"), "<p>Appel d'offres 12 : travaux</p>");
    const j2 = py("2026-11-02");
    check("robot/lastmod.py (données inventées) : page dont seuls la date, l'heure, le ?v= et le compte à rebours changent = date gardée ; contenu changé = date du jour",
      j1["a/index.html"] === "2026-11-01" && j2["a/index.html"] === "2026-11-01" && j2["b/index.html"] === "2026-11-02");
  } catch (e) { check("robot/lastmod.py (données inventées) : " + e.message, false); }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
// DESIGN.1 (§ 77, 05/12/2026) : liens du pied à 44 px, noms de la grille jamais coupés par « … »
{ const st = lire("assets/style.css");
  check("DESIGN.1 : liens du pied de page à 44 px à toucher", /footer nav a\{min-height:44px/.test(st));
  check("DESIGN.1 : nom de la grille des gouvernorats / métiers sur 2 lignes, jamais coupé par « … »", /\.grille a > span:not\(\.n\):not\(\.ic-p\)\{white-space:normal;text-overflow:clip[^}]*-webkit-line-clamp:2/.test(st));
}
// ---- CE.FORMULAIRES (10/12/2026, oui d'Ahmed) : étapes du formulaire d'alertes comptées dans GoatCounter (test qui BLOQUE l'envoi) :
// « formulaire-alertes-commence@SITE » une seule fois au 1er champ touché, « envoi-alertes-<formule>@SITE » à l'inscription envoyée,
// rien pour un robot (champ piège). Mesure du bilan hebdo du cercle : envois / clics vers les alertes.
{
  const PAGE = "abonnement/index.html", SITE = "appels-offres", URL_PAGE = "https://appels-offres.clicvia.com/abonnement/";
  const ph = lire(PAGE), pr = lire("assets/pass-reglages.js");
  // § 87 (14/12/2026) : compteur remonté dans le module commun (mêmes noms), retiré du réglage du site
  check(`CE.FORMULAIRES : le module commun compte « formulaire-alertes-commence@${SITE} » et « envoi-alertes-<formule>@${SITE} »`,
    lire("assets/pass-commun.js").includes('compter("formulaire-" + SORTE + "-commence"') && lire("assets/pass-commun.js").includes('compter("envoi-" + SORTE + "-"')
    && !/ceCompter|ceEnvoi/.test(pr) && pr.includes(`site: "${SITE}"`) && pr.includes('type: "alertes"'));
  check("CE.FORMULAIRES : la page d'alertes charge pass-reglages.js ET le compteur GoatCounter",
    /assets\/pass-reglages\.js\?v=/.test(ph) && /data-goatcounter="https:\/\/prix-eaux-tunisie\.goatcounter\.com\/count"/.test(ph));
  let J = null; try { ({ JSDOM: J } = await import("jsdom")); } catch (e) {}
  if (J) {
    const essai = async robot => {
      const dom = new J(ph.replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, ""), { runScripts: "outside-only", url: URL_PAGE, pretendToBeVisual: true });
      const w = dom.window, d = w.document, comptes = [];
      w.goatcounter = { count: o => comptes.push(o) };
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      w.eval(lire("assets/pass-commun.js")); w.eval(pr);
      d.dispatchEvent(new w.Event("DOMContentLoaded"));
      const f = d.getElementById("abo-form");
      const valeurs = { nom: "Test Visiteur", telephone: "+216 24 321 390", email: "test@example.com", entreprise: "Test SARL", etablissement: "Université de Tunis", pays: "Tunisie" };
      for (const [n, v] of Object.entries(valeurs)) { const c = f.querySelector(`[name="${n}"]`); if (c) { c.value = v; c.dispatchEvent(new w.Event("input", { bubbles: true })); } }
      for (const n of ["metiers", "gouvernorats", "specialites"]) { const c = f.querySelector(`input[name="${n}"]:not([value="tous"])`); if (c) c.checked = true; }
      const cond = f.querySelector('[name="conditions"]'); if (cond) cond.checked = true;
      if (robot) f.querySelector('[name="_gotcha"]').value = "robot";
      f.dispatchEvent(new w.Event("submit", { cancelable: true }));
      await new Promise(r => setTimeout(r, 30));
      return comptes.filter(o => o.event).map(o => o.path);
    };
    const vrai = await essai(false), faux = await essai(true);
    check(`CE.FORMULAIRES : visiteur -> 1 « commencé » puis 1 « envoyé » (${vrai.join(" | ") || "rien"})`,
      vrai.length === 2 && vrai[0] === `formulaire-alertes-commence@${SITE}` && new RegExp(`^envoi-alertes-[a-z0-9-]+@${SITE}$`).test(vrai[1]));
    check(`CE.FORMULAIRES : robot (champ piège) -> aucun « envoyé » compté (${faux.join(" | ") || "rien"})`, !faux.some(p => p.startsWith("envoi-")));
  }
}
// CE.FORMULAIRES (10/12/2026, oui d'Ahmed) — frein 6 : UN seul chemin dans l'offre (gros bouton « Je m'inscris », puis seulement un LIEN
// « Déjà inscrit ? Payer avec votre code ») ; frein 2 : métiers et gouvernorats en petites cases (puces) sur plusieurs colonnes, 44 px à toucher.
// La hauteur réelle du formulaire au téléphone est vérifiée dans un vrai Chrome par tools/test_formulaire.mjs.
for (const f of ["abonnement/index.html", "ar/abonnement/index.html"]) {
  if (!existsSync(join(root, f))) continue;
  const offre = (lire(f).match(/<section class="offre-pro" id="offre">([\s\S]*?)<\/section>/) || [])[1] || "";
  // 20/12/2026 (Ahmed) : « Déjà inscrit ? Payer avec votre code » SORTI de l'offre et de l'inscription : petit lien en haut + bloc replié après l'inscription
  const page = lire(f), iIns = page.indexOf('id="inscription"'), iPaie = page.indexOf('id="paiement"');
  check(`${f} : frein 6 — un seul gros bouton dans l'offre (« Je m'inscris »), « Déjà inscrit ? » hors de l'offre et après l'inscription, petit lien en haut, avantages compacts`,
    offre.indexOf('class="btn-pro" href="#inscription"') > 0 && (offre.match(/class="btn-pro"/g) || []).length === 1 && !/id="paiement"/.test(offre) && !/<summary class="btn-clair">/.test(offre)
    && iPaie > iIns && iIns > 0 && /<summary class="lien-paiement"/.test(page) && /class="lien-inscrits"><a href="#paiement-ouvrir">/.test(page)
    && /id="paiement-ouvrir"/.test(page) && !/data-pc="donneesForm"/.test(page) && !/class="ruban"/.test(page)
    && ((offre.match(/<ul class="avantages compacts[\s\S]*?<\/ul>/) || [""])[0].match(/<li>/g) || []).length <= 4);
}
{
  const css = lire("assets/style.css");
  check("frein 2 : cases des métiers / gouvernorats en petites puces sur plusieurs colonnes (74 px gouvernorats, 140 px métiers avec icône), 44 px à toucher, puce choisie colorée, plus de ligne pleine largeur",
    /\.abo \.cases\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(var\(--puce,74px\),1fr\)\)/.test(css) && /#abo-metiers \.cases\{--puce:140px\}/.test(css)
    && /\.abo \.cases \.case\{[^}]*min-height:44px/.test(css) && /\.abo \.cases \.case:has\(input:checked\)\{[^}]*background:var\(--bleu\)/.test(css) && !/minmax\(200px/.test(css));
}

// ---- clicvia-ds (§ 91, lot 2 du 17/12/2026) : design system COMMUN de tous les sites Clicvia, chargé AVANT style.css (même ?v=),
// <html class="ds">, police hébergée dans le site (aucun Google Fonts sur AUCUNE page du disque, CSP font-src 'self'), page arabe qui
// précharge Noto Kufi Arabic, couleur d'identité --p du site, neutres / ombre / arrondis = jetons, pied signé Clicvia, langue « Fr | ع »
{ const { readFileSync: rf, existsSync: ex, readdirSync: rd, statSync: st } = await import("fs"), { join: jn } = await import("path");
  const acc = rf(jn(root, "index.html"), "utf8"), arP = jn(root, "ar/index.html"), ar = ex(arP) ? rf(arP, "utf8") : "";
  const css = rf(jn(root, "assets/style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), pjs = rf(jn(root, "assets/page.js"), "utf8");
  const avecGoogle = [];
  (function parcourir(d) { for (const f of rd(d)) { if (["node_modules", ".git", "donnees", "tools", "robot"].includes(f)) continue; const c = jn(d, f);
    if (st(c).isDirectory()) parcourir(c); else if (f.endsWith(".html") && /fonts\.(googleapis|gstatic)\.com/.test(rf(c, "utf8"))) avecGoogle.push(c.slice(root.length + 1)); } })(root);
  check("clicvia-ds (§ 91) : module chargé juste avant style.css (même ?v=), <html class=\"ds\">, CSP font-src 'self', fichiers du module présents",
    /<link rel="stylesheet" href="[^"]*assets\/clicvia-ds\/clicvia-ds\.css\?v=(\w+)">\n<link rel="stylesheet" href="[^"]*assets\/style\.css\?v=\1">/.test(acc)
    && /<html [^>]*class="ds"/.test(acc) && /font-src 'self';/.test(acc) && !/font-src[^;]*gstatic/.test(acc)
    && ["clicvia-ds.css", "fonts/figtree-latin.woff2", "fonts/figtree-latin-ext.woff2", "fonts/noto-kufi-arabic.woff2"].every(f => ex(jn(root, "assets/clicvia-ds", f))));
  check("clicvia-ds (§ 91) : aucune page du disque ne charge Google Fonts (police hébergée dans le site)" + (avecGoogle.length ? " — " + avecGoogle.slice(0, 4).join(" ; ") : ""), avecGoogle.length === 0);
  check("clicvia-ds (§ 91) : la page française précharge Figtree, la page arabe Noto Kufi Arabic",
    /fonts\/figtree-latin\.woff2" as="font"/.test(acc) && (!ar || (/fonts\/noto-kufi-arabic\.woff2" as="font"/.test(ar) && /<html [^>]*class="ds"/.test(ar))));
  check("clicvia-ds (§ 91) : style.css prend les jetons (police, neutres, ombre, arrondis), plus de police écrite en dur",
    !/"Noto Kufi Arabic"|Figtree,/.test(css) && /--bg:var\(--ds-fond\)/.test(css) && /--ombre:var\(--ds-ombre-1\)/.test(css) && /var\(--ds-r\)/.test(css)
    && /\{min-height:var\(--ds-cible\)\}/.test(css));
  check("clicvia-ds (§ 91) : pied signé Clicvia (.ds-pied / .ds-signature) et sélecteur de langue commun (.ds-langues)",
    /class="ds-signature"/.test(pjs) && /class="ds-langues"/.test(pjs) && /<footer id="pied" class="ds-pied">/.test(acc));
  const mod = jn(root, "..", "..", "outils communs", "design-system", "clicvia-ds.css");
  if (ex(mod)) check("clicvia-ds (§ 91) : copie identique au module de projets-ahmed (sinon : python \"outils communs/design-system/synchroniser.py\")",
    rf(mod).equals(rf(jn(root, "assets/clicvia-ds/clicvia-ds.css")))); }
// § 19 : toute cloche d'alerte BOUGE en continu (Ahmed, 16/10/2026, rappelé le 24/12), immobile seulement avec « réduire les animations »
{
  const css = lire("assets/style.css"), fixes = [];
  const voir = (d) => { for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
    if (e.isDirectory()) { if (!/^(\.git|node_modules|tools|robot|donnees|assets)$/.test(e.name)) voir(join(d, e.name)); }
    else if (e.name === "index.html" && /(?<!<span class="cloche-vibre" aria-hidden="true">)🔔/u.test(lire(join(d, e.name)))) fixes.push(join(d, e.name)); } };
  voir(".");
  check(`cloche d'alerte : elle bouge sur toutes les pages (§ 19) ${fixes.slice(0, 3).join(" ")}`, !fixes.length && /\.cloche-vibre\{[^}]*animation:cloche-secoue[^}]*infinite/.test(css)
    && /prefers-reduced-motion:reduce\)\{\.cloche-vibre\{animation:none/.test(css));
}
// 02/01/2027 : toucher « ع » ou « Cette page en arabe » ramenait au français (le choix n'était pas gardé ; les tests ne regardaient que l'adresse)
{ const J9 = JSDOM, pj = lire("assets/page.js");
  const essai = (choix, clic) => { const w = new J9('<!doctype html><html lang="fr" data-langue-fixe="fr" data-autre-langue="ar/x/" data-racine="" data-site=""><body data-page="x"><header id="entete"></header><p class="autre-langue"><a href="/ar/x/" hreflang="ar">ع</a></p><footer id="pied"></footer></body></html>',
      { url: "https://essai.test/x/", referrer: "https://essai.test/", runScripts: "outside-only" }).window;
    w.allerVers = () => {}; w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} })); w.localStorage.setItem("langue", choix);
    try { w.eval(pj); w.document.dispatchEvent(new w.Event("DOMContentLoaded")); } catch (e) {}
    if (clic) { const a = w.document.querySelector(clic); if (!a) return "pas de lien"; a.addEventListener("click", e => e.preventDefault()); a.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true })); w.document.dispatchEvent(new w.Event("DOMContentLoaded")); }
    const r = w.localStorage.getItem("langue"); w.close(); return r; };
  const r = [essai("fr", ".autre-langue a"), essai("fr", ".langue"), essai("ar", "")];
  check("langue : le choix est gardé quand on touche le lien du bas ou le bouton, et une page que l'on quitte ne l'efface pas (" + r.join(", ") + ")", r.every(x => x === "ar")); }
console.log(`\n${total - erreurs}/${total} vérifications réussies` + (erreurs ? ` — ${erreurs} ÉCHEC(S) : ne pas publier.` : " — tout est bon."));
process.exit(erreurs ? 1 : 0);
