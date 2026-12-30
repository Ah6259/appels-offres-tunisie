// COPIE du module commun « outils communs/moteur-alertes/ » (projets-ahmed) : NE PAS MODIFIER ICI (synchroniser.py).
// CE.FORMULAIRES (10/12/2026, oui d'Ahmed) — test QUI BLOQUE, dans un VRAI Chrome au format téléphone (390 × 844, comme telephone.mjs) :
//  - frein 2 : le bouton « Envoyer » du formulaire d'alertes arrive à au plus MAX_ECRANS écrans sous le début de l'inscription
//    (mesuré le 10/12/2026 : 2,06 écrans avant les petites cases, voir LIMITES) ; rien ne dépasse sur le côté ;
//  - frein 1 : arrivée depuis le gros bouton doré d'une page de gouvernorat (?gouv=sfax) -> « Sfax » coché ;
//  - mode sombre ET clair : le texte d'une case (cochée ou non) reste lisible (contraste >= 4,5).
// Usage : node tools/test_formulaire.mjs   (Chrome du PC ou google-chrome / chromium de GitHub ; sans Chrome : message, code 0 en local,
//         code 1 sur GitHub (CI) : jamais un test vert qui ne fait rien). Fichier COMMUN à Concours et Appels d'offres (seul PAGES change).
import { spawn } from "child_process";
import { existsSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = existsSync(join(ROOT, "alertes/index.html")) ? ["alertes/index.html", "ar/alertes/index.html"] : ["abonnement/index.html", "ar/abonnement/index.html"];
const MAX_ECRANS = 1.65;           // 10/12/2026 : 2,06 -> 1,46 ; puis 1,56-1,63 avec le choix « Telegram / e-mail / les deux » demandé par Ahmed (alertes e-mail OUVERTES) ; au-dessus = retour vers les lignes pleine largeur
const L = 390, H = 844;
const CHROMES = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium-browser", "/usr/bin/chromium"].filter(Boolean);
const exe = CHROMES.find(c => existsSync(c));
if (!exe) { console.log("Chrome introuvable : test du formulaire NON fait"); process.exit(process.env.CI ? 1 : 0); }
if (typeof WebSocket === "undefined") { console.log("Node sans WebSocket (Node 22 ou plus) : test NON fait"); process.exit(process.env.CI ? 1 : 0); }

const PORT = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(exe, ["--headless=new", "--disable-gpu", "--no-sandbox", `--remote-debugging-port=${PORT}`, "--allow-file-access-from-files",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "form-"))}`, "about:blank"], { stdio: "ignore" });
const pause = ms => new Promise(r => setTimeout(r, ms));
let ok = 0, ko = 0;
const check = (nom, cond) => { if (cond) { ok++; console.log("ok    " + nom); } else { ko++; console.log("ÉCHEC " + nom); } };

let cible = null;
for (let i = 0; i < 240 && !cible; i++) {   // 60 s au plus : sur GitHub, Chrome a mis plus de 15 s à démarrer le 14/12/2026 (robot Tests rouge sans défaut)
  await pause(250);
  try { cible = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.type === "page"); } catch { /* Chrome démarre */ }
}
if (!cible) { console.log("Chrome ne répond pas : test NON fait"); chrome.kill(); process.exit(1); }
const ws = new WebSocket(cible.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let n = 0; const attente = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && attente.has(m.id)) { attente.get(m.id)(m); attente.delete(m.id); } });
const cmd = (method, params = {}) => new Promise(r => { const id = ++n; attente.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluer = async expr => (await cmd("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await cmd("Page.enable"); await cmd("Runtime.enable");
await cmd("Emulation.setDeviceMetricsOverride", { width: L, height: H, deviceScaleFactor: 2, mobile: true });
await cmd("Emulation.setTouchEmulationEnabled", { enabled: true });
await cmd("Network.enable");
await cmd("Network.setBlockedURLs", { urls: ["*goatcounter.com*", "*gc.zgo.at*", "*formspree.io*"] });

async function ouvrir(page, q = "", sombre = false) {
  await cmd("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: sombre ? "dark" : "light" }] });
  await cmd("Page.navigate", { url: pathToFileURL(join(ROOT, page)).href + q });
  for (let i = 0; i < 40; i++) { await pause(150); if (await evaluer("document.readyState") === "complete") break; }
  await pause(400);
}
const MESURE = `(() => {
  const f = document.getElementById("abo-form"), ins = document.getElementById("inscription"), s = f && f.querySelector('button[type=submit]');
  const y = el => el.getBoundingClientRect().top + scrollY;
  const lum = c => { const v = (c.match(/[\\d.]+/g) || []).slice(0, 3).map(x => { x = +x / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const fond = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !/rgba\\(.*, 0\\)$|transparent/.test(b)) return b; } return "rgb(255,255,255)"; };
  const contraste = el => { const a = lum(getComputedStyle(el).color), b = lum(fond(el)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const cases = [...document.querySelectorAll(".abo .cases .case")];
  const mot = c => [...c.querySelectorAll("span")].filter(x => !x.getAttribute("aria-hidden")).pop() || c;   // le NOM (pas l'icône)
  const petites = cases.filter(c => c.getBoundingClientRect().height < 44 - 0.5).length;
  const lignesG = new Set([...document.querySelectorAll('#abo-gouv .case')].map(c => Math.round(c.getBoundingClientRect().top))).size;
  const coche = document.querySelector('.abo .cases .case input:checked');
  return { ecrans: s && ins ? (y(s) - y(ins)) / ${H} : 99, large: document.documentElement.scrollWidth > innerWidth + 1, petites, n: cases.length, lignesG,
    pire: Math.min(...cases.map(c => contraste(mot(c)))),
    pireCoche: coche ? contraste(mot(coche.closest(".case"))) : 99,
    sfax: !!document.querySelector('input[name=gouvernorats][value=sfax]:checked') };
})()`;

for (const page of PAGES) {
  if (!existsSync(join(ROOT, page))) { check(`${page} existe`, false); continue; }
  await ouvrir(page);
  const m = await evaluer(MESURE);
  console.log(`      ${page} : « Envoyer » à ${m.ecrans.toFixed(2)} écran(s) sous le début de l'inscription ; ${m.n} cases ; gouvernorats sur ${m.lignesG} lignes`);
  check(`${page} : frein 2 — « Envoyer » à au plus ${MAX_ECRANS} écran(s) sous le début de l'inscription (téléphone ${L} × ${H})`, m.ecrans <= MAX_ECRANS);
  check(`${page} : petites cases à 44 px à toucher au moins (${m.petites} trop petite(s)), rien ne dépasse sur le côté`, m.n > 20 && !m.petites && !m.large);
  for (const sombre of [false, true]) {
    await ouvrir(page, "?gouv=sfax", sombre);
    const r = await evaluer(MESURE);
    check(`${page} ?gouv=sfax (${sombre ? "sombre" : "clair"}) : frein 1 — « Sfax » coché ; texte des cases lisible (pire ${r.pire.toFixed(1)}, case cochée ${r.pireCoche.toFixed(1)} ; 4,5 au moins)`,
      r.sfax && r.pire >= 4.5 && r.pireCoche >= 4.5);
  }
}
ws.close(); chrome.kill();
console.log(`\n${ok}/${ok + ko} vérifications du formulaire réussies` + (ko ? ` — ${ko} ÉCHEC(S) : ne pas publier.` : " — tout est bon."));
process.exit(ko ? 1 : 0);
