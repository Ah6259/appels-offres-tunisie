# -*- coding: utf-8 -*-
"""
Construit le site statique « Alertes appels d'offres Tunisie » à partir de
donnees/appels-offres.json (rempli par lire_haicop.py).

Pages produites dans site/ (racine du dépôt) :
  index.html                      accueil (tous les appels d'offres ouverts, filtres)
  metier/<métier>/index.html      une page par métier
  gouvernorat/<gouv>/index.html   une page par gouvernorat
  a-propos/index.html             à propos, méthode et sources
  sitemap.xml

Robustesse (règles communes à tous les sites) :
  - fichier de données illisible ou vide  -> on reprend la dernière sauvegarde
    (donnees/appels-offres.sauvegarde.json) et on affiche un avertissement daté ;
  - sans sauvegarde et site déjà construit -> on NE touche PAS au site (code 1) ;
  - beaucoup moins de fiches qu'avant (< 50 %) -> données suspectes : sauvegarde ;
  - source marquée « en panne » par lire_haicop.py (statut_source) -> état gardé dans
    donnees/etat-source.json (lu par le robot GitHub qui ouvre/ferme l'issue d'alerte) ;
  - dernière lecture réussie vieille de 2 jours ou plus -> bandeau d'avertissement daté
    (le JavaScript refait ce calcul avec la date du téléphone du visiteur) ;
  - appels d'offres expirés masqués, doublons fusionnés, textes échappés.

Utilisation :
    python construire_site.py
    python construire_site.py --donnees X.json --sortie dossier --aujourdhui 2026-10-05   (tests)
"""
import argparse
import datetime as dt
import hashlib
import html
import json
import os
import re
import shutil
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import glossaire   # noqa: E402  résumé traduit des objets (glossaire maison)
import reglages    # noqa: E402  adresses à remplir par Ahmed (canal Telegram, formulaire…)
import langues as LG     # noqa: E402  une adresse par langue (08/11/2026)

RACINE_SITE = os.path.dirname(ICI)          # le dossier site/ (= racine du dépôt GitHub)
URL_SITE = "https://appels-offres.clicvia.com/"
URL_HAICOP = "https://www.marchespublics.gov.tn/fr/appels-doffres"
PREFIXE_FICHE = "https://www.marchespublics.gov.tn/"
SEUIL_CHUTE = 0.5          # moins de 50 % des fiches de la sauvegarde -> suspect
JOURS_SANS_DATE = 30       # fiche sans date limite : montrée 30 jours après publication
AGE_AVERTISSEMENT = 2      # jours sans lecture réussie avant l'avertissement

# (nom donné par le robot, adresse, français, arabe)
METIERS = [
    ("BTP / génie civil", "btp-genie-civil", "BTP / génie civil", "البناء والأشغال العامة"),
    ("Électricité", "electricite", "Électricité", "الكهرباء"),
    ("Informatique", "informatique", "Informatique", "الإعلامية"),
    ("Fournitures de bureau", "fournitures-bureau", "Fournitures et mobilier", "اللوازم والأثاث"),
    ("Nettoyage / gardiennage", "nettoyage-gardiennage", "Nettoyage / gardiennage", "التنظيف والحراسة"),
    ("Alimentation", "alimentation", "Alimentation", "المواد الغذائية"),
    ("Médical", "medical", "Médical / pharmacie", "الطبي والصيدلي"),
    ("Transport / véhicules", "transport-vehicules", "Transport / véhicules", "النقل والعربات"),
    ("Études / conseil", "etudes-conseil", "Études / conseil", "الدراسات والاستشارات"),
    ("Assurances", "assurances", "Assurances", "التأمين"),
    ("Habillement", "habillement", "Habillement / tenues de travail", "الملابس وبدلات الشغل"),
    ("Autres", "autres", "Autres", "أخرى"),
]
GOUVERNORATS = [
    ("Ariana", "ariana", "أريانة"), ("Béja", "beja", "باجة"), ("Ben Arous", "ben-arous", "بن عروس"),
    ("Bizerte", "bizerte", "بنزرت"), ("Gabès", "gabes", "قابس"), ("Gafsa", "gafsa", "قفصة"),
    ("Jendouba", "jendouba", "جندوبة"), ("Kairouan", "kairouan", "القيروان"), ("Kasserine", "kasserine", "القصرين"),
    ("Kébili", "kebili", "قبلي"), ("Le Kef", "le-kef", "الكاف"), ("Mahdia", "mahdia", "المهدية"),
    ("La Manouba", "la-manouba", "منوبة"), ("Médenine", "medenine", "مدنين"), ("Monastir", "monastir", "المنستير"),
    ("Nabeul", "nabeul", "نابل"), ("Sfax", "sfax", "صفاقس"), ("Sidi Bouzid", "sidi-bouzid", "سيدي بوزيد"),
    ("Siliana", "siliana", "سليانة"), ("Sousse", "sousse", "سوسة"), ("Tataouine", "tataouine", "تطاوين"),
    ("Tozeur", "tozeur", "توزر"), ("Tunis", "tunis", "تونس"), ("Zaghouan", "zaghouan", "زغوان"),
    ("Plusieurs gouvernorats", "plusieurs", "عدة ولايات"),
    ("National / non précisé", "national", "وطني / غير محدد"),
]
M_PAR_NOM = {m[0]: m for m in METIERS}
G_PAR_NOM = {g[0]: g for g in GOUVERNORATS}
TYPES_AR = {"travaux": "أشغال", "biens": "اقتناء مواد", "services": "خدمات", "etudes": "دراسات", "études": "دراسات"}
PROCEDURES_AR = [("ouvert", "طلب عروض مفتوح"), ("restreint", "طلب عروض مضيّق"), ("concours", "طلب عروض مع مناظرة"),
                 ("consultation", "استشارة"), ("négocié", "تفاوض مباشر"), ("negocie", "تفاوض مباشر")]

E = lambda t: html.escape(str(t or ""), quote=True)
ISO = lambda t: "⁦" + str(t) + "⁩"     # isole un nombre dans un texte arabe
ARABE = re.compile(r"[؀-ۿ]")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")



# § 38.6 (19/12/2026) : une chute qui DURE plus de CHUTE_ACCEPTEE_JOURS jours = nouvelle taille normale (jamais bloqué sur l'ancien
# total : la Douane d'Appels d'offres est restée 7 semaines sans rien de neuf). Date du début gardée dans <données>.chute.json.
CHUTE_ACCEPTEE_JOURS = 2


def chute_durable(donnees, jour):
    """True si la chute est vue depuis CHUTE_ACCEPTEE_JOURS jours ou plus (alors acceptée) ; sinon note son début et rend False."""
    f = donnees.replace(".json", ".chute.json")
    try:
        depuis = json.load(open(f, encoding="utf-8"))["depuis"]
        if (dt.date.fromisoformat(jour) - dt.date.fromisoformat(depuis)).days >= CHUTE_ACCEPTEE_JOURS:
            os.remove(f)
            return True
        return False
    except (OSError, ValueError, KeyError, TypeError):
        with open(f, "w", encoding="utf-8", newline="\n") as x:
            json.dump({"depuis": jour}, x)
        return False


def chute_finie(donnees):
    try:
        os.remove(donnees.replace(".json", ".chute.json"))
    except OSError:
        pass

def reglage(nom, motif):
    """Adresse lue dans robot/reglages.py ; "" si vide ou mal écrite (le site cache alors le bouton)."""
    v = str(getattr(reglages, nom, "") or "").strip()
    if v and not re.fullmatch(motif, v):
        print(f"  ! échec : réglage {nom} mal écrit ({v[:60]}) -> ignoré")
        return ""
    return v


def adresses():
    return {
        "telegram": reglage("TELEGRAM_CANAL_URL", r"https://t\.me/[A-Za-z0-9_]{4,64}"),
        "whatsapp": reglage("WHATSAPP_CANAL_URL", r"https://(www\.)?whatsapp\.com/channel/[A-Za-z0-9_-]{8,64}"),
        "formulaire": reglage("FORMULAIRE_PRIVES_URL", r"https://(forms\.gle/[A-Za-z0-9_-]{4,64}|docs\.google\.com/forms/[A-Za-z0-9_/=?&.-]{8,200})"),
        # nom d'utilisateur du robot Telegram des Alertes Pro (sans @), ex. AlertesAOTunisieBot
        "robot": reglage("TELEGRAM_ROBOT_ALERTES", r"@?[A-Za-z][A-Za-z0-9_]{1,28}[Bb][Oo][Tt]").lstrip("@"),
    }


def resume_trad(objet):
    """Paragraphe « ≈ résumé dans l'autre langue — traduction automatique approximative » (ou "")."""
    r = glossaire.resumer(objet)
    if not r:
        return ""
    if r["langue"] == "fr":
        return (f'<p class="trad" lang="fr" dir="ltr"><span class="trad-t">≈ {E(r["texte"])}</span> '
                f'<small>{L("traduction automatique approximative", "ترجمة آلية تقريبية")}</small></p>')
    return (f'<p class="trad" lang="ar" dir="rtl"><span class="trad-t">≈ {E(r["texte"])}</span> '
            f'<small>{L("traduction automatique approximative", "ترجمة آلية تقريبية")}</small></p>')


def dfr(d):
    return f"{d[8:10]}/{d[5:7]}/{d[0:4]}" if d else ""


def montant(n):
    return f"{n:,}".replace(",", " ") + " DT"


def numero(tid):
    m = re.search(r"(\d+)$", tid or "")
    return int(m.group(1)) if m else 0


def A(nom, fr, ar):
    """Attribut caché (aria-label, title, alt) dans LA langue de la page (28/11/2026, règle commune § 73 d'Ahmed : « une page = une
    seule langue, y compris les textes cachés ») : valeur française + data-ar-<nom> ; robot/langues.py met la valeur arabe dans la page
    arabe et retire data-ar-<nom> des deux pages. fr et ar = texte brut (sans balise)."""
    return f'{nom}="{E(fr)}" data-ar-{nom}="{E(ar)}"'


def TITRE_SVG(fr, ar):
    """<title> d'un dessin SVG (ne peut pas contenir de <span>) : un <title> par langue, l'autre retiré par robot/langues.py (§ 73)."""
    return f'<title data-l="fr">{E(fr)}</title><title data-l="ar">{E(ar)}</title>'


def L(fr, ar):
    """Texte bilingue (le bon s'affiche selon la langue de la page)."""
    return f'<span data-l="fr">{fr}</span><span data-l="ar">{ar}</span>'


# Textes COMMUNS du parcours d'achat (30/11/2026, Ahmed : « tous les sites ont la même chose ») : bouton de preuve, phrase « Sans capture… »,
# numéro de commande, filet, « Nouvelle commande », étapes du paiement… Ils ne s'écrivent JAMAIS ici : ils viennent du module commun
# (assets/pass-commun.js, bloc PARCOURS) et sont marqués data-pc (le module les réécrit aussi dans la page). Changer un texte = le module.
sys.path.insert(0, os.path.join(RACINE_SITE, "tools"))
import pass_commun_textes as PCT  # noqa: E402
PARCOURS = PCT.lire(os.path.join(RACINE_SITE, "assets", "pass-commun.js"))


def PC(cle):
    return PCT.marque(cle, ("fr", "ar"), PARCOURS)


# ------------------------------------------------------------ données
def charger(chemin):
    """Renvoie (dictionnaire, liste propre) ou (None, []) si le fichier est absent ou illisible."""
    try:
        with open(chemin, encoding="utf-8") as f:
            brut = json.load(f)
        aos = brut["appels_offres"]
    except (OSError, ValueError, KeyError, TypeError):
        return None, []
    if isinstance(aos, dict):
        aos = list(aos.values())
    if not isinstance(aos, list):
        return None, []
    return brut, nettoyer(aos)


def nettoyer(aos):
    """Garde les fiches valides, fusionne les doublons (même numéro), sécurise les champs."""
    propres = {}
    for a in aos:
        if not isinstance(a, dict):
            continue
        tid = str(a.get("numero") or "").strip()
        m = re.fullmatch(r"(?i)tender-(\d+)", tid)
        objet = str(a.get("objet") or "").strip()
        if not m or not objet:
            continue
        tid = "Tender-" + m.group(1)
        f = dict(a)
        f["numero"] = tid
        f["objet"] = re.sub(r"\s+", " ", objet)
        for k in ("date_publication", "date_limite"):
            v = str(f.get(k) or "")
            f[k] = v if DATE.match(v) else ""
        h = str(f.get("heure_limite") or "")
        f["heure_limite"] = h if re.fullmatch(r"\d{1,2}[:h]\d{2}", h) else ""
        c = f.get("cautionnement_total_dt")
        f["cautionnement_total_dt"] = c if isinstance(c, int) and 0 < c < 10**9 else None
        lien = str(f.get("lien") or "")
        if not lien.startswith(PREFIXE_FICHE) or any(x in lien for x in "\"'<> "):
            lien = f"{URL_HAICOP}/{tid}"     # lien officiel reconstruit, jamais un lien douteux
        f["lien"] = lien
        if f.get("metier") not in M_PAR_NOM:
            f["metier"] = "Autres"
        if f.get("gouvernorat") not in G_PAR_NOM:
            f["gouvernorat"] = "National / non précisé"
        ancien = propres.get(tid)
        if ancien is None or str(f.get("lu_le", "")) >= str(ancien.get("lu_le", "")):
            propres[tid] = f
    return list(propres.values())


def ouvertes(aos, jour):
    """Appels d'offres encore ouverts le jour donné (les expirés sont masqués)."""
    limite_sans_date = (dt.date.fromisoformat(jour) - dt.timedelta(days=JOURS_SANS_DATE)).isoformat()
    res = []
    for a in aos:
        if a["date_limite"]:
            if a["date_limite"] >= jour:
                res.append(a)
        elif a["date_publication"] and a["date_publication"] >= limite_sans_date:
            res.append(a)
    res.sort(key=lambda a: (a["date_limite"] or "9999", -numero(a["numero"])))
    return res


# ------------------------------------------------------------ morceaux de page
ICONE_LIEU = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>'
ICONE_LIEN = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'



# ------------------------------------------------------------ images (SVG faits maison)
# Icône de chaque métier (trait 24 × 24, même style que les badges) et sa couleur
ICONES_METIER = {
    "btp-genie-civil": ('<path d="M3 19h18"/><path d="M5 19v-2.5a7 7 0 0 1 14 0V19"/><path d="M10 10V6.5h4V10"/><path d="M12 10v3"/>', "#B7791F"),
    "electricite": ('<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>', "#C98A1B"),
    "informatique": ('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19.5h20"/><path d="M9 9.5l-2 1.5 2 1.5M15 9.5l2 1.5-2 1.5"/>', "#2F6FB3"),
    "fournitures-bureau": ('<path d="M5 20l1.2-4.4L16.5 5.3a2 2 0 0 1 2.9 2.9L9.1 18.6z"/><path d="M14.5 7.3l2.9 2.9"/><path d="M13 20h7"/>', "#6B5BB5"),
    "nettoyage-gardiennage": ('<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="M12 8.5l.9 2 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3z"/>', "#0E8A8A"),
    "alimentation": ('<path d="M7 3v7a2 2 0 0 0 4 0V3"/><path d="M9 3v18"/><path d="M17 21V3c-2.2 1.6-3 4.5-3 7.5 0 1.4.9 2.5 3 2.5"/>', "#2E8B57"),
    "medical": ('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>', "#C2412F"),
    "transport-vehicules": ('<path d="M2.5 6.5h11v9.5h-11z"/><path d="M13.5 10h4l3 3.2V16h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>', "#3D6A99"),
    "etudes-conseil": ('<path d="M9 3.5h6v3H9z"/><path d="M7 5H5v15.5h14V5h-2"/><path d="M9 16.5v-3M12 16.5v-6M15 16.5v-4"/>', "#8A6A2F"),
    "assurances": ('<path d="M3.5 12a8.5 8.5 0 0 1 17 0z"/><path d="M12 12v6.5a2 2 0 0 0 4 0"/><path d="M12 3.5V2"/>', "#7A4FA0"),
    "habillement": ('<path d="M8.5 3.5 3 6.5l2 4 2.5-1V20.5h9V9.5l2.5 1 2-4-5.5-3a3.5 3.5 0 0 1-7 0z"/>', "#B5527A"),
    "autres": ('<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>', "#5A6878"),
}
SPRITE = ('<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>'
          + "".join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v[0]}</symbol>' for k, v in ICONES_METIER.items())
          + "</defs></svg>")
STYLE_ICONES = "<style>" + "".join(f".ic-{k}{{--c:{v[1]}}}" for k, v in ICONES_METIER.items()) + "</style>"


def icone(slug, cls="ic-m"):
    return f'<span class="{cls} ic-{slug}" aria-hidden="true"><svg><use href="#i-{slug}"/></svg></span>'


# Contour simplifié de la Tunisie (longitude, latitude) et chef-lieu de chaque gouvernorat.
# Les gouvernorats du Grand Tunis sont un peu écartés pour rester lisibles (carte schématique).
CONTOUR_TN = [(8.62, 36.94), (9.0, 37.12), (9.2, 37.23), (9.6, 37.33), (9.87, 37.34), (10.05, 37.27), (10.25, 37.18),
              (10.17, 37.0), (10.25, 36.83), (10.33, 36.78), (10.5, 36.7), (10.8, 36.9), (11.0, 37.06), (11.1, 36.87),
              (10.95, 36.65), (10.75, 36.45), (10.58, 36.38), (10.5, 36.08), (10.64, 35.83), (10.83, 35.78), (10.88, 35.66),
              (11.07, 35.5), (11.12, 35.23), (10.95, 34.95), (10.77, 34.73), (10.5, 34.52), (10.07, 34.3), (10.1, 33.88),
              (10.45, 33.6), (10.75, 33.62), (11.12, 33.5), (11.25, 33.3), (11.56, 33.17), (11.48, 32.62), (11.0, 32.35),
              (10.7, 31.98), (10.3, 31.6), (10.15, 31.0), (9.55, 30.23), (9.3, 30.9), (9.05, 31.9), (8.35, 32.5),
              (7.85, 33.2), (7.5, 33.8), (7.75, 34.2), (8.25, 34.65), (8.4, 35.2), (8.3, 35.7), (8.4, 36.0), (8.42, 36.45),
              (8.2, 36.55)]
POSITIONS_TN = {
    "bizerte": (9.62, 37.1), "ariana": (10.08, 37.08), "tunis": (10.55, 36.98), "la-manouba": (9.72, 36.72),
    "ben-arous": (10.2, 36.6), "nabeul": (10.9, 36.62), "zaghouan": (10.0, 36.2), "beja": (9.08, 36.72),
    "jendouba": (8.72, 36.55), "le-kef": (8.75, 36.1), "siliana": (9.37, 35.95), "kairouan": (9.95, 35.62),
    "sousse": (10.42, 35.9), "monastir": (10.88, 35.62), "mahdia": (10.9, 35.22), "kasserine": (8.85, 35.2),
    "sidi-bouzid": (9.5, 35.0), "sfax": (10.45, 34.8), "gafsa": (8.75, 34.42), "tozeur": (8.13, 33.95),
    "kebili": (8.95, 33.55), "gabes": (9.85, 33.85), "medenine": (10.75, 33.3), "tataouine": (10.15, 32.55),
}


def _proj(lon, lat):
    import math
    return round((lon - 7.3) * 62 * math.cos(math.radians(34)), 1), round((37.5 - lat) * 62, 1)


def _contour():
    return "M" + " L".join(f"{x},{y}" for x, y in (_proj(*p) for p in CONTOUR_TN)) + "Z"


def carte_tunisie(comptes, racine, actif=""):
    """Carte schématique : une bulle par gouvernorat, taille selon le nombre d'appels d'offres ouverts ;
    `actif` = gouvernorat de la page (bulle dorée)."""
    dj = _proj(10.9, 33.8)
    bulles = []
    for nom, slug, ar in GOUVERNORATS:
        if slug not in POSITIONS_TN:
            continue
        x, y = _proj(*POSITIONS_TN[slug])
        n = comptes.get(slug, 0)
        r = round(min(18, 7.5 + 2.2 * n ** 0.5), 1) if n else 4.5
        if slug == actif:
            r = max(r, 11)
        bulles.append(
            f'<a href="{racine}gouvernorat/{slug}/" class="tn-b{" vide" if not n else ""}{" actif" if slug == actif else ""}" data-gouv="{slug}">'
            f'{TITRE_SVG(f"{nom} : {n}", f"{ar}: {n}")}<circle cx="{x}" cy="{y}" r="{r}"/>'
            + (f'<text x="{x}" y="{y}">{n}</text>' if n else "") + "</a>")
    return (f'<svg class="carte-tn" viewBox="0 0 232 462" role="img" {A("aria-label", "Carte de la Tunisie : appels d’offres ouverts par gouvernorat", "خريطة تونس: طلبات العروض المفتوحة حسب الولاية")}>'
            f'<path class="tn-terre" d="{_contour()}"/><ellipse class="tn-terre" cx="{dj[0]}" cy="{dj[1]}" rx="9" ry="6.5"/>'
            + "".join(bulles) + "</svg>")


def hero_carte(texte, comptes, racine, actif=""):
    """Bandeau : texte à gauche, carte de la Tunisie EN HAUT à droite (règle d'Ahmed du 08/10/2026 : même place sur tous
    les sites, comme les annuaires) ; sur téléphone, la carte passe sous le texte, avant la liste."""
    leg = (L("Appels d'offres ouverts par gouvernorat. Touchez une bulle.", "طلبات العروض المفتوحة حسب الولاية. المس دائرة.") if not actif
           else L("Autres gouvernorats : touchez la carte", "ولايات أخرى: المس الخريطة"))
    return (f'    <div class="hero-grille"><div class="hero-texte">\n{texte}\n    </div>'
            f'<figure class="hero-carte{" petite" if actif else ""}">{carte_tunisie(comptes, racine, actif)}<figcaption>{leg}</figcaption></figure></div>')


ILLUSTRATION = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 200" role="img" aria-label="Avis d’appel d’offres avec cachet des marchés publics et carte de la Tunisie">
<path d="{contour}" transform="translate(132 4) scale(.42)" fill="#fff" fill-opacity=".12" stroke="#fff" stroke-opacity=".4" stroke-width="2.5"/>
<g transform="translate(176 30)"><circle r="4.5" fill="#7CF0BE"/><circle r="10" fill="none" stroke="#7CF0BE" stroke-opacity=".55" stroke-width="2"/></g>
<g transform="translate(206 70)"><circle r="3.5" fill="#7CF0BE" fill-opacity=".8"/></g>
<!-- document administratif sérieux, SANS armoiries ni croissant/étoile (le site n'est pas officiel) -->
<g transform="rotate(-4 100 104)">
 <rect x="40" y="30" width="122" height="156" rx="4" fill="#0F2236" fill-opacity=".35" transform="translate(5 6)"/>
 <rect x="34" y="20" width="122" height="156" rx="4" fill="#FFFDF7"/>
 <rect x="34" y="20" width="122" height="8" fill="#C8102E"/><rect x="34" y="28" width="122" height="2.5" fill="#fff"/><rect x="34" y="30.5" width="122" height="1.6" fill="#C8102E"/>
 <text x="95" y="46" text-anchor="middle" font-family="Noto Kufi Arabic,Tahoma,Arial,sans-serif" font-size="9.5" font-weight="700" fill="#14273D">إعلان طلب عروض</text>
 <text x="95" y="59" text-anchor="middle" font-family="Georgia,Times New Roman,serif" font-size="7.3" font-weight="700" letter-spacing=".3" fill="#14273D">AVIS D'APPEL D'OFFRES</text>
 <rect x="62" y="64" width="66" height="1.2" fill="#14273D"/>
 <text x="44" y="77" font-family="Georgia,Times New Roman,serif" font-size="6.4" fill="#4A5B6E">N° 2026/  —  Procédure ouverte</text>
 <g fill="#C9D3DF">
  <rect x="44" y="84" width="102" height="3.4" rx="1.7"/><rect x="44" y="91" width="96" height="3.4" rx="1.7"/>
  <rect x="44" y="98" width="100" height="3.4" rx="1.7"/><rect x="44" y="105" width="88" height="3.4" rx="1.7"/>
  <rect x="44" y="112" width="98" height="3.4" rx="1.7"/><rect x="44" y="119" width="70" height="3.4" rx="1.7"/>
 </g>
 <rect x="44" y="128" width="54" height="15" rx="2" fill="#FBEAE7" stroke="#C8102E" stroke-width=".8"/>
 <text x="48" y="134" font-family="Arial,sans-serif" font-size="4.6" font-weight="700" fill="#C8102E">DATE LIMITE</text>
 <text x="48" y="140.5" font-family="Arial,sans-serif" font-size="5.6" font-weight="700" fill="#14273D">10/11 · 10:00</text>
 <rect x="44" y="160" width="40" height="1" fill="#8A97A6"/><text x="44" y="167" font-family="Arial,sans-serif" font-size="4.6" fill="#8A97A6">Signature</text>
 <!-- cachet à l'encre : bâtiment public générique -->
 <g transform="translate(124 146) rotate(-14)" opacity=".86">
  <circle r="21" fill="none" stroke="#1F4FA0" stroke-width="2"/><circle r="16" fill="none" stroke="#1F4FA0" stroke-width=".9"/>
  <path id="arc" d="M-18.5 0a18.5 18.5 0 1 1 37 0" fill="none"/>
  <text font-family="Arial,sans-serif" font-size="4.4" font-weight="700" fill="#1F4FA0" letter-spacing=".5"><textPath href="#arc" startOffset="50%" text-anchor="middle">MARCHÉS PUBLICS</textPath></text>
  <g fill="#1F4FA0"><path d="M-8 -2l8-5 8 5z"/><rect x="-7" y="-1" width="2" height="7"/><rect x="-3" y="-1" width="2" height="7"/><rect x="1" y="-1" width="2" height="7"/><rect x="5" y="-1" width="2" height="7"/><rect x="-9" y="6.5" width="18" height="2"/></g>
  <text y="14" text-anchor="middle" font-family="Arial,sans-serif" font-size="4" font-weight="700" fill="#1F4FA0">TUNISIE</text>
 </g>
</g>
<!-- stylo plume -->
<g transform="translate(176 108) rotate(38)">
 <rect x="-4.5" y="-46" width="9" height="56" rx="4.5" fill="#14273D"/><rect x="-4.5" y="-30" width="9" height="4" fill="#D9B44A"/>
 <path d="M-4.5 10h9l-4.5 16z" fill="#D9B44A"/><path d="M0 12v10" stroke="#14273D" stroke-width=".9"/>
</g>
</svg>
"""


# Vraies photos libres de droits (Wikimedia Commons). Pour CHAQUE photo : crédit + licence affichés sous la photo
# et dans « À propos », preuve de la licence dans « preuves conditions d'utilisation/<date>/photos/ » (hors dépôt).
# Bandeau de l'accueil = MOSAÏQUE de 4 vraies photos prises en Tunisie (tous les marchés publics, pas seulement le BTP),
# assemblée en une seule image (recadrées). Une entrée par photo : chacune est créditée.
# Deux mises en page des MÊMES 4 photos : 4 côte à côte (ordinateur) et 2 x 2 (téléphone), choisies dans style.css.
MOSAIQUE = "assets/photos/marches-publics-mosaique.jpg"
MOSAIQUE_MOBILE = "assets/photos/marches-publics-mosaique-carre.jpg"
PHOTOS = [{
    "fichier": MOSAIQUE, "tuile": "en haut à gauche",
    "sujet_fr": "Travaux et BTP : chantier de construction à Monastir", "sujet_ar": "أشغال وبناء: حضيرة في المنستير",
    "auteur": "Habib M'henni", "licence": "CC BY 4.0", "licence_url": "https://creativecommons.org/licenses/by/4.0/deed.fr",
    "source_url": "https://commons.wikimedia.org/wiki/File:Chantier_de_construction,_Monastir,_Tunisie_-_1.jpg",
    "preuve": "2026-10-05/photos",
}, {
    "fichier": MOSAIQUE, "tuile": "en haut à droite",
    "sujet_fr": "Informatique : ordinateur portable (atelier MedinaPedia, Tunis)", "sujet_ar": "إعلامية: حاسوب محمول (ورشة مدينة بيديا، تونس)",
    "auteur": "Touzrimounir", "licence": "CC BY-SA 4.0", "licence_url": "https://creativecommons.org/licenses/by-sa/4.0/deed.fr",
    "source_url": "https://commons.wikimedia.org/wiki/File:MedinaPedia_workshop_3.jpg",
    "preuve": "2026-10-05/photos",
}, {
    "fichier": MOSAIQUE, "tuile": "en bas à gauche",
    "sujet_fr": "Santé : chambre d'une clinique en Tunisie", "sujet_ar": "صحة: غرفة في مصحة بتونس",
    "auteur": "Habib M'henni", "licence": "CC BY-SA 3.0", "licence_url": "https://creativecommons.org/licenses/by-sa/3.0/deed.fr",
    "source_url": "https://commons.wikimedia.org/wiki/File:Chambre_clinique_priv%C3%A9e_en_Tunisie,_janvier_2014.jpg",
    "preuve": "2026-10-05/photos",
}, {
    "fichier": MOSAIQUE, "tuile": "en bas à droite",
    "sujet_fr": "Fournitures et transport : conteneurs au port de Radès", "sujet_ar": "توريدات ونقل: حاويات في ميناء رادس",
    "auteur": "M. Rais", "licence": "CC BY-SA 3.0", "licence_url": "https://creativecommons.org/licenses/by-sa/3.0/deed.fr",
    "source_url": "https://commons.wikimedia.org/wiki/File:Port_Rades_01.JPG",
    "preuve": "2026-10-05/photos",
}]


def credit_photos(photos):
    """Petit crédit sous le titre du bandeau : CHAQUE photo de la mosaïque (auteur -> page source, licence -> texte)."""
    morceaux = " · ".join(
        f'<a href="{E(ph["source_url"])}" target="_blank" rel="noopener">{E(ph["auteur"])}</a> '
        f'<a href="{E(ph["licence_url"])}" target="_blank" rel="noopener license">{E(ph["licence"])}</a>' for ph in photos)
    return (f'    <p class="credit-photo" data-photo="{E(MOSAIQUE)} {E(MOSAIQUE_MOBILE)}">{L("Photos", "صور")} '
            f'<bdi dir="ltr">(Wikimedia Commons) : {morceaux}</bdi></p>')


def ecrire_illustration(sortie):
    ecrire(sortie, "assets/illustration-accueil.svg", ILLUSTRATION.replace("{contour}", _contour()))


def type_ar(a):
    t = (a.get("type_commande") or "").split("/")[0].strip().lower()
    return TYPES_AR.get(t, "")


def procedure_ar(p):
    pl = (p or "").lower()
    for mot, ar in PROCEDURES_AR:
        if mot in pl:
            return ar
    return ""


def carte(a, racine, jour):
    m = M_PAR_NOM[a["metier"]]
    g = G_PAR_NOM[a["gouvernorat"]]
    lim = a["date_limite"]
    reste = (dt.date.fromisoformat(lim) - dt.date.fromisoformat(jour)).days if lim else None
    urgent = reste is not None and 0 <= reste < 7
    heure = a["heure_limite"]
    if lim:
        lim_fr = dfr(lim) + (f" · {heure}" if heure else "")
        lim_ar = ISO(dfr(lim) + (f" · {heure}" if heure else ""))
        reste_fr = "aujourd'hui !" if reste == 0 else "demain !" if reste == 1 else f"dans {reste} jours"
    else:
        lim_fr, lim_ar, reste_fr = "non indiquée", "غير مذكور", "voir la fiche"
    c = a["cautionnement_total_dt"]
    caution = L(montant(c), ISO(montant(c))) if c else L("non indiquée", "غير مذكور")
    objet = a["objet"]
    sens = 'dir="rtl" lang="ar"' if ARABE.search(objet) else 'dir="ltr" lang="fr"'
    infos_fr = [E(a.get("type_commande")), E(a.get("procedure"))]
    infos_ar = [type_ar(a) or E(a.get("type_commande")), procedure_ar(a.get("procedure")) or E(a.get("procedure"))]
    lots = str(a.get("nombre_lots") or "").strip()
    if lots.isdigit() and int(lots) > 1:
        infos_fr.append(f"{lots} lots")
        infos_ar.append(f"{ISO(lots)} أقساط")
    infos_fr.append(f"N° {E(a['numero'])}")
    infos_ar.append(f"عدد {ISO(E(a['numero']))}")
    infos_fr = " · ".join(x for x in infos_fr if x)
    infos_ar = " · ".join(x for x in infos_ar if x)
    return f"""<article class="ao{' urgent' if urgent else ''}" id="{E(a['numero'])}" data-num="{numero(a['numero'])}" data-metier="{m[1]}" data-gouv="{g[1]}" data-limite="{lim}" data-pub="{a['date_publication']}">
 <div class="ao-haut">{icone(m[1])}<a class="pastille" href="{racine}metier/{m[1]}/">{L(E(m[2]), m[3])}</a><a class="pastille gouv" href="{racine}gouvernorat/{g[1]}/">{ICONE_LIEU}{L(E(g[0]), g[2])}</a><span class="nouveau" hidden>{L("Nouveau", "جديد")}</span><span class="rappel" hidden></span></div>
 <h3 {sens}>{E(objet)}</h3>
 {resume_trad(objet)}
 <p class="acheteur">{E(a.get("acheteur") or "")}</p>
 <div class="ao-infos">
  <div class="limite"><span>{L("Date limite", "آخر أجل")}</span><b>{L(lim_fr, lim_ar)}</b><small class="reste">{reste_fr}</small></div>
  <div><span>{L("Caution provisoire", "الضمان الوقتي")}</span><b>{caution}</b></div>
 </div>
 <p class="ao-type">{L(infos_fr, infos_ar)}</p>
 <a class="officiel" href="{E(a['lien'])}" target="_blank" rel="noopener">{L("Voir la fiche officielle <small>(HAICOP)</small>", "البطاقة الرسمية <small>(الهيئة العليا)</small>")}{ICONE_LIEN}</a>
</article>"""


def options(liste, cle_slug, cle_fr, cle_ar, tous_fr, tous_ar, compte):
    o = [f'<option value="" data-fr="{tous_fr}" data-ar="{tous_ar}">{tous_fr} ({sum(compte.values())})</option>']
    for x in liste:
        o.append(f'<option value="{x[cle_slug]}" data-fr="{E(x[cle_fr])}" data-ar="{x[cle_ar]}">{E(x[cle_fr])} ({compte.get(x[cle_slug], 0)})</option>')
    return "\n".join(o)


def recherche_seule():
    """Champ de recherche seul (pages sans filtres métier/gouvernorat, ex. ventes aux enchères)."""
    return (f'<section class="carte filtres un"><div class="f-q"><label for="f-q">{L("Rechercher", "بحث")}</label>'
            '<input id="f-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Mot-clé, bureau des douanes, ville…" '
            'data-fr="Mot-clé, bureau des douanes, ville…" data-ar="كلمة، مكتب الديوانة، مدينة…"></div></section>')


def filtres(aos, avec_metier=True, avec_gouv=True):
    cm, cg = {}, {}
    for a in aos:
        cm[M_PAR_NOM[a["metier"]][1]] = cm.get(M_PAR_NOM[a["metier"]][1], 0) + 1
        cg[G_PAR_NOM[a["gouvernorat"]][1]] = cg.get(G_PAR_NOM[a["gouvernorat"]][1], 0) + 1
    blocs = [f'<div class="f-q"><label for="f-q">{L("Rechercher", "بحث")}</label>'
             '<input id="f-q" type="search" enterkeyhint="search" autocomplete="off" '
             'placeholder="Mot-clé, acheteur, n° Tender-…" data-fr="Mot-clé, acheteur, n° Tender-…" '
             'data-ar="كلمة، مشترٍ، رقم ⁦Tender-…⁩"></div>']
    if avec_metier:
        blocs.append(f'<div><label for="f-metier">{L("Métier", "الاختصاص")}</label><select id="f-metier">'
                     f'{options(METIERS, 1, 2, 3, "Tous les métiers", "كل الاختصاصات", cm)}</select></div>')
    if avec_gouv:
        blocs.append(f'<div><label for="f-gouv">{L("Gouvernorat", "الولاية")}</label><select id="f-gouv">'
                     f'{options(GOUVERNORATS, 1, 0, 2, "Toute la Tunisie", "كل الولايات", cg)}</select></div>')
    blocs.append(f'<div class="f-tri"><label for="f-tri">{L("Trier par", "الترتيب حسب")}</label><select id="f-tri">'
                 '<option value="limite" data-fr="Date limite la plus proche" data-ar="أقرب آخر أجل">Date limite la plus proche</option>'
                 '<option value="recent" data-fr="Plus récents d\'abord" data-ar="الأحدث أولاً">Plus récents d\'abord</option></select></div>')
    if not (avec_metier and avec_gouv):
        return f'<section class="carte filtres deux">{"".join(blocs)}</section>'
    return f'<section class="carte filtres">{"".join(blocs)}</section>'


def titre70(long, court):
    """SEO (08/11/2026) : Google coupe les titres vers 60-70 caractères -> version courte si la longue dépasse."""
    return long if len(long) <= 60 else court      # LANGUES.LIENS (10/12/2026) : titre français <= 60 (Bing)


# 19/11/2026 (Ahmed, CV.3 « accueils lourds ») : l'accueil écrivait ses 443 appels d'offres (833 Ko, 17 600 éléments : 9 s avant d'être
# utilisable sur un téléphone moyen). Une liste de plus de SEUIL_LISTE annonces n'a dans la page que les PREMIERES_LISTE dont la date
# limite est la plus proche ; les autres sont écrites entre les repères RESTE_DEBUT / RESTE_FIN, puis, APRÈS la séparation des langues
# (robot/langues.py : textes et liens déjà adaptés), retirées de chaque version et enregistrées dans « liste.json » à côté de la page
# (ar/<chemin>liste.json pour l'arabe). assets/app.js les charge au 1er geste. Chaque annonce garde sa fiche officielle et ses pages.
SEUIL_LISTE, PREMIERES_LISTE = 60, 30
RESTE_DEBUT, RESTE_FIN = "<!--reste-de-la-liste-->", "<!--fin-du-reste-->"


def separer_reste(page_html):
    """(page sans le reste, reste ou None) : le reste est enlevé de la page et rendu à part."""
    i = page_html.find(RESTE_DEBUT)
    if i < 0:
        return page_html, None
    j = page_html.index(RESTE_FIN, i)
    return page_html[:i] + page_html[j + len(RESTE_FIN):], page_html[i + len(RESTE_DEBUT):j].strip("\n")


def liste_html(aos, racine, jour, vide_fr, vide_ar, unite=None, cartes_html=None):
    """Liste filtrable. unite = (singulier FR, pluriel FR, arabe) pour le compteur (défaut : appels d'offres)."""
    n = len(aos)
    attrs = ""
    if cartes_html is None and n > SEUIL_LISTE:
        tries = sorted(aos, key=lambda a: (a["date_limite"] or "9999", -numero(a["numero"])))   # même ordre que la liste du robot
        tete, reste = tries[:PREMIERES_LISTE], tries[PREMIERES_LISTE:]
        cartes = ("\n".join(carte(a, racine, jour) for a in tete) + "\n" + RESTE_DEBUT + "\n"
                  + "\n".join(carte(a, racine, jour) for a in reste) + "\n" + RESTE_FIN)
        attrs = f' data-reste="liste.json?j={jour}" data-total="{n}" data-jour="{jour}"'
    else:
        cartes = cartes_html if cartes_html is not None else "\n".join(carte(a, racine, jour) for a in aos)
    # SEO (08/11/2026) : un h2 au-dessus des cartes (h3) : aucun niveau de titre sauté après le h1
    h2 = f'<h2 class="titre-section titre-liste">{L("La liste", "القائمة")}</h2>\n'
    if unite:
        u1, un, uar = unite
        return h2 + f"""<p class="compte" id="compte" aria-live="polite" data-un="{E(u1)}" data-pl="{E(un)}" data-ar="{E(uar)}"><span>{n} {E(u1 if n <= 1 else un)}</span></p>
<div class="liste" id="liste"{attrs}>
{cartes}
</div>
<button type="button" class="plus" id="plus" hidden>Afficher plus</button>
<p class="par-choix" id="par-choix" hidden><span>{L("Afficher par page :", "العدد في الصفحة:")}</span><button type="button" data-par="5" aria-pressed="true">5</button><button type="button" data-par="10" aria-pressed="false">10</button><button type="button" data-par="20" aria-pressed="false">20</button></p>
<p class="carte vide" id="vide"{' hidden' if aos else ''}>{L(vide_fr, vide_ar)}</p>"""
    return h2 + f"""<p class="compte" id="compte" aria-live="polite"><span>{n} appel{'s' if n > 1 else ''} d'offres ouvert{'s' if n > 1 else ''}</span></p>
<div class="liste" id="liste"{attrs}>
{cartes}
</div>
<button type="button" class="plus" id="plus" hidden>Afficher plus</button>
<p class="par-choix" id="par-choix" hidden><span>{L("Afficher par page :", "العدد في الصفحة:")}</span><button type="button" data-par="5" aria-pressed="true">5</button><button type="button" data-par="10" aria-pressed="false">10</button><button type="button" data-par="20" aria-pressed="false">20</button></p>
<p class="carte vide" id="vide"{' hidden' if aos else ''}>{L(vide_fr, vide_ar)}</p>"""


def grille(items, actuel, racine, dossier, comptes, ident, icones=False):
    liens = []
    for slug, fr, ar in items:
        n = comptes.get(slug, 0)
        cl = " ".join(x for x in ("zero" if not n else "", "ici" if slug == actuel else "") if x)
        liens.append(f'<a href="{racine}{dossier}/{slug}/"{f" class={chr(34)}{cl}{chr(34)}" if cl else ""}>{icone(slug, "ic-p") if icones else ""}<span>{L(E(fr), ar)}</span><span class="n">{n}</span></a>')
    return f'<div class="grille" id="{ident}">{"".join(liens)}</div>'


# (05-06/10/2026) Rangée de badges « Source officielle / Gratuit / Mis à jour » supprimée à la demande d'Ahmed :
# des cartes avec icône qui ressemblaient à des boutons mais ne faisaient rien. L'info est dans le texte d'intro.


# Sécurité (balises meta, GitHub Pages ne permet pas d'en-têtes) : scripts du site seulement, polices Google,
# formulaires envoyés seulement au site ou à Google Forms ; aucun cadre, aucun plugin.
# GoatCounter (statistiques de visite anonymes, sans cookies) : script gc.zgo.at, envoi vers le compteur.
COMPTEUR = "https://prix-eaux-tunisie.goatcounter.com"
# « Votre avis » (règle d'Ahmed du 05/10/2026 : sur chacun de ses sites) : envoi au clic vers Formspree (assets/avis.js)
FORMSPREE = "https://formspree.io"
EMAIL_API = "https://api-email.clicvia.com"   # e-mail automatique au client (A.17, 25/11/2026)
CSP = ("default-src 'self'; script-src 'self' https://gc.zgo.at; style-src 'self' 'unsafe-inline'; "
       f"font-src 'self'; img-src 'self' data: {COMPTEUR}; connect-src 'self' {COMPTEUR} {FORMSPREE} {EMAIL_API}; "
       f"form-action 'self' https://docs.google.com {FORMSPREE}; frame-src 'none'; object-src 'none'; base-uri 'self'")


# Section « Votre avis » de l'accueil (envoi par assets/avis.js, champs cachés site + page)
AVIS = """<section class="carte avis" id="avis" aria-labelledby="avis-titre">
  <h2 id="avis-titre"><span data-l="fr">Votre avis</span><span data-l="ar">رأيك يهمّنا</span></h2>
  <p class="avis-intro"><span data-l="fr">Une remarque, une erreur, une idée ? Écrivez-nous : chaque message est lu.</span><span data-l="ar">ملاحظة، خطأ، فكرة؟ اكتب لنا: كل رسالة تُقرأ.</span></p>
  <form id="avis-form" action="https://formspree.io/f/mwlpakqj" method="POST">
    <fieldset>
      <legend><span data-l="fr">Votre note (facultatif)</span><span data-l="ar">تقييمك (اختياري)</span></legend>
      <div class="avis-notes">
        <label><input type="radio" name="note" value="😀 Très bien"><span class="emoji" aria-hidden="true">😀</span><span class="avis-cache"><span data-l="fr">Très bien</span><span data-l="ar">ممتاز</span></span></label>
        <label><input type="radio" name="note" value="🙂 Bien"><span class="emoji" aria-hidden="true">🙂</span><span class="avis-cache"><span data-l="fr">Bien</span><span data-l="ar">جيد</span></span></label>
        <label><input type="radio" name="note" value="😐 Moyen"><span class="emoji" aria-hidden="true">😐</span><span class="avis-cache"><span data-l="fr">Moyen</span><span data-l="ar">متوسط</span></span></label>
        <label><input type="radio" name="note" value="🙁 Pas bien"><span class="emoji" aria-hidden="true">🙁</span><span class="avis-cache"><span data-l="fr">Pas bien</span><span data-l="ar">سيئ</span></span></label>
      </div>
    </fieldset>
    <label class="avis-etiquette" for="avis-message"><span data-l="fr">Votre message</span><span data-l="ar">رسالتك</span></label>
    <textarea id="avis-message" name="message" required maxlength="1000" rows="4" data-ph-fr="Ce qui vous plaît, ce qui manque, une erreur à corriger…" data-ph-ar="ما يعجبك، ما ينقص، خطأ يجب تصحيحه…"></textarea>
    <span class="avis-compte" id="avis-compte" aria-live="off">0 / 1000</span>
    <label class="avis-etiquette" for="avis-email"><span data-l="fr">Votre e-mail (obligatoire, pour vous répondre)</span><span data-l="ar">بريدك الإلكتروني (إجباري، للرد عليك)</span></label>
    <input type="email" id="avis-email" name="email" autocomplete="email" required maxlength="200" data-ph-fr="nom@example.com" data-ph-ar="nom@example.com">
    <input type="hidden" name="site" value="Alertes appels d&#39;offres Tunisie">
    <input type="hidden" name="page" value="">
    <input type="hidden" name="_subject" value="Avis — Alertes appels d&#39;offres Tunisie">
    <input type="text" name="_gotcha" class="avis-piege" tabindex="-1" autocomplete="off" aria-hidden="true">
    <div class="avis-actions">
      <button type="submit" class="avis-envoyer"><span data-l="fr">Envoyer</span><span data-l="ar">إرسال</span></button>
      <span id="avis-status" role="status" aria-live="polite"></span>
    </div>
    <p class="avis-mention"><span data-l="fr">Votre avis est envoyé au créateur du site. Rien n&#39;est envoyé sans clic sur « Envoyer ».</span><span data-l="ar">يُرسل رأيك إلى صاحب الموقع. لا يُرسل أي شيء دون الضغط على «إرسال».</span></p>
  </form>
</section>"""


def titre_seo(t, maxi=60):
    """SEO (08/11/2026, plan d'Ahmed pour tous les sites) : Google coupe les titres vers 60-70 caractères. Le suffixe « | Alertes appels
    d'offres » saute si le titre dépasse ; s'il dépasse encore, coupé à un séparateur ou au dernier mot entier.
    LANGUES.LIENS (10/12/2026) : titre français <= 60 caractères (Bing), jamais « … »."""
    if len(t) <= maxi:
        return t
    t = t.split(" | ")[0].strip()
    if len(t) <= maxi:
        return t
    for sep in (" : ", " — ", " (", " – "):
        i = t.rfind(sep, 0, maxi)
        if i >= 25:
            return t[:i].rstrip(" ,;:—-")
    return t[:maxi].rsplit(" ", 1)[0].rstrip(" ,;:—-(")


def desc_seo(d, maxi=155):
    """Description <= 155 caractères (LANGUES.LIENS 10/12/2026) : fin de la dernière phrase entière, sinon dernier mot entier."""
    if len(d) <= maxi:
        return d
    coupe = d[:maxi]
    i = coupe.rfind(". ")
    return coupe[:i + 1] if i >= 60 else coupe.rsplit(" ", 1)[0].rstrip(" ,;:—-(")


DESC_AR = {}      # description arabe propre à une page (chemin -> texte), lue par robot/langues.py pour la page ar/<chemin> (08/11/2026)


# ---- clicvia-ds (§ 91, lot 2 du 17/12/2026) : design system COMMUN de tous les sites Clicvia (outils communs/design-system/ de
# projets-ahmed, copié TEL QUEL dans assets/clicvia-ds/ par synchroniser.py, jamais modifié ici). Police hébergée dans le site
# (plus de Google Fonts : page + CSP font-src 'self'), module chargé AVANT style.css (même ?v=), <html class="ds">, pied signé Clicvia.
# Une page arabe précharge Noto Kufi Arabic au lieu de Figtree.
def tete_ds(racine, v, police="figtree-latin"):
    return (f'<!-- clicvia-ds (§ 91) : design system commun de tous les sites Clicvia, police hébergée dans le site -->\n'
            f'<link rel="preload" href="{racine}assets/clicvia-ds/fonts/{police}.woff2" as="font" type="font/woff2" crossorigin>\n'
            f'<script defer src="{racine}assets/clicvia-ds/theme.js?v={v}"></script>'   # § 100 : chargé en différé, donc placé avant
            f'<link rel="stylesheet" href="{racine}assets/clicvia-ds/clicvia-ds.css?v={v}">')


def brancher_ds(h):
    """Page DÉJÀ sur le disque (ancienne page jamais refaite) : même en-tête clicvia-ds que les pages du jour (idempotent)."""
    m = re.search(r'<link rel="stylesheet" href="([^"]*)assets/style\.css\?v=([0-9a-f]+)">', h)
    if not m:
        return h
    if "clicvia-ds.css" not in h:
        t = tete_ds(m.group(1), m.group(2), "noto-kufi-arabic" if re.search(r'<html lang="ar"', h) else "figtree-latin")
        h = h.replace(m.group(0), t + "\n" + m.group(0), 1)
    h = re.sub(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">(<link rel="preconnect" href="https://fonts\.gstatic\.com" crossorigin>)?\n?', "", h)
    h = re.sub(r'<link href="https://fonts\.googleapis\.com/css2[^"]*" rel="stylesheet">\n?', "", h)
    h = h.replace(" https://fonts.googleapis.com", "").replace(" https://fonts.gstatic.com", "")
    h = re.sub(r"<html ([^>]*)>", lambda x: x.group(0) if 'class="ds"' in x.group(1) else f'<html {x.group(1)} class="ds">', h, count=1)
    if 'name="color-scheme"' not in h:
        h = re.sub(r'<meta name="theme-color" content="(#[0-9A-Fa-f]{6})">',
                   lambda x: f'<meta name="color-scheme" content="light dark">\n<meta name="theme-color" content="{x.group(1)}" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0A111A" media="(prefers-color-scheme: dark)">', h, count=1)
    return h.replace('<footer id="pied">', '<footer id="pied" class="ds-pied">', 1)


def brancher_ds_disque(racine):
    """Toutes les pages du disque (anciennes pages comprises) : clicvia-ds. Renvoie le nombre de pages changées."""
    n = 0
    for dossier, sous, fichiers in os.walk(racine):
        sous[:] = [x for x in sous if x not in ("node_modules", ".git", "donnees", "tools", "robot")]
        for f in fichiers:
            if f.endswith(".html"):
                c = os.path.join(dossier, f)
                h0 = open(c, encoding="utf-8").read()
                h = brancher_ds(h0)
                if h != h0:
                    open(c, "w", encoding="utf-8", newline="\n").write(h)
                    n += 1
    return n

def page(chemin, racine, titre, description, hero, contenu, v, etat, jsonld="", classe_hero="", scripts=(), og_image="assets/og-image-v6.jpg", og_type="website",
         indexer=True):
    # § 97 (Ahmed, 20/12/2026) : haut de page léger -> crédit photo sorti du bandeau, en bas du contenu (petite ligne)
    _m = re.search(r'\s*<p class="credit-photo".*?</p>', hero, re.S)
    if _m:
        hero = hero.replace(_m.group(0), "")
        contenu = f"{contenu}\n{_m.group(0).strip()}"
    titre, description = titre_seo(titre), desc_seo(description)
    canon = URL_SITE + chemin
    desc_ar = DESC_AR.get(chemin)
    meta_ar = f'\n<meta name="description-ar" content="{E(desc_ar)}">' if desc_ar else ""
    return f"""<!doctype html>
<html lang="fr" dir="ltr" translate="no" data-racine="{racine}" class="ds">
<head>
<meta charset="utf-8">
<meta name="google" content="notranslate">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="{CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="robots" content="{'noai, noimageai' if indexer else 'noindex, follow, noai, noimageai'}">
<title>{E(titre)}</title>
<meta name="description" content="{E(description)}">{meta_ar}
<link rel="canonical" href="{canon}">
<link rel="icon" href="{racine}assets/logo.svg" type="image/svg+xml">
<link rel="icon" href="{racine}favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="{racine}assets/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Appels d'offres">
<link rel="manifest" href="{racine}manifest.webmanifest">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#24476B" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0A111A" media="(prefers-color-scheme: dark)">
<meta property="og:title" content="{E(titre.split(' | ')[0])}">
<meta property="og:description" content="{E(description)}">
<meta property="og:url" content="{canon}">
<meta property="og:image" content="{URL_SITE}{og_image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:type" content="{og_type}">
<meta property="og:locale" content="fr_FR"><meta property="og:locale:alternate" content="ar_AR">
<meta name="twitter:card" content="summary_large_image">
{tete_ds(racine, v)}
<link rel="stylesheet" href="{racine}assets/style.css?v={v}">
{STYLE_ICONES}
{jsonld}<script src="{racine}assets/page.js?v={v}"></script>
<script src="{racine}assets/moteur-commun.js?v={v}"></script>
<script src="{racine}assets/son.js?v={v}"></script>
<script src="{racine}assets/app.js?v={v}"></script>
<script src="{racine}assets/avis.js?v={v}"></script>
{"".join(f'<script src="{racine}assets/{s}?v={v}"></script>{chr(10)}' for s in scripts)}</head>
<body data-maj="{etat['maj']}" data-maj-texte="{etat['maj_texte']}" data-panne="{'1' if etat['panne'] else '0'}">
{SPRITE}
<header class="entete" id="entete"></header>
<section class="hero{classe_hero}">
  <div class="wrap">
{hero}
    <span class="maj">{L("Mis à jour le", "تحيين")}&nbsp;{ISO(etat['maj_texte']) if etat['maj_texte'] else '—'}</span>
  </div>
</section>
<main class="wrap chevauche">
<div class="alerte-panne{' on' if etat['panne'] else ''}" id="alerte-panne" role="status">{E(etat['message'])}</div>
{contenu}
</main>
<footer id="pied" class="ds-pied"><div class="wrap"><p>{L("Source : HAICOP (marchespublics.gov.tn) · © 2026 Alertes appels d'offres Tunisie — tous droits réservés.", "المصدر: الهيئة العليا للطلب العمومي HAICOP (marchespublics.gov.tn) · © 2026 طلبات العروض تونس — جميع الحقوق محفوظة.")}</p>
<p>{L('<a href="https://clicvia.com/confidentialite/" rel="noopener">Confidentialité</a> · <a href="https://clicvia.com/conditions/" rel="noopener">Conditions d&#39;utilisation</a>', '<a href="https://clicvia.com/ar/confidentialite/" rel="noopener">الخصوصية</a> · <a href="https://clicvia.com/ar/conditions/" rel="noopener">شروط الاستعمال</a>')}</p></div></footer>
<script data-goatcounter="{COMPTEUR}/count" async src="https://gc.zgo.at/count.js"></script>
</body>
</html>
"""


def fil(racine, fr, ar):
    return f'    <p class="fil"><a href="{racine}">{L("Accueil", "الرئيسية")}</a> › {L(fr, ar)}</p>'


# ------------------------------------------------------------ alertes, entreprises privées, enchères
ICONE_TELEGRAM = '<svg viewBox="0 0 24 24"><path d="M21 4.5 2.8 11.4c-.9.4-.9 1.6.1 1.9l4.5 1.4 1.7 5.3c.3.8 1.3 1 1.9.4l2.5-2.4 4.6 3.4c.7.5 1.7.1 1.9-.7L23 5.8c.2-1-.9-1.8-2-1.3z"/><path d="m8 14.6 9.5-6.6"/></svg>'
ICONE_MARTEAU = '<svg viewBox="0 0 24 24"><path d="m14 4 6 6M11.5 6.5l6 6M13 5l-6 6 3 3 6-6"/><path d="m8.5 12.5-6 6 2 2 6-6"/><path d="M13 21h8"/></svg>'


def bouton_alertes(adr):
    """Boutons « Recevoir les alertes » : rien du tout tant que l'adresse du canal n'est pas réglée."""
    b = []
    if adr["telegram"]:
        b.append(f'<a class="btn-alerte btn-telegram" href="{E(adr["telegram"])}" target="_blank" rel="noopener">{ICONE_TELEGRAM}'
                 f'{L("Recevoir les alertes sur Telegram", "تلقَّ التنبيهات على تيليغرام")}</a>')
    if adr["whatsapp"]:
        b.append(f'<a class="btn-alerte btn-whatsapp" href="{E(adr["whatsapp"])}" target="_blank" rel="noopener">'
                 f'{L("Recevoir les alertes sur WhatsApp", "تلقَّ التنبيهات على واتساب")}</a>')
    return f'<div class="alertes-btn">{"".join(b)}</div>' if b else ""


M_PAR_SLUG = {m[1]: m for m in METIERS}
G_PAR_SLUG = {g[1]: g for g in GOUVERNORATS}


def charger_prives(chemin, jour):
    """Appels d'offres publiés par les entreprises (donnees/prives.json, écrit par prives.py), encore ouverts."""
    try:
        with open(chemin, encoding="utf-8") as f:
            pub = json.load(f).get("publies") or []
    except (OSError, ValueError, AttributeError):
        return []
    res = []
    for p in pub if isinstance(pub, list) else []:
        if not isinstance(p, dict):
            continue
        pid = str(p.get("id") or "")
        lim = str(p.get("date_limite") or "")
        if not re.fullmatch(r"Prive-[0-9a-f]{10}", pid) or not DATE.match(lim) or lim < jour:
            continue
        if p.get("metier") not in M_PAR_SLUG or p.get("gouvernorat") not in G_PAR_SLUG:
            continue
        if not str(p.get("objet") or "").strip() or not str(p.get("entreprise") or "").strip():
            continue
        res.append(p)
    res.sort(key=lambda p: (p["date_limite"], p["id"]))
    return res


def carte_prive(p, racine):
    m, g = M_PAR_SLUG[p["metier"]], G_PAR_SLUG[p["gouvernorat"]]
    objet = str(p["objet"])
    sens = 'dir="rtl" lang="ar"' if ARABE.search(objet) else 'dir="ltr" lang="fr"'
    desc = str(p.get("description") or "")
    if len(desc) > 300:
        desc = desc[:297].rsplit(" ", 1)[0] + "…"
    pub = str(p.get("recu_le") or "")[:10]
    return f"""<article class="ao prive" id="{E(p['id'])}" data-num="0" data-metier="{m[1]}" data-gouv="{g[1]}" data-limite="{p['date_limite']}" data-pub="{pub if DATE.match(pub) else ''}">
 <div class="ao-haut">{icone(m[1])}<a class="pastille" href="{racine}metier/{m[1]}/">{L(E(m[2]), m[3])}</a><a class="pastille gouv" href="{racine}gouvernorat/{g[1]}/">{ICONE_LIEU}{L(E(g[0]), g[2])}</a><span class="badge-prive">{L("Entreprise privée", "مؤسسة خاصة")}</span><span class="rappel" hidden></span></div>
 <h3 {sens}>{E(objet)}</h3>
 {resume_trad(objet)}
 <p class="acheteur">{E(p['entreprise'])}</p>
 {f'<p class="desc">{E(desc)}</p>' if desc else ''}
 <div class="ao-infos">
  <div class="limite"><span>{L("Date limite", "آخر أجل")}</span><b>{L(dfr(p['date_limite']), ISO(dfr(p['date_limite'])))}</b><small class="reste"></small></div>
  <div><span>{L("Contact", "الاتصال")}</span><b class="contact">{E(p.get('contact'))}</b></div>
 </div>
 <p class="non-verifie">{L("Publié par l'entreprise — non vérifié par HAICOP", "نشرته المؤسسة — لم تتحقق منه الهيئة العليا للطلب العمومي")}</p>
</article>"""


def section_prives(prives, racine):
    cartes = "\n".join(carte_prive(p, racine) for p in prives)
    return f"""<section class="bloc-prives" id="prives"{'' if prives else ' hidden'}>
<h2 class="titre-section">{L("Appels d'offres d'entreprises privées", "طلبات عروض المؤسسات الخاصة")}</h2>
<p class="sous-titre">{L("Publiés gratuitement par les entreprises elles-mêmes, contrôlés automatiquement mais <b>non vérifiés par HAICOP</b>.", "نشرتها المؤسسات نفسها مجانًا، مع مراقبة آلية، لكن <b>لم تتحقق منها الهيئة العليا للطلب العمومي</b>.")}
 <a href="{racine}publier/">{L("Publier le vôtre", "انشر طلبك")}</a></p>
<div class="liste" id="liste-prives">
{cartes}
</div>
</section>"""


def charger_encheres(chemin, jour):
    """Ventes aux enchères de la Douane (donnees/encheres.json, écrit par lire_douane.py) -> (ventes ouvertes, état)."""
    try:
        with open(chemin, encoding="utf-8") as f:
            brut = json.load(f)
        ventes = brut.get("ventes") or {}
    except (OSError, ValueError, AttributeError):
        brut, ventes = {}, {}
    if isinstance(ventes, dict):
        ventes = list(ventes.values())
    res = []
    for v in ventes if isinstance(ventes, list) else []:
        if not isinstance(v, dict):
            continue
        lim = str(v.get("date_limite") or "")
        if not re.fullmatch(r"Vente-[0-9a-f]{10}", str(v.get("id") or "")) or not DATE.match(lim) or lim < jour:
            continue
        if not str(v.get("objet") or "").strip():
            continue
        lien = str(v.get("lien_avis") or "")
        if not lien.startswith(lire_douane_prefixe()) or any(x in lien for x in "\"'<> "):
            lien = URL_DOUANE
        cahier = str(v.get("lien_cahier") or "")
        if not cahier.startswith(lire_douane_prefixe()) or any(x in cahier for x in "\"'<> "):
            cahier = ""
        res.append(dict(v, lien_avis=lien, lien_cahier=cahier,
                        gouvernorat=v.get("gouvernorat") if v.get("gouvernorat") in G_PAR_NOM else "National / non précisé"))
    res.sort(key=lambda v: (v["date_limite"], str(v.get("heure") or ""), v["id"]))
    statut = (brut.get("statut_source") or {}) if isinstance(brut, dict) else {}
    maj = str(brut.get("derniere_lecture_reussie") or "") if isinstance(brut, dict) else ""
    if not re.match(r"^\d{4}-\d{2}-\d{2}", maj):
        maj = ""
    age = (dt.date.fromisoformat(jour) - dt.date.fromisoformat(maj[:10])).days if maj else None
    panne = age is None or age >= AGE_AVERTISSEMENT
    if statut.get("etat") == "panne" or panne:
        print(f"  ! échec : ventes aux enchères (Douane) — {statut.get('raison') or 'lecture ancienne ou absente'}"
              f" (dernière lecture réussie : {maj or 'jamais'})")
    maj_texte = (dfr(maj[:10]) + (" " + maj[11:16] if len(maj) >= 16 else "")) if maj else ""
    message = (f"⚠️ La page officielle de la Douane n'a pas pu être lue depuis le {dfr(maj[:10])} : la liste peut être incomplète."
               if maj else "⚠️ Ventes aux enchères pas encore lues : consultez le portail de la Douane.") if panne else ""
    return res, {"maj": maj, "maj_texte": maj_texte, "panne": panne, "message": message}


URL_DOUANE = "https://www.douane.gov.tn/ventes-aux-encheres-publiques/"


def lire_douane_prefixe():
    return "https://www.douane.gov.tn/"


def carte_enchere(v, racine):
    g = G_PAR_NOM[v["gouvernorat"]]
    objet = str(v["objet"])
    sens = 'dir="rtl" lang="ar"' if ARABE.search(objet) else 'dir="ltr" lang="fr"'
    heure = str(v.get("heure") or "")
    heure = heure if re.fullmatch(r"\d{1,2}[:h]\d{2}", heure) else ""
    lim = dfr(v["date_limite"]) + (f" · {heure}" if heure else "")
    pub = str(v.get("date_publication") or "")
    pub = pub if DATE.match(pub) else ""
    cahier = (f'<a class="cahier" href="{E(v["lien_cahier"])}" target="_blank" rel="noopener">{L("Cahier des charges (PDF)", "كراس الشروط")}</a>'
              if v.get("lien_cahier") else "")
    return f"""<article class="ao enchere" id="{E(v['id'])}" data-num="0" data-metier="" data-gouv="{g[1]}" data-limite="{v['date_limite']}" data-pub="{pub}">
 <div class="ao-haut"><span class="ic-m ic-enchere" aria-hidden="true">{ICONE_MARTEAU}</span><a class="pastille gouv" href="{racine}gouvernorat/{g[1]}/">{ICONE_LIEU}{L(E(g[0]), g[2])}</a><span class="nouveau" hidden>{L("Nouveau", "جديد")}</span><span class="rappel" hidden></span></div>
 <h3 {sens}>{E(objet)}</h3>
 {resume_trad(objet)}
 <p class="acheteur">{E(v.get('bureau') or '')}</p>
 <div class="ao-infos">
  <div class="limite"><span>{L("Échéance", "آخر أجل")}</span><b>{L(lim, ISO(lim))}</b><small class="reste"></small></div>
  <div><span>{L("Publié le", "تاريخ النشر")}</span><b>{L(dfr(pub) or "—", ISO(dfr(pub)) if pub else "—")}</b></div>
 </div>
 <a class="officiel" href="{E(v['lien_avis'])}" target="_blank" rel="noopener">{L("Avis officiel <small>(PDF, Douane)</small>", "الإعلان الرسمي <small>(الديوانة)</small>")}{ICONE_LIEN}</a>
 {cahier}
</article>"""


# ------------------------------------------------------------ Alertes Pro (abonnement payant, accord d'Ahmed du 06/10/2026)
# La CONSULTATION du site reste gratuite. Payant : alertes personnalisées (métiers + gouvernorats) chaque matin sur Telegram.
# Les abonnés (données personnelles) sont dans le dépôt PRIVÉ Ah6259/appels-offres-abonnes, jamais ici.
ABO = {
    "prix_mois": 25, "prix_an": 199, "rappel_jours": 3,     # plus d'essai gratuit depuis le 20/10/2026 (décision d'Ahmed)
    "numero": "24 321 390",                         # D17, izi, Flouci, Wafacash
    "whatsapp": "21624321390",                      # preuve de paiement
    "paiements": ["D17", "izi", "Flouci", "Wafacash"],
    "formspree": "https://formspree.io/f/mwlpakqj",
}
# Bouton « J'ai payé : envoyer la capture du reçu » et phrase « Sans capture… » : textes communs (PC) ; le message WhatsApp (prix, code, formule,
# nom de l'entreprise) est écrit par le module commun (assets/pass-commun.js) : le lien de la page n'a pas de texte écrit à la main.
BOUTON_PREUVE = PC("boutonPreuve")
SANS_CAPTURE = PC("sansCaptureAlertes")
ICONE_CLOCHE = '<svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.8 1.8H4.2z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>'
ICONE_WA = '<svg viewBox="0 0 24 24"><path d="M4 20l1.3-4A8 8 0 1 1 8.4 19z"/><path d="M9 8.6c0 3.4 2.9 6.4 6.4 6.4l1-1.4-2-1-1 .9c-1-.4-2.1-1.5-2.5-2.5l.9-1-1-2z"/></svg>'


def prix_abo():
    m, a = ABO["prix_mois"], ABO["prix_an"]
    return L(f"{m} DT / mois <small>ou {a} DT / an</small>",
             f"{ISO(m)} دينار / شهر <small>أو {ISO(a)} دينار / سنة</small>")


def lien_preuve(ident="abo-preuve"):
    url = f"https://wa.me/{ABO['whatsapp']}"
    return (f'<a class="btn-wa" id="{ident}" href="{E(url)}" target="_blank" rel="noopener">{ICONE_WA}'
            + BOUTON_PREUVE + '</a><p class="petit sans-capture">' + SANS_CAPTURE + "</p>")


# Étape de paiement COMMUNE (30/11/2026, règle § 74) : D17, izi, Flouci, Wafacash, « ? », cases jaunes… écrite par etape_paiement du module
# commun (assets/pass-commun.js, bloc PAIEMENT) : jamais ici. Seuls le montant et le motif « avant commande » sont propres au site.
PAIEMENT = PCT.lire_paiement(os.path.join(RACINE_SITE, "assets", "pass-commun.js"))


def liste_paiements(avec_code=False):
    """Étape de paiement commune (module). avec_code : page d'une commande (le motif = le code, rempli par le module dans data-code)."""
    motif = None if avec_code else L('votre code personnel (donné à l’inscription)', 'رمزك الشخصي (يُعطى عند التسجيل)')
    return PCT.etape_paiement(PARCOURS, PAIEMENT, ("fr", "ar"), "../", prix_abo(), motif)

# Parcours commun des Pass (règle commune § 70, 25/11/2026) : textes de la page « Dernière étape » et du bandeau « commande en attente »
PHRASE_CODE = PC("phraseCode")
# « reçu aussi par e-mail » : attribut hidden + data-email-auto dans la page ; montrée par le module commun quand emailAuto: true (assets/pass-reglages.js)
# (e-mail automatique EN SERVICE depuis le 25/11/2026, A.17)
PHRASE_EMAIL = PC("phraseEmail")
FILET = PC("filet")


def bandeau_attente(robot):
    """Bandeau « Votre commande en attente » (caché ; montré par le module commun assets/pass-commun.js si le téléphone garde une commande)."""
    tg = (f'<p>{L("Pas encore touché <b>DÉMARRER</b> dans Telegram ? Le bouton ci-dessous ouvre notre robot avec vos choix.", "لم تلمس <b>ابدأ</b> في تيليغرام بعد؟ الزر أسفله يفتح برنامجنا باختياراتك.")}</p>\n'
          f'    <a class="btn-tg-essai" id="abo-attente-tg" data-tg href="https://t.me/{E(robot)}" target="_blank" rel="noopener">{L("Ouvrir Telegram", "افتح تيليغرام")}</a>') if robot else ""
    return f"""<div class="abo-attente" id="abo-attente" hidden>
    <p class="attente-titre"><b>{L("Votre commande en attente :", "طلبك في الانتظار:")}</b> {L("code", "الرمز")} <b class="abo-code" data-code dir="ltr"></b> — <span data-formule></span></p>
    <p class="petit">{PHRASE_CODE}</p>
    {liste_paiements(avec_code=True)}
    {lien_preuve("abo-preuve-attente")}
    <p class="petit filet">{FILET}</p>
    {tg}
    <button type="button" class="btn-clair abo-nouvelle" id="abo-nouvelle">{PC("nouvelleCommande")}</button>
  </div>"""


def bouton_essai_tg(robot):
    """Bouton « Ouvrir Telegram » après l'inscription (règle commune § 15) ; robot non réglé -> ancien texte."""
    if not robot:
        return f'<p id="abo-telegram">{texte_telegram("")}</p>'
    return f'''<a class="btn-tg-essai" id="abo-ouvrir-tg" data-tg href="https://t.me/{E(robot)}" target="_blank" rel="noopener">{L("Ouvrir Telegram", "افتح تيليغرام")}</a>'''


def texte_telegram(robot):
    """Instructions Telegram après l'inscription (le code est donné par Ahmed à l'activation)."""
    if robot:
        lien = f'<a href="https://t.me/{E(robot)}" target="_blank" rel="noopener"><bdi dir="ltr">@{E(robot)}</bdi></a>'
        return L(f"Ouvrez notre robot {lien} dans Telegram et envoyez <b>/start</b> suivi de votre code "
                 "(exemple : <code>/start AB12CD</code>). Le code vous est donné à l'activation.",
                 f"افتح برنامجنا {lien} في تيليغرام وأرسل <b><bdi dir=\"ltr\">/start</bdi></b> متبوعًا برمزك "
                 "(مثال: <code dir=\"ltr\">/start AB12CD</code>). يُعطى لك الرمز عند التفعيل.")
    return L("Le lien Telegram vous est envoyé à l'activation, avec votre code personnel : il suffira d'ouvrir notre robot "
             "et d'envoyer <b>/start</b> suivi de votre code.",
             "يُرسل إليك رابط تيليغرام عند التفعيل مع رمزك الشخصي: يكفي أن تفتح برنامجنا وترسل "
             "<b><bdi dir=\"ltr\">/start</bdi></b> متبوعًا برمزك.")


def bouton_pro_accueil(racine=""):
    """Gros bouton doré en haut de l'accueil -> page abonnement/."""
    titre = L("Alertes Pro : vos appels d'offres chaque matin sur Telegram", "تنبيهات Pro: طلبات عروضك كل صباح على تيليغرام")
    sous = L(f"Seulement vos métiers et vos gouvernorats · {ABO['prix_mois']} DT / mois",
             f"اختصاصاتك وولاياتك فقط · {ISO(ABO['prix_mois'])} دينار / شهر")
    return (f'    <a class="btn-pro-grand" id="btn-pro-accueil" href="{racine}abonnement/" data-clic="abonnement-accueil">{ICONE_CLOCHE}'
            f'<span>{titre}<small>{sous}</small></span></a>')


def _adresse_abo(metier=None, gouv=None):
    """Adresse de la page abonnement/ avec les choix déjà cochés (25/11/2026, demande d'Ahmed) : seules les vraies clés passent
    (« national » et « plusieurs » ne sont pas des cases : ces appels d'offres sont toujours compris dans les Alertes Pro)."""
    q = []
    if metier in M_PAR_SLUG:
        q.append(f"metier={metier}")
    if gouv in G_PAR_SLUG and gouv not in ("plusieurs", "national"):
        q.append(f"gouv={gouv}")
    return "abonnement/" + ("?" + "&".join(q) if q else "") + "#inscription"


def encadre_abo(texte_fr, texte_ar, adresse, clic, racine="../../"):
    """Encadré « 🔔 … » au-dessus de la liste des pages métier et gouvernorat (25/11/2026, décision d'Ahmed : amener vers la page
    d'achat, PAS de gratuité). Vrai lien (bouton doré) vers abonnement/ où les choix sont déjà cochés (assets/pass-reglages.js) ;
    le clic est compté dans GoatCounter par assets/page.js (attribut data-clic)."""
    # prix jamais coupé au téléphone (25/11/2026) : espaces insécables entre nombre, unité et « / mois », « / an » (FR et AR)
    prix = L(f"Alertes Pro sur Telegram\u00a0: {ABO['prix_mois']}\u00a0DT\u00a0/\u00a0mois ou {ABO['prix_an']}\u00a0DT\u00a0/\u00a0an.",
             f"تنبيهات Pro على تيليغرام: {ISO(ABO['prix_mois'])}\u00a0دينار\u00a0/\u00a0شهر أو {ISO(ABO['prix_an'])}\u00a0دينار\u00a0/\u00a0سنة.")
    return (f'<!--encadre-abo--><section class="carte encadre-abo" id="encadre-abo">'
            f'<p class="encadre-texte"><span class="cloche-vibre" aria-hidden="true">🔔</span> {L(texte_fr, texte_ar)}</p>'
            f'<a class="btn-pro" id="encadre-btn" href="{racine}{E(adresse)}" data-clic="{clic}">{L("Recevoir ces alertes", "تلقَّ هذه التنبيهات")}</a>'
            f'<p class="encadre-prix">{prix}</p></section><!--/encadre-abo-->')


def encadre_metier(slug, fr, ar, n):
    """Page d'un métier : « <N> appels d'offres « métier » ouverts » (N = le nombre de la liste de la page)."""
    suite_fr, suite_ar = "Recevez les prochains chaque matin sur Telegram.", "تلقَّ الطلبات القادمة كل صباح على تيليغرام."
    if n:
        t_fr = f"{n} appel{'s' if n > 1 else ''} d'offres «\u00a0{E(fr)}\u00a0» ouvert{'s' if n > 1 else ''}. {suite_fr}"
        t_ar = f"{ISO(n)} طلب عروض «{ar}» مفتوح. {suite_ar}"
    else:
        t_fr = f"Aucun appel d'offres «\u00a0{E(fr)}\u00a0» ouvert aujourd'hui. {suite_fr}"
        t_ar = f"لا يوجد اليوم طلب عروض «{ar}» مفتوح. {suite_ar}"
    return encadre_abo(t_fr, t_ar, _adresse_abo(metier=slug), "abonnement-metier")


def encadre_gouv(slug, nom, ar, n):
    """Page d'un gouvernorat : « <N> appels d'offres ouverts à <gouvernorat> » (N = le nombre de la liste de la page)."""
    pl = "s" if n > 1 else ""
    suite_fr, suite_ar = "Recevez les prochains chaque matin sur Telegram", "تلقَّ الطلبات القادمة كل صباح على تيليغرام"
    if slug in ("plusieurs", "national"):
        lieu_fr, lieu_ar = f"«\u00a0{E(nom.lower())}\u00a0»", f"«{ar}»"
        plus_fr = " (toujours compris dans les Alertes Pro, quel que soit votre gouvernorat)."
        plus_ar = " (مضمّنة دائمًا في تنبيهات Pro، مهما كانت ولايتك)."
    else:
        lieu_fr, lieu_ar = f"à {E(nom)}", f"في ولاية {ar}"
        plus_fr, plus_ar = ".", "."
    if n:
        t_fr = f"{n} appel{pl} d'offres ouvert{pl} {lieu_fr}. {suite_fr}{plus_fr}"
        t_ar = f"{ISO(n)} طلب عروض مفتوح {lieu_ar}. {suite_ar}{plus_ar}"
    else:
        t_fr = f"Aucun appel d'offres ouvert {lieu_fr} aujourd'hui. {suite_fr}{plus_fr}"
        t_ar = f"لا يوجد اليوم طلب عروض مفتوح {lieu_ar}. {suite_ar}{plus_ar}"
    return encadre_abo(t_fr, t_ar, _adresse_abo(gouv=slug), "abonnement-gouvernorat")


# FREINS a (10/12/2026, « freins a b », oui d'Ahmed) : alertes aussi par E-MAIL (au choix : Telegram, e-mail ou les deux). Envoi par le robot
# du dépôt privé appels-offres-abonnes + Worker email-clients (Resend). Tant qu'Ahmed n'a pas dit « oui » après l'essai (interrupteur
# ALERTES_EMAIL.clients du Worker fermé), le choix reste CACHÉ : rien n'est écrit dans la page. True = le choix « Recevoir mes alertes par »
# apparaît dans le formulaire (champ « canal »), à ouvrir EN MÊME TEMPS que l'interrupteur du Worker.
# Petits logos du titre de la page des alertes (règle § 104, 30/12/2026), dessinés ici (aucun fichier, aucun texte caché).
ICO_TG = ('<svg class="ta-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="12" fill="#229ED9"/>'
          '<path fill="#fff" d="M5.4 11.6l11.6-4.5c.5-.2 1 .1.8.9l-2 9.3c-.1.6-.5.8-1 .5l-3-2.2-1.5 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5c.2-.2 0-.3-.3-.1l-6.9 4.3-3-.9c-.6-.2-.6-.6.1-.9z"/></svg>')
ICO_MAIL = ('<svg class="ta-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="1" y="4" width="22" height="16" rx="3" fill="#EA4335"/>'
            '<path d="M3 7l9 6.5L21 7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>')


ALERTES_EMAIL = True   # OUVERT le 10/12/2026 (« alertes e-mail oui » d'Ahmed)


def choix_canal():
    """Champ « Recevoir mes alertes par : Telegram / E-mail / Les deux » (seulement quand ALERTES_EMAIL est ouvert)."""
    if not ALERTES_EMAIL:
        return ""
    return f"""<fieldset class="abo-choix" id="abo-canal">
      <legend>{L("Recevoir mes alertes par", "استقبال تنبيهاتي عبر")}</legend>
      <div class="cases">
      <label class="case"><input type="radio" name="canal" value="telegram" checked> <span>Telegram</span></label>
      <label class="case"><input type="radio" name="canal" value="email"> <span>{L("E-mail", "البريد الإلكتروني")}</span></label>
      <label class="case"><input type="radio" name="canal" value="les-deux"> <span>{L("Les deux", "الاثنان")}</span></label>
      </div>
    </fieldset>"""


def exemples_alertes(vis, jour):
    """FREINS b (10/12/2026, « freins a b », oui d'Ahmed) : avant de payer, le visiteur voit 3 alertes d'exemple du jour = les 3 derniers
    appels d'offres réellement publiés, écrits comme ils arrivent dans Telegram ou par e-mail. Aperçu du FORMAT, pas un service offert
    (§ 71 : aucune gratuité, les vraies alertes ne contiennent que les choix de l'abonné). Refait à chaque construction (chaque jour) ;
    léger (§ 60 : texte seulement) ; couleurs du thème en clair et en sombre (§ 65) ; partie repliée (§ 66) ; dans l'offre, avant « Je m'inscris »."""
    xs = sorted((a for a in vis if a.get("date_publication")), key=lambda a: (a["date_publication"], a["numero"]), reverse=True)[:3]
    if not xs:
        return ""
    jour = max(a["date_publication"] for a in xs)          # date de la dernière publication : la page ne change que s'il y a du nouveau
    items = []
    for a in xs:
        m, g = M_PAR_NOM[a["metier"]], G_PAR_NOM[a["gouvernorat"]]
        lim = a.get("date_limite") or ""
        sens = 'dir="rtl" lang="ar"' if ARABE.search(a["objet"]) else 'dir="ltr" lang="fr"'
        acheteur = E(a.get("acheteur") or "")
        items.append(f"""<li><b {sens}>{E(a['objet'][:160])}</b>{(" — <span>" + acheteur + "</span>") if acheteur else ""}
      <small>{L(E(g[0]) + " · limite " + (dfr(lim)[:5] if lim else "voir la fiche"), g[2] + " · آخر أجل " + (ISO(dfr(lim)[:5]) if lim else "انظر البطاقة"))} · <a href="../metier/{m[1]}/#{E(a['numero'])}">{L("Voir sur le site", "عرض في الموقع")}</a></small></li>""")
    n = len(xs)
    return f"""<details class="comment-pli exemples-alertes masque-si-paiement" id="exemples"><summary><b class="exemples-titre">{L("Voir un exemple : les alertes du jour", "شاهد مثالًا: تنبيهات اليوم")}</b><span class="comment-n">{L(f"{n} alertes", f"{ISO(n)} تنبيهات")}</span></summary>
  <p class="petit">{L(f"Les {n} derniers appels d'offres publiés, écrits comme vous les recevez chaque matin (mis à jour le {dfr(jour)}). Vos alertes ne contiennent que VOS métiers et VOS gouvernorats.",
                     f"آخر {ISO(n)} طلبات عروض منشورة، مكتوبة كما تصلك كل صباح (تحديث {ISO(dfr(jour))}). تنبيهاتك لا تحتوي إلا على اختصاصاتك وولاياتك.")}</p>
  <div class="msg-alerte">
    <p class="msg-titre"><b>{L(f"Vos nouveaux appels d'offres — {dfr(jour)} ({n})", f"طلبات العروض الجديدة — {ISO(dfr(jour))} ({ISO(n)})")}</b></p>
    <ul>{"".join(items)}</ul>
    <p class="msg-pied">{L("Source : HAICOP. Seule la fiche officielle fait foi.", "المصدر: الهيئة العليا للطلب العمومي. البطاقة الرسمية وحدها المرجع.")}</p>
  </div>
</details>"""


def pages_abonnement(adr, v, etat, vis=(), jour=""):
    """Page abonnement/ (prix, avantages, paiement, inscription) et abonnement/conditions/."""
    pm, pa, rj = ABO["prix_mois"], ABO["prix_an"], ABO["rappel_jours"]
    cases_m = "".join(f'<label class="case"><input type="checkbox" name="metiers" value="{slug}"> {icone(slug, "ic-p")}<span>{L(E(fr), ar)}</span></label>'
                      for _, slug, fr, ar in METIERS)
    cases_g = (f'<label class="case tous"><input type="checkbox" name="gouvernorats" value="tous" id="g-tous"> <span><b>{L("Toute la Tunisie", "كل الولايات")}</b></span></label>'
               + "".join(f'<label class="case"><input type="checkbox" name="gouvernorats" value="{slug}"> <span>{L(E(nom), ar)}</span></label>'
                         for nom, slug, ar in GOUVERNORATS if slug not in ("plusieurs", "national")))
    accepte = L('J\'accepte les <a href="conditions/">conditions de l\'abonnement</a>.', 'أوافق على <a href="conditions/">شروط الاشتراك</a>.')
    hero = f"""{fil("../", "Alertes Pro", "تنبيهات Pro")}
    <p class="lien-inscrits"><a href="#paiement-ouvrir">🔑 {L("Déjà inscrit ? Payer avec votre code", "مسجّل من قبل؟ ادفع برمزك")}</a></p>
    <h1 class="titre-alerte"><span class="ta-l1">{L("Alertes appels d'offres", "تنبيه طلبات العروض")}</span>
      <span class="ta-l2">{L("sur", "على")} <span class="ta-mot">{ICO_TG}{L("Telegram", "تيليغرام")}</span> {L("et", "و")} <span class="ta-mot">{ICO_MAIL}{L("e-mail", "البريد الإلكتروني")}</span></span></h1>"""
    contenu = f"""<section class="offre-pro" id="offre">
  <p class="prix" id="abo-prix">{prix_abo()}</p>
  <!-- 20/12/2026 (Ahmed) : avantages COMPACTS (4 lignes courtes), plus de « Pas de renouvellement automatique » ni de petite ligne de paiement ;
       « Déjà inscrit ? » sorti de l'offre (petit lien en haut + bloc replié après l'inscription) -->
  <ul class="avantages compacts masque-si-paiement" id="inclus">
    <li>📩 {L("Chaque matin sur Telegram : les nouveaux appels d'offres pour vous", "كل صباح على تيليغرام: طلبات العروض الجديدة التي تهمّك")}</li>
    <li>🎯 {L("Vos métiers et gouvernorats, ou toute la Tunisie", "اختصاصاتك وولاياتك، أو كل الولايات")}</li>
    <li>🔗 {L("Date limite et lien officiel HAICOP", "آخر أجل والرابط الرسمي")}</li>
    <li>✅ {L("Jamais deux fois le même, sans engagement au-delà d'un an", "لا تكرار، دون التزام بعد السنة")}</li>
  </ul>
  {exemples_alertes(vis, jour)}
  <a class="btn-pro" href="#inscription">{L("Je m'inscris", "أسجّل")}</a>
</section>
<section class="carte abo" id="inscription" aria-labelledby="abo-titre">
  <h2 id="abo-titre">{L("Inscription", "التسجيل")}</h2>
  {bandeau_attente(adr['robot'])}
  <form id="abo-form" action="{ABO['formspree']}" method="POST" novalidate data-robot="{E(adr['robot'])}"
        data-metiers="{','.join(sorted(slug for _, slug, _, _ in METIERS))}" data-gouv="{','.join(sorted(slug for _, slug, _ in GOUVERNORATS if slug not in ('plusieurs', 'national')))}">
    <p class="avert abo-repris" id="abo-repris" hidden>{L("Vos choix de la page précédente sont déjà cochés plus bas (métier ou gouvernorat) : vérifiez-les, puis remplissez le reste.", "اختياراتك من الصفحة السابقة محدّدة أسفله (الاختصاص أو الولاية): تحقّق منها ثم أكمل الباقي.")}</p>
    <label class="abo-etiquette" for="abo-nom">{L("Votre nom", "اسمك")}</label>
    <input id="abo-nom" name="nom" required maxlength="100" autocomplete="name">
    <label class="abo-etiquette" for="abo-tel">{L("Téléphone (8 chiffres)", "الهاتف (⁦8⁩ أرقام)")}</label>
    <input id="abo-tel" name="telephone" required inputmode="tel" pattern="[0-9 ]{{8,11}}" maxlength="11" autocomplete="tel">
    <label class="abo-etiquette" for="abo-email">{L("E-mail", "البريد الإلكتروني")}<span data-email-auto hidden> {PC("promesseEmail")}</span></label>
    <input id="abo-email" type="email" name="email" required maxlength="200" autocomplete="email">
    <label class="abo-etiquette" for="abo-entreprise">{L("Entreprise (pour la facture)", "المؤسسة (للفاتورة)")}</label>
    <input id="abo-entreprise" name="entreprise" required maxlength="120" autocomplete="organization">
    <details class="abo-plie" id="abo-choix-pli"><summary>{L("Choisir mes métiers et gouvernorats (facultatif : sinon tous)", "اختيار اختصاصاتي وولاياتي (اختياري: وإلا فالكل)")}</summary>
    <fieldset class="abo-choix" id="abo-metiers">
      <legend>{L("Vos métiers (aucun coché = tous)", "اختصاصاتك (بدون اختيار = الكل)")}</legend>
      <div class="cases">{cases_m}</div>
    </fieldset>
    <fieldset class="abo-choix" id="abo-gouv">
      <legend>{L("Vos gouvernorats (aucun coché = toute la Tunisie)", "ولاياتك (بدون اختيار = كل الولايات)")}</legend>
      <div class="cases">{cases_g}</div>
    </fieldset>
    </details>
    {choix_canal()}
    <fieldset class="abo-choix" id="abo-formule">
      <legend>{L("Votre formule", "صيغتك")}</legend>
      <label class="case"><input type="radio" name="formule" value="1 mois" checked> <span>{L(f"1 mois ({pm} DT)", f"شهر ({ISO(pm)} دينار)")}</span></label>
      <label class="case"><input type="radio" name="formule" value="1 an"> <span>{L(f"1 an ({pa} DT)", f"سنة ({ISO(pa)} دينار)")}</span></label>
    </fieldset>
    <label class="case"><input type="checkbox" name="conditions" value="oui" required id="abo-conditions"> <span>{accepte}</span></label>
    <input type="hidden" name="site" value="Alertes appels d&#39;offres Tunisie">
    <input type="hidden" name="page" value="">
    <input type="hidden" name="_subject" value="Abonnement Alertes Pro — Alertes appels d&#39;offres Tunisie">
    <input type="text" name="_gotcha" class="abo-piege" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button type="submit" class="btn-pro">{PC("boutonCommande")}</button>
    <p id="abo-status" role="status" aria-live="polite"></p>
  </form>
  <div class="apres-abo" id="apres-abo" hidden>
    <h3>{L("Dernière étape : payez, puis ouvrez Telegram", "الخطوة الأخيرة: ادفع ثم افتح تيليغرام")}</h3>
    <div class="code-commande">
      <b class="abo-code" id="abo-code" data-code dir="ltr"></b>
      <p>{PHRASE_CODE}</p>
      <p class="petit" data-email-auto hidden>{PHRASE_EMAIL}</p>
    </div>
    <h3>{L("Paiement", "الدفع")}</h3>
    {liste_paiements(avec_code=True)}
    {lien_preuve("abo-preuve-apres")}
    <p class="petit filet">{FILET}</p>
    <h3>{L("Ensuite : ouvrez Telegram", "بعد ذلك: افتح تيليغرام")}</h3>
    <ol class="etapes-tg">
      <li>{L("Touchez « Ouvrir Telegram » : l'application s'ouvre sur notre robot.", "المس « افتح تيليغرام »: يفتح التطبيق على برنامجنا.")}</li>
      <li>{L("Touchez <b>DÉMARRER</b> en bas de l'écran. Rien d'autre à écrire : vos choix sont déjà dans le lien.", "المس <b>ابدأ</b> أسفل الشاشة. لا شيء آخر تكتبه: اختياراتك موجودة في الرابط.")}</li>
      <li>{L("Le robot vous répond <b>le matin suivant, vers 8 h</b>. Vos appels d'offres arrivent chaque matin dès réception de votre paiement (ci-dessous). Vous pouvez fermer Telegram en attendant.", "يجيبك البرنامج <b>في الصباح الموالي، حوالي الساعة ⁦8⁩</b>. تصلك طلبات العروض كل صباح فور استلام دفعك (أسفله). يمكنك غلق تيليغرام في الأثناء.")}</li>
    </ol>
    {bouton_essai_tg(adr['robot'])}
    <p class="petit">{L("Pas Telegram ? Il s'installe en une minute (Google Play, App Store), puis revenez toucher le bouton. En attendant, tous les appels d'offres restent consultables gratuitement sur ce site.", "ليس لديك تيليغرام؟ يُثبَّت في دقيقة (Google Play، App Store)، ثم عد والمس الزر. في الأثناء، كل طلبات العروض متاحة مجانًا في هذا الموقع.")}</p>
    <p class="petit">{L("Une facture vous est adressée.", "تُرسل إليك فاتورة.")}</p>
  </div>
</section>
<section class="carte paiement-inscrits">
  <details class="paiement paiement-deja" id="paiement"><summary class="lien-paiement" id="paiement-lien">{L("Déjà inscrit ? Payer avec votre code", "مسجّل من قبل؟ ادفع برمزك")}</summary>
    <div id="paiement-ouvrir">{liste_paiements()}</div>
    {lien_preuve()}
    <p class="petit">{L("Payez avec pour motif votre code personnel (donné à l’inscription), puis envoyez la preuve par WhatsApp : vos alertes commencent dès réception du paiement. Une facture vous est adressée.",
                        "ادفع مع ذكر رمزك الشخصي (يُعطى عند التسجيل) كسبب للدفع، ثم أرسل الإثبات عبر واتساب: تبدأ تنبيهاتك فور استلام الدفع. تُرسل إليك فاتورة.")}</p>
  </details>
</section>
<section class="carte comment-pass" id="comment-pass">
  <details class="comment-pli"><summary><h2>{L("Comment ça marche ?", "كيف يعمل؟")}</h2><span class="comment-n">{L("4 étapes", "⁦4⁩ خطوات")}</span></summary>
  <ol class="etapes" data-l="fr">
    <li>Vous indiquez votre nom, votre entreprise, votre téléphone WhatsApp et votre e-mail, puis vous choisissez vos <b>métiers</b> et vos <b>gouvernorats</b> dans le formulaire ci-dessus.</li>
    <li>La page vous donne votre <b>code personnel</b> (votre numéro de commande) et un bouton « Ouvrir Telegram » : touchez <b>DÉMARRER</b> (vos choix sont dans le lien).</li>
    <li>Vous payez par D17, izi, Flouci ou Wafacash, avec pour motif votre code, et envoyez la preuve par WhatsApp : vos alertes commencent dès réception du paiement.</li>
    <li>Chaque matin, vous recevez les nouveaux appels d'offres qui vous concernent (y compris ceux « national » ou « plusieurs gouvernorats » de vos métiers).</li>
  </ol>
  <ol class="etapes" data-l="ar">
    <li>تكتب اسمك ومؤسستك وهاتف واتساب وبريدك الإلكتروني، ثم تختار <b>اختصاصاتك</b> و<b>ولاياتك</b> في الاستمارة أعلاه.</li>
    <li>تعطيك الصفحة <b>رمزك الشخصي</b> (رقم طلبك) وزر « افتح تيليغرام »: المس <b>ابدأ</b> (اختياراتك موجودة في الرابط).</li>
    <li>تدفع عبر ⁨D17⁩ أو ⁨izi⁩ أو ⁨Flouci⁩ أو ⁨Wafacash⁩ مع ذكر رمزك، وترسل الإثبات عبر واتساب: تبدأ تنبيهاتك فور استلام الدفع.</li>
    <li>كل صباح، تصلك طلبات العروض الجديدة التي تهمّك (ومنها «الوطنية» أو «لعدة ولايات» في اختصاصاتك).</li>
  </ol>
  </details>
</section>"""
    titre = f"Alertes Pro : appels d'offres de votre métier sur Telegram — {pm} DT / mois | Alertes appels d'offres"
    desc = (f"Recevez chaque matin sur Telegram les nouveaux appels d'offres tunisiens de vos métiers et de vos gouvernorats. "
            f"{pm} DT / mois ou {pa} DT / an, sans renouvellement automatique. "
            "تنبيهات طلبات العروض على تيليغرام.")
    res = [("abonnement/", page("abonnement/", "../", titre, desc, hero, contenu, v, etat, scripts=("pass-commun.js", "pass-reglages.js")))]

    # ---- conditions de l'abonnement (sobre)
    hero = f"""    <p class="fil"><a href="../../">{L("Accueil", "الرئيسية")}</a> › <a href="../">{L("Alertes Pro", "تنبيهات Pro")}</a> › {L("Conditions", "الشروط")}</p>
    <h1>{L("Conditions de l'abonnement", "شروط الاشتراك")}</h1>
    <p class="intro">{L("Alertes Pro : prix, paiement, données personnelles, arrêt.", "تنبيهات Pro: السعر، الدفع، المعطيات الشخصية، الإيقاف.")}</p>"""
    num = ABO["numero"]
    sections = [
        ("1. Le service", "1. الخدمة",
         "Alertes Pro envoie chaque matin sur Telegram les nouveaux appels d'offres publics correspondant aux métiers et aux gouvernorats choisis par l'abonné (ainsi que ceux « national » ou « plusieurs gouvernorats » de ses métiers). La consultation du site reste gratuite et sans inscription.",
         "ترسل تنبيهات Pro كل صباح على تيليغرام طلبات العروض العمومية الجديدة المطابقة للاختصاصات والولايات التي اختارها المشترك (وكذلك «الوطنية» أو «لعدة ولايات» في اختصاصاته). تصفح الموقع يبقى مجانيًا ودون تسجيل."),
        ("2. Prix", "2. السعر",
         f"{pm} DT par mois ou {pa} DT par an, en dinars tunisiens. Le prix affiché au moment de l'inscription s'applique à toute la période payée.",
         f"{ISO(pm)} دينار في الشهر أو {ISO(pa)} دينار في السنة. السعر المعروض عند التسجيل يُطبَّق على كامل المدة المدفوعة."),
        ("3. Paiement et facture", "3. الدفع والفاتورة",
         f"Paiement par D17, izi, Flouci ou Wafacash au {num}, avec pour motif le code personnel de l'abonné (donné à l'inscription), puis preuve envoyée par WhatsApp au même numéro. La période payée commence le jour de l'activation, ou après la période déjà payée. Une facture est adressée à l'abonné.",
         f"الدفع عبر ⁨D17⁩ أو ⁨izi⁩ أو ⁨Flouci⁩ أو ⁨Wafacash⁩ على الرقم {ISO(num)} مع ذكر الرمز الشخصي للمشترك (يُعطى عند التسجيل)، ثم إرسال الإثبات عبر واتساب على نفس الرقم. تبدأ المدة المدفوعة يوم التفعيل، أو بعد المدة المدفوعة سابقًا. تُرسل فاتورة إلى المشترك."),
        ("4. Pas de renouvellement automatique", "4. لا تجديد آلي",
         f"Sans engagement au-delà d'un an. Il n'y a aucun renouvellement automatique : un rappel est envoyé {rj} jours avant la fin ; sans nouveau paiement, l'alerte s'arrête simplement à la date de fin.",
         f"دون التزام بعد السنة. لا يوجد أي تجديد آلي: يُرسل تذكير قبل النهاية بـ{ISO(rj)} أيام، ودون دفع جديد يتوقف التنبيه ببساطة في تاريخ النهاية."),
        ("5. Arrêt (résiliation)", "5. الإيقاف (الفسخ)",
         "L'abonné peut arrêter les alertes à tout moment, en envoyant /stop au robot Telegram ou en nous écrivant sur WhatsApp. Une période déjà payée n'est pas renouvelée.",
         "يمكن للمشترك إيقاف التنبيهات في أي وقت بإرسال ⁨/stop⁩ إلى برنامج تيليغرام أو بمراسلتنا عبر واتساب. المدة المدفوعة لا تُجدَّد."),
        ("6. Limites", "6. الحدود",
         "Les annonces viennent du portail officiel de la HAICOP. Le classement par métier et par gouvernorat est automatique et peut se tromper ; une annonce peut manquer si la source est en panne. Seule la fiche officielle fait foi : vérifiez-la toujours avant de répondre.",
         "الإعلانات مصدرها البوابة الرسمية للهيئة العليا للطلب العمومي. الترتيب حسب الاختصاص والولاية آلي وقد يخطئ، وقد يغيب إعلان إذا تعطل المصدر. البطاقة الرسمية هي المرجع الوحيد: تثبّت منها دائمًا قبل المشاركة."),
        ("7. Données personnelles", "7. المعطيات الشخصية",
         "Nous gardons seulement : nom, entreprise, téléphone, e-mail, métiers et gouvernorats choisis, dates de l'abonnement et identifiant Telegram. Elles servent uniquement à envoyer les alertes et la facture, sont conservées dans un espace privé, ne sont jamais publiées ni vendues, et sont supprimées sur simple demande (WhatsApp). Le formulaire passe par le service Formspree et les alertes par Telegram. Pour vous contacter au sujet de votre abonnement, nous gardons votre nom Telegram et, si vous le partagez, votre numéro. Ils ne sont jamais publiés ni donnés à personne ; envoyez /oublier au robot pour les effacer.",
         "نحتفظ فقط بـ: الاسم، المؤسسة، الهاتف، البريد الإلكتروني، الاختصاصات والولايات المختارة، تواريخ الاشتراك ومعرّف تيليغرام. تُستعمل فقط لإرسال التنبيهات والفاتورة، وتُحفظ في فضاء خاص، ولا تُنشر ولا تُباع أبدًا، وتُحذف بمجرد الطلب (واتساب). تمر الاستمارة عبر خدمة ⁨Formspree⁩ والتنبيهات عبر تيليغرام. للتواصل معك بخصوص اشتراكك، نحتفظ باسمك على تيليغرام، وبرقمك إن شاركته. لا يُنشران ولا يُعطيان لأي أحد أبدًا؛ أرسل ⁨/oublier⁩ إلى البرنامج لحذفهما."),
        ("8. Contact", "8. الاتصال",
         f"WhatsApp : {num}.",
         f"واتساب: {ISO(num)}."),
    ]
    corps = "\n".join(f"  <h2>{L(t_fr, t_ar)}</h2>\n  <p>{L(p_fr, p_ar)}</p>" for t_fr, t_ar, p_fr, p_ar in sections)
    contenu = f"""<section class="carte conditions">
{corps}
  <p class="avert">{L("Ce site n'est pas officiel et n'est pas lié à la HAICOP ni à TUNEPS.", "هذا الموقع ليس رسميًا ولا علاقة له بالهيئة العليا للطلب العمومي ولا بمنظومة " + ISO("TUNEPS") + ".")}</p>
  <p><a class="btn-pro" href="../#inscription">{L("Retour à l'inscription", "العودة إلى التسجيل")}</a></p>
</section>"""
    titre = "Conditions de l'abonnement Alertes Pro (appels d'offres sur Telegram) | Alertes appels d'offres"
    desc = (f"Conditions d'Alertes Pro : {pm} DT / mois ou {pa} DT / an, "
            "pas de renouvellement automatique, paiement D17, izi, Flouci ou Wafacash, données personnelles et arrêt.")
    res.append(("abonnement/conditions/", page("abonnement/conditions/", "../../", titre, desc, hero, contenu, v, etat)))
    return res


# ------------------------------------------------------------ construction
def version_assets(sortie):
    h = hashlib.sha1()
    for f in ("clicvia-ds/clicvia-ds.css", "style.css", "page.js", "moteur-commun.js", "son.js", "app.js", "avis.js", "pass-commun.js", "pass-reglages.js"):
        p = os.path.join(sortie, "assets", f)
        if os.path.exists(p):
            with open(p, "rb") as fh:
                # fins de ligne normalisées : même version sous Windows et sur GitHub (Linux)
                h.update(fh.read().replace(b"\r\n", b"\n"))
    return h.hexdigest()[:8]


def ecrire(sortie, chemin, contenu):
    p = os.path.join(sortie, chemin)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(contenu)
    os.replace(tmp, p)


def construire(donnees, sortie, jour):
    sauvegarde = donnees.replace(".json", ".sauvegarde.json")
    brut, aos = charger(donnees)
    brut_s, aos_s = charger(sauvegarde)
    panne, raison = False, ""
    repli = False   # True si on a dû reprendre la sauvegarde (données illisibles ou suspectes)
    if not aos:
        if aos_s:
            print(f"  ! échec : {os.path.basename(donnees)} illisible ou vide -> dernière sauvegarde utilisée")
            brut, aos, panne, raison, repli = brut_s, aos_s, True, "données illisibles", True
        elif os.path.exists(os.path.join(sortie, "index.html")):
            print("  ! échec : données illisibles et aucune sauvegarde -> le site existant est gardé tel quel")
            return 1
        else:
            print("  ! échec : aucune donnée -> site construit vide, avec avertissement")
            brut, panne, raison, repli = {}, True, "aucune donnée", True
    elif aos_s and len(aos) < SEUIL_CHUTE * len(aos_s) and not chute_durable(donnees, jour):
        print(f"  ! échec : seulement {len(aos)} fiches contre {len(aos_s)} avant -> données suspectes, sauvegarde utilisée")
        brut, aos, panne, raison, repli = brut_s, aos_s, True, "données suspectes", True
    else:
        if aos_s and len(aos) < SEUIL_CHUTE * len(aos_s):
            print(f"  chute durable ({len(aos)} fiches contre {len(aos_s)}, depuis plus de {CHUTE_ACCEPTEE_JOURS} jours) : nouvelle taille acceptée")
        else:
            chute_finie(donnees)
        tmp = sauvegarde + ".tmp"
        shutil.copyfile(donnees, tmp)
        os.replace(tmp, sauvegarde)

    statut = (brut or {}).get("statut_source") or {}
    passage = (brut or {}).get("dernier_passage") or {}
    source_en_panne = statut.get("etat") == "panne" or passage.get("reussi") is False
    if source_en_panne:
        print(f"  ! échec : source HAICOP en panne depuis {statut.get('depuis') or passage.get('date')} "
              f"({statut.get('raison') or 'lecture ratée'}) — anciennes données gardées")
    maj = str((brut or {}).get("derniere_lecture_reussie") or (brut or {}).get("mis_a_jour") or "")
    if not re.match(r"^\d{4}-\d{2}-\d{2}", maj):
        maj = ""
    age = (dt.date.fromisoformat(jour) - dt.date.fromisoformat(maj[:10])).days if maj else None
    # Bandeau : données vieilles de 2 jours ou plus (même règle que le JavaScript du visiteur), ou aucune donnée
    panne = panne or age is None or age >= AGE_AVERTISSEMENT
    if panne and not raison:
        raison = "lecture ancienne"
    maj_texte = (dfr(maj[:10]) + (" " + maj[11:16] if len(maj) >= 16 else "")) if maj else ""
    message = (f"⚠️ La source officielle n'a pas pu être lue depuis le {dfr(maj[:10])} : la liste peut être incomplète. "
               "Vérifiez toujours sur le portail de la HAICOP." if maj else
               "⚠️ Données indisponibles : consultez le portail de la HAICOP.") if panne else ""
    ecrire(sortie, "donnees/etat-source.json", json.dumps({
        "source_en_panne": bool(source_en_panne or repli),
        "depuis": statut.get("depuis") or passage.get("date") or "",
        "raison": statut.get("raison") or raison or "",
        "derniere_lecture_reussie": maj, "jours_sans_lecture": age,
        "bandeau_visible": panne, "construit_le": jour}, ensure_ascii=False, indent=1) + "\n")
    etat = {"maj": maj, "maj_texte": maj_texte, "panne": panne, "message": message}

    vis = ouvertes(aos, jour)
    v = version_assets(sortie)
    adr = adresses()
    dossier_donnees = os.path.dirname(os.path.abspath(donnees))
    prives = charger_prives(os.path.join(dossier_donnees, "prives.json"), jour)
    encheres, etat_encheres = charger_encheres(os.path.join(dossier_donnees, "encheres.json"), jour)
    cm, cg = {}, {}
    for a in vis:
        cm[M_PAR_NOM[a["metier"]][1]] = cm.get(M_PAR_NOM[a["metier"]][1], 0) + 1
        cg[G_PAR_NOM[a["gouvernorat"]][1]] = cg.get(G_PAR_NOM[a["gouvernorat"]][1], 0) + 1
    items_m = [(m[1], m[2], m[3]) for m in METIERS]
    items_g = [(g[1], g[0], g[2]) for g in GOUVERNORATS]
    pages = []

    # ---- accueil
    pubs = sorted({a["date_publication"] for a in vis if a["date_publication"]})
    dernier = pubs[-1] if pubs else ""
    n_auj = sum(1 for a in vis if a["date_publication"] == jour)
    n_nouv = n_auj or sum(1 for a in vis if a["date_publication"] == dernier)
    lib_nouv = "nouveaux aujourd'hui" if n_auj else (f"nouveaux le {dfr(dernier)[:5]}" if dernier else "nouveaux")
    n_urg = sum(1 for a in vis if a["date_limite"] and
                0 <= (dt.date.fromisoformat(a["date_limite"]) - dt.date.fromisoformat(jour)).days < 7)
    hero = f"""{credit_photos(PHOTOS)}
    <h1>{L("Appels d'offres publics<br>en Tunisie", "طلبات العروض العمومية<br>في تونس")}</h1>
    <p class="intro">{L("Chaque jour, les nouveaux appels d'offres publics, par métier et par gouvernorat. Gratuit.",
                        "كل يوم، طلبات العروض العمومية الجديدة، حسب الاختصاص والولاية. مجاني.")}</p>
{bouton_pro_accueil()}"""
    faq = [
        ("Où trouver les appels d'offres publics en Tunisie ?",
         "Ils sont publiés sur le portail officiel de la HAICOP (marchespublics.gov.tn) et sur TUNEPS. Ce site reprend chaque jour les nouvelles annonces de la HAICOP, triées par métier et par gouvernorat, avec le lien vers chaque fiche officielle."),
        ("Ce service est-il gratuit ?", "Oui : la consultation des appels d'offres est gratuite et sans inscription. "
         f"Seules les alertes personnalisées sur Telegram (Alertes Pro) sont payantes : {ABO['prix_mois']} DT par mois ou "
         f"{ABO['prix_an']} DT par an, sans renouvellement automatique."),
        ("Où retirer le cahier des charges ?",
         "Le cahier des charges se retire sur TUNEPS (www.tuneps.tn), selon les indications de la fiche officielle. Seule la fiche officielle fait foi."),
    ]
    site_ld = {"@context": "https://schema.org", "@type": "WebSite", "name": "Alertes appels d'offres Tunisie", "alternateName": "طلبات العروض تونس",
               "url": URL_SITE, "inLanguage": ["fr", "ar"],
               "description": "Les appels d'offres publics tunisiens du jour (source officielle HAICOP), par métier et par gouvernorat, avec date limite et caution.",
               "publisher": {"@type": "Organization", "name": "Clicvia", "url": "https://clicvia.com/", "sameAs": ["https://www.facebook.com/1327283777142447"]}}
    jsonld = ('<script type="application/ld+json">\n' + json.dumps({
        "@context": "https://schema.org", "@type": "FAQPage",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": r}} for q, r in faq]},
        ensure_ascii=False) + "\n</script>\n"
              + '<script type="application/ld+json">\n' + json.dumps(site_ld, ensure_ascii=False) + "\n</script>\n")   # 2e : site + éditeur Clicvia
    contenu = f"""<section class="carte resume" {A("aria-label", "Résumé", "ملخّص")}>
  <div class="r-nouveaux" id="r-nouveaux"><b>{n_nouv}</b><span>{lib_nouv}</span></div>
  <div class="r-ouverts" id="r-ouverts"><b>{len(vis)}</b><span>{L("appels d'offres ouverts", "طلبات عروض مفتوحة")}</span></div>
  <div class="r-urgent" id="r-urgent"><b>{n_urg}</b><span>{L("clôturent sous 7 jours", "تنتهي خلال 7 أيام")}</span></div>
</section>
<section class="carte bientot" id="bientot" hidden aria-labelledby="bientot-titre">
  <h2 id="bientot-titre">{L("⏰ Clôturent bientôt", "⏰ تنتهي قريبًا")}</h2>
  <ol class="bientot-liste" id="bientot-liste"></ol>
</section>
{bouton_alertes(adr)}
{filtres(vis)}
{liste_html(vis, "", jour, "Aucun appel d'offres ouvert pour ce choix. Essayez un autre métier ou toute la Tunisie.", "لا يوجد طلب عروض مفتوح لهذا الاختيار. جرّب اختصاصًا آخر أو كل الولايات.")}
{section_prives(prives, "")}
<h2 class="titre-section" id="metiers">{L("Par métier", "حسب الاختصاص")}</h2>
{grille(items_m, None, "", "metier", cm, "grille-metiers", True)}
<h2 class="titre-section" id="gouvernorats">{L("Par gouvernorat", "حسب الولاية")}</h2>
{grille(items_g, None, "", "gouvernorat", cg, "grille-gouv")}
<section class="carte comment-pass" id="comment-pass">
  <details class="comment-pli"><summary><h2>{L("Comment ça marche ?", "كيف يعمل الموقع؟")}</h2><span class="comment-n">{L("3 étapes", "⁦3⁩ خطوات")}</span></summary>
  <ol class="etapes" data-l="fr">
    <li>Chaque jour, un robot lit <b>lentement</b> les nouvelles annonces sur le portail officiel de la <b>HAICOP</b>.</li>
    <li>Chaque appel d'offres est rangé par <b>métier</b> et par <b>gouvernorat</b>.</li>
    <li>Vous ouvrez la <b>fiche officielle</b> pour les détails ; le cahier des charges se retire sur <b>TUNEPS</b>.</li>
  </ol>
  <ol class="etapes" data-l="ar">
    <li>كل يوم، يقرأ برنامج آلي <b>ببطء</b> الإعلانات الجديدة في البوابة الرسمية <b>للهيئة العليا للطلب العمومي</b>.</li>
    <li>يُرتَّب كل طلب عروض حسب <b>الاختصاص</b> و<b>الولاية</b>.</li>
    <li>تفتح <b>البطاقة الرسمية</b> للتفاصيل، ويُسحب كراس الشروط من منظومة <b>{ISO("TUNEPS")}</b>.</li>
  </ol>
  <p class="avert">{L("Ce site n'est pas officiel. Vérifiez toujours la fiche officielle avant de répondre : seule elle fait foi.", "هذا الموقع ليس رسميًا. تثبّت دائمًا من البطاقة الرسمية قبل المشاركة: هي وحدها المرجع.")} </p>
  <p class="lien-comment"><a href="comment-repondre/">{L("Comment répondre à un appel d'offres ?", "كيف تشارك في طلب عروض؟")}</a> · <a href="a-propos/">{L("Comment fonctionne le site ?", "كيف يعمل الموقع؟")}</a></p>
  </details>
</section>"""
    contenu += "\n" + AVIS
    titre = f"Appels d'offres Tunisie : {len(vis)} ouverts, consultation gratuite"      # <= 70 caractères (SEO)
    desc = ("Les appels d'offres publics tunisiens du jour (source officielle HAICOP), par métier et gouvernorat, avec date limite. "
            "Gratuit, sans inscription.")      # LANGUES.LIENS (10/12/2026) : <= 155 caractères
    hero = hero_carte(hero, cg, "")
    pages.append(("", page("", "", titre, desc, hero, contenu, v, etat, jsonld, " hero-photo")))

    # ---- une page par métier
    for nom, slug, fr, ar in METIERS:
        sel = [a for a in vis if a["metier"] == nom]
        hero = f"""{fil("../../", "Métiers", "الاختصاصات")}
    {icone(slug, "hero-ic")}
    <h1>{L(f"Appels d'offres {E(fr)}", f"طلبات العروض: {ar}")}</h1>
    <p class="intro">{L(f"{len(sel)} appel{'s' if len(sel) > 1 else ''} d'offres ouvert{'s' if len(sel) > 1 else ''} en Tunisie, triés par date limite. Source officielle : HAICOP.",
                        f"{ISO(len(sel))} طلب عروض مفتوح في تونس، مرتبة حسب آخر أجل. المصدر الرسمي: الهيئة العليا للطلب العمومي.")}</p>"""
        contenu = f"""{filtres(sel, avec_metier=False)}
{encadre_metier(slug, fr, ar, len(sel))}
{liste_html(sel, "../../", jour, f"Aucun appel d'offres « {E(fr)} » ouvert en ce moment. Revenez demain : la liste est mise à jour chaque jour.", f"لا يوجد حاليًا طلب عروض مفتوح في «{ar}». عُد غدًا: القائمة تُحيَّن يوميًا.")}
<h2 class="titre-section">{L("Autres métiers", "اختصاصات أخرى")}</h2>
{grille(items_m, slug, "../../", "metier", cm, "grille-metiers", True)}"""
        titre = titre70(f"Appels d'offres {fr} Tunisie : {len(sel)} ouverts, consultation gratuite", f"Appels d'offres {fr} Tunisie : {len(sel)} ouverts")
        desc = f"Appels d'offres publics « {fr} » en Tunisie, encore ouverts, triés par date limite, avec caution et lien vers la fiche HAICOP. Gratuit, sans inscription."
        DESC_AR[f"metier/{slug}/"] = f"طلبات العروض العمومية في اختصاص {ar} في تونس: {len(sel)} طلب عروض مفتوح، مرتبة حسب آخر أجل، مع الضمان ورابط البطاقة الرسمية في HAICOP. مجانًا، دون تسجيل."
        pages.append((f"metier/{slug}/", page(f"metier/{slug}/", "../../", titre, desc, hero, contenu, v, etat)))

    # ---- une page par gouvernorat
    for nom, slug, ar in GOUVERNORATS:
        sel = [a for a in vis if a["gouvernorat"] == nom]
        special = slug in ("plusieurs", "national")
        h_fr = f"Appels d'offres : {nom.lower()}" if special else f"Appels d'offres à {nom}"
        h_ar = f"طلبات العروض: {ar}" if special else f"طلبات العروض في ولاية {ar}"
        hero = f"""{fil("../../", "Gouvernorats", "الولايات")}
    <h1>{L(E(h_fr), h_ar)}</h1>
    <p class="intro">{L(f"{len(sel)} appel{'s' if len(sel) > 1 else ''} d'offres ouvert{'s' if len(sel) > 1 else ''}, triés par date limite. Source officielle : HAICOP.",
                        f"{ISO(len(sel))} طلب عروض مفتوح، مرتبة حسب آخر أجل. المصدر الرسمي: الهيئة العليا للطلب العمومي.")}</p>"""
        contenu = f"""{filtres(sel, avec_gouv=False)}
{encadre_gouv(slug, nom, ar, len(sel))}
{liste_html(sel, "../../", jour, "Aucun appel d'offres ouvert en ce moment pour ce gouvernorat. Revenez demain : la liste est mise à jour chaque jour.", "لا يوجد حاليًا طلب عروض مفتوح في هذه الولاية. عُد غدًا: القائمة تُحيَّن يوميًا.")}
<h2 class="titre-section">{L("Autres gouvernorats", "ولايات أخرى")}</h2>
{grille(items_g, slug, "../../", "gouvernorat", cg, "grille-gouv")}"""
        titre = titre70(f"{h_fr} (Tunisie) : {len(sel)} ouverts, consultation gratuite", f"{h_fr} : {len(sel)} ouverts")
        desc = (f"Appels d'offres publics {'— ' + nom.lower() if special else 'dans le gouvernorat de ' + nom}, encore ouverts, triés par date limite, "
                f"avec caution et lien vers la fiche HAICOP. Gratuit, sans inscription.")
        if not special:
            hero = hero_carte(hero, cg, "../../", slug)
        DESC_AR[f"gouvernorat/{slug}/"] = f"{h_ar}: {len(sel)} طلب عروض مفتوح، مرتبة حسب آخر أجل، مع الضمان ورابط البطاقة الرسمية في HAICOP. مجانًا، دون تسجيل."
        pages.append((f"gouvernorat/{slug}/", page(f"gouvernorat/{slug}/", "../../", titre, desc, hero, contenu, v, etat)))

    # ---- « Comment fonctionne le site ? » (règle commune § 44, Ahmed 25/10/2026) : à mettre à jour à CHAQUE modification visible,
    # dans le même envoi ; test FONCTIONS dans tools/test_site.mjs (une fonction du site absente de cette page = test rouge)
    NB = " "
    def li(fr, ar):
        return f"<li>{L(fr, ar)}</li>"
    fonctions = "".join(li(fr, ar) for fr, ar in [
        ("<b>Liste courte</b> : 5 appels d'offres au départ, choix 5, 10 ou 20 par page et « Afficher plus » pour la suite, pour arriver vite aux métiers et aux gouvernorats.",
         "<b>قائمة قصيرة</b>: ⁦5⁩ طلبات عروض في البداية، اختيار ⁦5⁩ أو ⁦10⁩ أو ⁦20⁩ في الصفحة و«عرض المزيد» للبقية، للوصول بسرعة إلى الاختصاصات والولايات."),
        ("<b>Comment répondre à un appel d'offres</b> : une page en 6 étapes (certificat électronique, inscription sur TUNEPS, cahier des charges, caution provisoire, envoi de l'offre, résultats), d'après les textes officiels.",
         "<b>كيف تشارك في طلب عروض</b>: صفحة من ⁦6⁩ مراحل (الشهادة الإلكترونية، التسجيل في " + ISO("TUNEPS") + "، كراس الشروط، الضمان الوقتي، إرسال العرض، النتائج)، حسب النصوص الرسمية."),
        ("<b>Résumé du jour</b> en haut de l'accueil : appels d'offres ouverts, nouveaux et qui se terminent bientôt.",
         "<b>ملخص اليوم</b> في أعلى الصفحة الرئيسية: طلبات العروض المفتوحة، الجديدة والتي تنتهي قريبًا."),
        ("<b>Carte de la Tunisie</b> : une bulle par gouvernorat avec le nombre d'appels d'offres ; touchez une bulle pour voir les siens.",
         "<b>خريطة تونس</b>: دائرة لكل ولاية مع عدد طلبات العروض؛ المس دائرة لترى طلباتها."),
        ("<b>Clôturent bientôt</b> : les dates limites les plus proches ; étiquettes « J-7 » … « J-1 » et « Dernier jour » sur les cartes.",
         "<b>تنتهي قريبًا</b>: أقرب الآجال؛ علامات من «" + ISO("J-7") + "» إلى «" + ISO("J-1") + "» و«آخر يوم» على البطاقات."),
        ("<b>Rechercher</b> par mots-clés, en français ou en arabe : la recherche comprend aussi les écritures proches (Jerba = Djerba).",
         "<b>البحث</b> بالكلمات، بالعربية أو بالفرنسية: البحث يفهم أيضًا الكتابات القريبة."),
        ("<b>Filtres</b> par métier et par gouvernorat, et <b>tri</b> par date limite ou par les plus récents.",
         "<b>تصفية</b> حسب الاختصاص والولاية، و<b>ترتيب</b> حسب آخر أجل أو الأحدث."),
        ("Sur chaque carte : objet, acheteur, date limite, <b>caution provisoire</b> et bouton « Voir la fiche officielle ».",
         "في كل بطاقة: الموضوع، المشتري العمومي، آخر أجل، <b>الضمان الوقتي</b> وزر «البطاقة الرسمية»."),
        ("<b>Résumé traduit</b> : un résumé court de l'objet dans l'autre langue (français ou arabe), seulement si la plupart des mots sont reconnus.",
         "<b>ملخص مترجم</b>: ملخص قصير للموضوع باللغة الأخرى، فقط إذا عُرفت أغلب الكلمات."),
        ("Les premières annonces d'abord, puis le bouton <b>« Afficher plus »</b>.", "الإعلانات الأولى أولًا، ثم زر <b>«عرض المزيد»</b>."),
        ("<b>Une page par métier</b> (10" + NB + "métiers : BTP, informatique, médical…).",
         "<b>صفحة لكل اختصاص</b> (" + ISO(10) + " اختصاصات: بناء، إعلامية، طبي…)."),
        ("<b>Une page par gouvernorat</b> (les 24), plus « National » et « Plusieurs gouvernorats ».",
         "<b>صفحة لكل ولاية</b> (الـ" + ISO(24) + ")، مع «وطني» و«عدة ولايات»."),
        ("<b>Ventes aux enchères</b> de la Douane tunisienne (marchandises, véhicules…), triées par échéance.",
         "<b>البيوعات بالمزاد</b> للديوانة التونسية (بضائع، عربات…)، مرتبة حسب آخر أجل."),
        ("<b>Appels d'offres d'entreprises privées</b> : page « Publier un appel d'offres » (gratuit) ; le formulaire ouvrira bientôt.",
         "<b>طلبات عروض المؤسسات الخاصة</b>: صفحة «نشر طلب عروض» (مجانًا)؛ الاستمارة ستُفتح قريبًا.") if not adr["formulaire"] else
        ("<b>Appels d'offres d'entreprises privées</b> : page « Publier un appel d'offres » (gratuit), avec la mention « non vérifié par HAICOP ».",
         "<b>طلبات عروض المؤسسات الخاصة</b>: صفحة «نشر طلب عروض» (مجانًا)، مع عبارة «لم تتحقق منه الهيئة»."),
        ("<b>Rapports du mois</b> : les appels d'offres en chiffres (par métier, par gouvernorat, acheteurs), avec un bouton « Partager ce rapport ».",
         "<b>تقارير الشهر</b>: طلبات العروض بالأرقام (حسب الاختصاص والولاية والمشترين)، مع زر «شارك هذا التقرير»."),
        ("<b>Alertes Pro</b> sur Telegram (payant) : voir plus bas.", "<b>تنبيهات Pro</b> على تيليغرام (بمقابل): انظر أسفله."),
        ("Encadré <b>« Recevez les prochains chaque matin sur Telegram »</b> au-dessus de la liste de chaque page de métier et de gouvernorat : il dit combien d'appels d'offres sont ouverts, et son bouton « Recevoir ces alertes » ouvre la page des Alertes Pro (payantes) avec ce métier ou ce gouvernorat déjà cochés.",
         "إطار <b>«تلقَّ الطلبات القادمة كل صباح على تيليغرام»</b> فوق قائمة كل صفحة اختصاص وولاية: يذكر عدد طلبات العروض المفتوحة، وزرّه «تلقَّ هذه التنبيهات» يفتح صفحة تنبيهات Pro (بمقابل) مع هذا الاختصاص أو هذه الولاية محدّدين مسبقًا."),
        ("Bouton <b>Partager</b> en haut de chaque page (menu de partage du téléphone).", "زر <b>شارك</b> في أعلى كل صفحة (قائمة المشاركة في الهاتف)."),
        ("Bouton <b>ع / Fr</b> : chaque page existe en français (son adresse normale) et en arabe (adresse qui commence par <code>ar/</code>) ; le bouton passe de l'une à l'autre.", "زر <b>ع / Fr</b>: كل صفحة موجودة بالفرنسية (عنوانها العادي) وبالعربية (عنوان يبدأ بـ <code>ar/</code>)؛ الزر ينقلك من واحدة إلى الأخرى."),
        ("<b>Vidéo de présentation</b> du site (lien en bas de l'accueil).", "<b>فيديو تقديمي</b> للموقع (رابط أسفل الصفحة الرئيسية)."),
        ("<b>Votre avis</b> : un petit formulaire pour nous écrire.", "<b>رأيك</b>: استمارة صغيرة لمراسلتنا."),
        ("<b>Installer le site</b> sur l'écran d'accueil du téléphone ; les pages déjà vues s'ouvrent même sans connexion.",
         "<b>تثبيت الموقع</b> على الشاشة الرئيسية للهاتف؛ الصفحات التي زرتها تفتح حتى دون اتصال."),
    ])
    hero = f"""{fil("../", "Comment fonctionne le site ?", "كيف يعمل الموقع؟")}
    <h1>{L("Comment fonctionne le site ?", "كيف يعمل الموقع؟")}</h1>
    <p class="intro">{L("Tout ce que fait Alertes appels d'offres Tunisie, d'où viennent les annonces, et leurs limites.", "كل ما يقدمه موقع تنبيهات طلبات العروض، من أين تأتي الإعلانات، وحدودها.")}</p>"""
    contenu = f"""<section class="carte">
  <h2>{L("À quoi sert le site ?", "ما فائدة الموقع؟")}</h2>
  <p>{L("Un service <b>gratuit, sans inscription</b>, qui rassemble chaque jour les nouveaux appels d'offres publics tunisiens, les range par <b>métier</b> et par <b>gouvernorat</b>, et met en avant la <b>date limite</b> et la <b>caution provisoire</b>.",
        "خدمة <b>مجانية ودون تسجيل</b> تجمع كل يوم طلبات العروض العمومية الجديدة في تونس، وترتّبها حسب <b>الاختصاص</b> و<b>الولاية</b>، وتُبرز <b>آخر أجل</b> و<b>الضمان الوقتي</b>.")}</p>
</section>
<section class="carte">
  <h2>{L("Comment s'en servir ?", "كيف تستعمله؟")}</h2>
  <ol class="etapes">
  {li("Choisissez votre <b>métier</b> et votre <b>gouvernorat</b>, ou tapez un mot dans « Rechercher ».", "اختر <b>اختصاصك</b> و<b>ولايتك</b>، أو اكتب كلمة في «بحث».")}
  {li("Regardez la <b>date limite</b> et la caution de chaque appel d'offres.", "انظر إلى <b>آخر أجل</b> والضمان في كل طلب عروض.")}
  {li("Ouvrez la <b>fiche officielle</b> pour les détails ; le cahier des charges se retire sur TUNEPS.", "افتح <b>البطاقة الرسمية</b> للتفاصيل؛ ويُسحب كراس الشروط من منظومة " + ISO("TUNEPS") + ".")}
  </ol>
</section>
<section class="carte">
  <h2>{L("Ce que vous trouvez sur le site", "ما تجده في الموقع")}</h2>
  <ul>{fonctions}</ul>
</section>
<section class="carte">
  <h2>{L("Source officielle", "المصدر الرسمي")}</h2>
  <ul class="sources" data-l="fr">
    <li><b>HAICOP — Haute Instance de la Commande Publique</b> : portail <a href="{URL_HAICOP}" rel="noopener">marchespublics.gov.tn</a>. Chaque annonce du site renvoie à sa fiche officielle (« Voir la fiche officielle »).</li>
    <li>Le fichier robots.txt du portail autorise la lecture par les robots. Notre robot lit <b>lentement</b> (une page toutes les 2,5 secondes), une ou deux fois par jour, en se présentant honnêtement.</li>
    <li>Le <b>cahier des charges</b> n'est pas recopié : il se retire sur <a href="https://www.tuneps.tn" rel="noopener">TUNEPS</a>, selon la fiche officielle.</li>
    <li><b>Ventes aux enchères</b> : page officielle de la <b>Douane tunisienne</b> (<a href="{URL_DOUANE}" rel="noopener">douane.gov.tn</a>), robots autorisés, lue une fois par jour ; lien vers chaque avis officiel.</li>
    <li><b>Appels d'offres d'entreprises privées</b> : envoyés par les entreprises elles-mêmes, contrôlés automatiquement, <b>non vérifiés par HAICOP</b>.</li>
  </ul>
  <ul class="sources" data-l="ar">
    <li><b>الهيئة العليا للطلب العمومي</b>: البوابة <a href="https://www.marchespublics.gov.tn/ar/appels-doffres" rel="noopener">{ISO("marchespublics.gov.tn")}</a>. كل إعلان في الموقع مرفق برابط بطاقته الرسمية.</li>
    <li>ملف {ISO("robots.txt")} للبوابة يسمح بالقراءة الآلية. برنامجنا يقرأ <b>ببطء</b> (صفحة كل {ISO("2,5")} ثانية)، مرة أو مرتين في اليوم.</li>
    <li>لا يُنسخ <b>كراس الشروط</b>: يُسحب من منظومة <a href="https://www.tuneps.tn" rel="noopener">{ISO("TUNEPS")}</a> حسب البطاقة الرسمية.</li>
    <li><b>البيوعات بالمزاد</b>: الصفحة الرسمية <b>للديوانة التونسية</b>، تُقرأ مرة في اليوم، مع رابط كل إعلان رسمي.</li>
    <li><b>طلبات عروض المؤسسات الخاصة</b>: ترسلها المؤسسات نفسها، مع مراقبة آلية، <b>دون تحقق من الهيئة العليا للطلب العمومي</b>.</li>
  </ul>
</section>
<section class="carte">
  <h2>{L("Méthode", "المنهجية")}</h2>
  <ol class="etapes" data-l="fr">
    <li>Lecture des nouvelles fiches publiées sur le portail de la HAICOP (objet, acheteur, région, date limite, caution, procédure).</li>
    <li>Classement par <b>métier</b> à partir du type de commande officiel et de mots-clés (français et arabe) : quelques erreurs sont possibles.</li>
    <li>Classement par <b>gouvernorat</b> d'après la région d'exécution, sinon le nom de l'acheteur.</li>
    <li>Les objets sont recopiés <b>dans leur langue d'origine</b> (souvent en arabe), avec un <b>résumé court dans l'autre langue</b> fait par un glossaire maison (traduction automatique approximative, affichée seulement si la plupart des mots sont reconnus).</li>
    <li>Les appels d'offres dont la date limite est passée sont <b>retirés automatiquement</b>.</li>
    <li>Si la source ne répond pas, les annonces déjà connues restent affichées avec un <b>avertissement daté</b>.</li>
  </ol>
  <ol class="etapes" data-l="ar">
    <li>قراءة البطاقات الجديدة المنشورة في بوابة الهيئة العليا للطلب العمومي (الموضوع، المشتري العمومي، الجهة، آخر أجل، الضمان، الإجراء).</li>
    <li>ترتيب حسب <b>الاختصاص</b> انطلاقًا من نوع الطلب الرسمي وكلمات مفتاحية (بالعربية والفرنسية): أخطاء قليلة ممكنة.</li>
    <li>ترتيب حسب <b>الولاية</b> وفق جهة التنفيذ، وإلا فحسب اسم المشتري.</li>
    <li>تُنقل المواضيع <b>بلغتها الأصلية</b>، مع <b>ملخص قصير باللغة الأخرى</b> عبر معجم خاص (ترجمة آلية تقريبية، لا تظهر إلا إذا عُرفت أغلب الكلمات).</li>
    <li>طلبات العروض التي انتهى أجلها <b>تُحذف آليًا</b>.</li>
    <li>إذا لم يستجب المصدر، تبقى الإعلانات المعروفة ظاهرة مع <b>تنبيه مؤرَّخ</b>.</li>
  </ol>
  <p class="avert">{L("<b>Avertissement :</b> ce site n'est pas officiel et n'est pas lié à la HAICOP ni à TUNEPS. Les résumés sont indicatifs : <b>vérifiez toujours la fiche officielle</b> (dates, montants, conditions) avant de répondre à un appel d'offres. Seule la fiche officielle fait foi.",
                        "<b>تنبيه:</b> هذا الموقع ليس رسميًا ولا علاقة له بالهيئة العليا للطلب العمومي ولا بمنظومة " + ISO("TUNEPS") + ". الملخصات للإرشاد فقط: <b>تثبّت دائمًا من البطاقة الرسمية</b> (الآجال، المبالغ، الشروط) قبل المشاركة. البطاقة الرسمية هي المرجع الوحيد.")}</p>
</section>
<section class="carte">
  <h2>{L("Gratuit et payant", "مجاني وبمقابل")}</h2>
  <p>{L("<b>Gratuit</b> : la consultation de tous les appels d'offres, des ventes aux enchères, des pages et des rapports du mois. Sans inscription.",
        "<b>مجانًا</b>: تصفح كل طلبات العروض والبيوعات بالمزاد والصفحات والتقارير الشهرية. دون تسجيل.")}</p>
  <p>{L(f"<b>Payant : Alertes Pro sur Telegram</b> ({ABO['prix_mois']}" + NB + f"DT par mois ou {ABO['prix_an']}" + NB + "DT par an). Chaque matin, les nouveaux appels d'offres de vos métiers et de vos gouvernorats (y compris « National » et « Plusieurs gouvernorats »).",
        f"<b>بمقابل: تنبيهات Pro على تيليغرام</b> ({ISO(ABO['prix_mois'])} دينار في الشهر أو {ISO(ABO['prix_an'])} دينار في السنة). كل صباح، طلبات العروض الجديدة في اختصاصاتك وولاياتك (ومنها «الوطنية» و«لعدة ولايات»).")}</p>
  <p>{L(f"Paiement par D17, izi, Flouci ou Wafacash, avec pour motif votre <b>code personnel</b> donné sur la page Alertes Pro. Pas de renouvellement automatique : rappel {ABO['rappel_jours']}" + NB + "jours avant la fin, puis l'alerte s'arrête simplement.",
        f"الدفع عبر ⁨D17⁩ أو ⁨izi⁩ أو ⁨Flouci⁩ أو ⁨Wafacash⁩ مع ذكر <b>رمزك الشخصي</b> المعطى في صفحة تنبيهات Pro. لا تجديد آلي: تذكير قبل النهاية بـ{ISO(ABO['rappel_jours'])} أيام، ثم يتوقف التنبيه ببساطة.")}</p>
  <p>{L("<b>Commande en attente</b> : après l'inscription, la page « Dernière étape » montre votre code en gros (c'est votre numéro de commande, à écrire dans le motif du paiement), les 3" + NB + "étapes du paiement et un bouton WhatsApp « J'ai payé : envoyer la capture du reçu » où le prix, le code et le nom de votre entreprise sont déjà écrits (sans capture et sans paiement reçu, les alertes ne sont pas activées). Votre téléphone se souvient de la commande pendant 60" + NB + "jours (seulement le code, la formule et la date, jamais votre nom, entreprise, téléphone ou e-mail) : en revenant sur la page Alertes Pro, vous retrouvez le code, le paiement, WhatsApp et « Ouvrir Telegram » ; « Nouvelle commande » l'efface. Code oublié dans le motif ? Envoyez quand même la preuve sur WhatsApp, nous retrouvons votre demande. <b>E-mail de confirmation</b> : dans la minute qui suit l'inscription, vous recevez aussi tout cela par e-mail (code, prix, paiement, boutons WhatsApp et Telegram), dans la langue de la page.",
        "<b>طلب في الانتظار</b>: بعد التسجيل، تعرض صفحة «الخطوة الأخيرة» رمزك بخط كبير (هو رقم طلبك، اكتبه في خانة سبب الدفع)، وخطوات الدفع الثلاث وزر واتساب «دفعت: أرسل صورة الوصل» مكتوب فيه المبلغ والرمز واسم مؤسستك (بدون صورة الوصل وبدون وصول الدفع لا تُفعَّل التنبيهات). يتذكر هاتفك الطلب مدة " + ISO(60) + " يومًا (الرمز والصيغة والتاريخ فقط، لا اسمك ولا مؤسستك ولا هاتفك ولا بريدك أبدًا): عند العودة إلى صفحة تنبيهات Pro تجد الرمز والدفع وواتساب و«افتح تيليغرام»؛ و«طلب جديد» يمحوه. نسيت الرمز في سبب الدفع؟ أرسل الوصل على واتساب وسنجد طلبك. <b>بريد التأكيد</b>: خلال دقيقة من التسجيل يصلك كل هذا أيضًا عبر البريد الإلكتروني (الرمز، الثمن، الدفع، زرّا واتساب وتيليغرام) بلغة الصفحة.")}</p>
  <a class="btn" href="../abonnement/" data-clic="abonnement-a-propos">{L("Voir les Alertes Pro", "اطّلع على تنبيهات Pro")}</a>
</section>
<section class="carte">
  <h2>{L("Vos données", "بياناتك")}</h2>
  <ul>
  {li("Pas de compte à créer pour consulter le site. Votre téléphone garde seulement la langue choisie.", "لا حساب لإنشائه لتصفح الموقع. هاتفك يحفظ فقط اللغة المختارة.")}
  {li("Statistiques de visite anonymes, sans cookies (GoatCounter) : nous comptons aussi, sans savoir qui vous êtes, les clics sur les boutons qui mènent aux Alertes Pro.", "إحصائيات زيارات مجهولة، دون ملفات تعريف الارتباط (⁨GoatCounter⁩): نحسب أيضًا، دون معرفة هويتك، النقرات على الأزرار التي تؤدي إلى تنبيهات Pro.")}
  {li("Votre avis et l'inscription aux Alertes Pro ne sont envoyés que si vous touchez « Envoyer » (service Formspree). Vos coordonnées servent seulement à l'abonnement : elles ne sont jamais publiées ni vendues. L'e-mail de confirmation part par notre service d'envoi (Resend) ; rien n'est gardé.", "رأيك والتسجيل في تنبيهات Pro لا يُرسلان إلا إذا لمست «أرسل» (خدمة ⁨Formspree⁩). بياناتك تُستعمل للاشتراك فقط: لا تُنشر ولا تُباع أبدًا. بريد التأكيد يُرسل عبر خدمة الإرسال لدينا (⁨Resend⁩)؛ ولا يُحفظ شيء.")}
  {li("Confidentialité et conditions d'utilisation : pages communes à tous nos sites (clicvia.com), liens en bas de chaque page.", "الخصوصية وشروط الاستعمال: صفحات مشتركة بين كل مواقعنا (⁨clicvia.com⁩)، روابطها أسفل كل صفحة.")}
  </ul>
</section>
<section class="carte">
  <h2>{L("Mises à jour automatiques", "تحيين آلي")}</h2>
  <p>{L("Chaque jour, un robot relit les sources et refait toutes les pages, sans intervention à la main. La date de la dernière lecture est écrite en bas de chaque page.",
        "كل يوم، يعيد برنامج آلي قراءة المصادر ويعيد بناء كل الصفحات، دون أي تدخل يدوي. تاريخ آخر قراءة مكتوب أسفل كل صفحة.")}</p>
</section>
<section class="carte">
  <h2>{L("Un site indépendant", "موقع مستقل")}</h2>
  <p>{L("Ce site est indépendant : il n'est lié ni à la HAICOP ni à TUNEPS ni à la Douane.", "هذا الموقع مستقل: لا علاقة له بالهيئة العليا للطلب العمومي ولا بمنظومة " + ISO("TUNEPS") + " ولا بالديوانة.")}</p>
  <p>{L('Publié par <b>Clicvia</b> (<a href="https://clicvia.com/" rel="noopener">clicvia.com</a>), qui réunit des services pratiques et gratuits pour la Tunisie. Pour nous écrire : le formulaire « Votre avis » en bas de l’accueil.',
        'ينشره ' + ISO("Clicvia") + ' (<a href="https://clicvia.com/ar/" rel="noopener">clicvia.com</a>)، الذي يجمع خدمات عملية مجانية لتونس. لتكتب لنا: استمارة « رأيك » في أسفل الصفحة الرئيسية.')}</p>
</section>
<section class="carte" id="credits-photos">
  <h2>{L("Crédits des photos", "حقوق الصور")}</h2>
  <ul class="sources">{"".join(f'<li data-photo="{E(MOSAIQUE)} {E(MOSAIQUE_MOBILE)}">{L(E(ph["sujet_fr"]) + " (mosaïque, " + ph["tuile"] + ", recadrée)", ph["sujet_ar"])} — {L("photo", "صورة")} : <b>{E(ph["auteur"])}</b>, {L("licence", "رخصة")} <a href="{E(ph["licence_url"])}" rel="noopener license">{E(ph["licence"])}</a>, <a href="{E(ph["source_url"])}" rel="noopener">Wikimedia Commons</a>.</li>' for ph in PHOTOS)}</ul>
</section>"""
    titre = "Comment fonctionne le site ? | Alertes appels d'offres Tunisie"
    desc = "Comment fonctionne Alertes appels d'offres Tunisie : d'où viennent les annonces (portail officiel de la HAICOP, Douane), comment s'en servir, chaque fonction, gratuit et payant, vos données."
    pages.append(("a-propos/", page("a-propos/", "../", titre, desc, hero, contenu, v, etat)))

    # ---- comment répondre à un appel d'offres (30/12/2026, demande d'Ahmed : « comme le guide d'inscription du site des concours »)
    # Faits lus le 30/12/2026 : kit officiel TUNEPS (kit.tuneps.tn), décret n° 2014-1039, guide général des marchés publics (2015).
    # Ce qui n'est pas écrit dans ces textes est marqué « à vérifier » : jamais deviné.
    AV = L("à vérifier", "يُرجى التثبّت")
    def etape(n, titre_fr, titre_ar, fr, ar):
        return (f'<section class="carte guide-etape" id="etape-{n}"><h2>{L(f"{n}. {titre_fr}", f"{ISO(n)}. {titre_ar}")}</h2>'
                f'<ul data-l="fr">{fr}</ul><ul data-l="ar">{ar}</ul></section>')
    hero = f"""{fil("../", "Comment répondre", "كيفية المشاركة")}
    <h1>{L("Comment répondre à un appel d'offres public en Tunisie", "كيفية المشاركة في طلب عروض عمومي في تونس")}</h1>"""
    contenu = "\n".join([
      etape(1, "Avant tout : RNE et certificat électronique", "قبل كل شيء: السجل الوطني والشهادة الإلكترونية",
        "<li>Votre entreprise doit être inscrite au <b>Registre national des entreprises (RNE)</b> et avoir son numéro d'affiliation CNSS.</li>"
        "<li>Commandez un <b>certificat de signature électronique ID-Trust</b> sur le site de TunTrust (ecert.tuntrust.tn) : compte, formulaire, pièces jointes, paiement en ligne, code PIN reçu par e-mail, retrait du certificat au bureau de poste choisi.</li>"
        "<li>Sans ce certificat, impossible de s'inscrire, de se connecter ni d'envoyer une offre sur TUNEPS.</li>",
        f"<li>يجب أن تكون مؤسستك مسجّلة في <b>السجل الوطني للمؤسسات</b> ولها رقم انخراط في الصندوق الوطني للضمان الاجتماعي.</li>"
        f"<li>اطلب <b>شهادة إمضاء إلكتروني {ISO('ID-Trust')}</b> من موقع {ISO('TunTrust')} ({ISO('ecert.tuntrust.tn')}): حساب، استمارة، وثائق، دفع عبر الإنترنت، رمز {ISO('PIN')} بالبريد الإلكتروني، ثم تسلّم الشهادة من مكتب البريد الذي تختاره.</li>"
        f"<li>دون هذه الشهادة لا يمكن التسجيل ولا الدخول ولا إرسال عرض على منظومة {ISO('TUNEPS')}.</li>"),
      etape(2, "S'inscrire sur TUNEPS", "التسجيل في منظومة TUNEPS".replace("TUNEPS", ISO("TUNEPS")),
        "<li>Sur tuneps.tn, menu <b>« Inscription des fournisseurs »</b> : remplissez la demande (identifiant unique, CNSS, premier responsable, agréments, e-mail professionnel), cochez « J'accepte », puis <b>signez la demande avec votre certificat</b> (l'enregistrer seulement ne l'envoie pas).</li>"
        "<li>Envoyez ensuite les pièces à l'unité TUNEPS : fiche de demande signée et cachetée, copie récente du RNE, CIN du premier responsable, procuration légalisée si le certificat est à une autre personne, CIN du détenteur du certificat, agréments. Par e-mail (fournisseur.tuneps@pm.gov.tn), par la poste ou sur place, à Tunis.</li>"
        "<li>Demande <b>« Approuvée »</b> : enregistrez votre certificat dans TUNEPS. « Refusée » : corrigez selon le motif. Le délai de validation n'est pas indiqué : <b>inscrivez-vous bien avant la date limite</b>.</li>"
        "<li>Groupement d'entreprises : <b>chaque membre</b> doit être inscrit sur TUNEPS et avoir son certificat.</li>",
        f"<li>في موقع {ISO('tuneps.tn')}، القائمة <b>«تسجيل المزوّدين»</b>: املأ الطلب (المعرّف الوحيد، الضمان الاجتماعي، المسؤول الأول، الرخص، البريد المهني)، ثم <b>أمضِ الطلب بشهادتك</b> (الحفظ وحده لا يرسله).</li>"
        f"<li>أرسل بعدها الوثائق إلى وحدة {ISO('TUNEPS')}: بطاقة الطلب ممضاة ومختومة، نسخة حديثة من السجل الوطني، بطاقة تعريف المسؤول الأول، توكيل معرّف بالإمضاء إن كانت الشهادة لشخص آخر، بطاقة تعريف صاحب الشهادة، الرخص. بالبريد الإلكتروني ({ISO('fournisseur.tuneps@pm.gov.tn')}) أو بالبريد أو مباشرة بتونس.</li>"
        f"<li>إذا كان الطلب <b>«مقبولًا»</b>: سجّل شهادتك في المنظومة. «مرفوض»: صحّح حسب السبب. مدة القبول غير مذكورة: <b>سجّل قبل آخر أجل بوقت كافٍ</b>.</li>"
        f"<li>تجمّع مؤسسات: <b>كل عضو</b> يجب أن يكون مسجّلًا وله شهادته.</li>"),
      etape(3, "Trouver l'appel d'offres et lire la fiche officielle", "إيجاد طلب العروض وقراءة البطاقة الرسمية",
        "<li>Cherchez par métier et par gouvernorat sur ce site, puis ouvrez la <b>fiche officielle</b> : objet, date limite, caution, conditions.</li>"
        "<li>Le <b>cahier des charges</b> se retire selon les indications de la fiche officielle (en général sur TUNEPS). Lisez-le en entier : c'est lui qui fixe les pièces à fournir.</li>"
        "<li>Une question ? TUNEPS permet de demander des éclaircissements à l'acheteur.</li>",
        "<li>ابحث حسب الاختصاص والولاية في هذا الموقع، ثم افتح <b>البطاقة الرسمية</b>: الموضوع، آخر أجل، الضمان، الشروط.</li>"
        f"<li>يُسحب <b>كراس الشروط</b> حسب ما تذكره البطاقة الرسمية (عادة من منظومة {ISO('TUNEPS')}). اقرأه كاملًا: هو الذي يحدّد الوثائق المطلوبة.</li>"
        f"<li>عندك سؤال؟ تسمح المنظومة بطلب توضيحات من المشتري.</li>"),
      etape(4, "La caution provisoire", "الضمان الوقتي",
        "<li>C'est une garantie bancaire qui montre le sérieux de votre offre. Son <b>montant et sa durée de validité sont fixés par le cahier des charges</b> (le guide général des marchés publics parle de 0,5 % à 1,5 % du montant estimé du marché).</li>"
        "<li>Si votre banque est adhérente à TUNEPS, la caution peut être faite en ligne ; sinon, suivez ce que dit le cahier des charges (envoi papier). Une caution absente à l'ouverture des offres = <b>offre rejetée</b>.</li>"
        f"<li>Elle est rendue aux entreprises non retenues ; le titulaire la récupère après la caution définitive. Cas de dispense (bureaux d'études…) : {AV} dans le cahier des charges.</li>",
        "<li>هو ضمان بنكي يثبت جدية عرضك. <b>مبلغه ومدة صلوحيته يحدّدهما كراس الشروط</b> (الدليل العام للصفقات العمومية يذكر من ⁦0,5⁩ إلى ⁦1,5⁩ بالمائة من المبلغ التقديري للصفقة).</li>"
        f"<li>إذا كان بنكك منخرطًا في منظومة {ISO('TUNEPS')} يمكن إعداد الضمان عبر الإنترنت؛ وإلا اتّبع ما يذكره كراس الشروط (إرسال ورقي). غياب الضمان عند فتح العروض = <b>رفض العرض</b>.</li>"
        f"<li>يُرجَع إلى المشاركين غير المقبولين؛ ويسترجعه صاحب الصفقة بعد تقديم الضمان النهائي. حالات الإعفاء (مكاتب الدراسات…): {L('à vérifier', 'يُرجى التثبّت')} في كراس الشروط.</li>".replace(L('à vérifier', 'يُرجى التثبّت'), "يُرجى التثبّت")),
      etape(5, "Préparer et envoyer l'offre sur TUNEPS", "إعداد العرض وإرساله عبر TUNEPS".replace("TUNEPS", ISO("TUNEPS")),
        "<li>Préparez tout AVANT : pièces administratives, <b>offre technique</b>, <b>offre financière</b> (le système calcule le total, le rabais et le montant après rabais), date de validité de l'offre.</li>"
        "<li>Joignez les pièces, cochez « J'accepte » (déclaration sur l'honneur) puis <b>« Envoyer »</b>. Attention : l'offre <b>n'est pas enregistrée avant l'envoi</b> et elle <b>ne s'envoie qu'une seule fois</b>.</li>"
        "<li>L'offre est cryptée à l'envoi et ne sera ouverte qu'au moment prévu pour l'ouverture des offres. Un e-mail confirme l'envoi. N'attendez pas la dernière heure : après la date limite, l'offre est rejetée.</li>",
        "<li>أعدّ كل شيء مسبقًا: الوثائق الإدارية، <b>العرض الفني</b>، <b>العرض المالي</b> (تحسب المنظومة المجموع والتخفيض والمبلغ بعده)، تاريخ صلوحية العرض.</li>"
        "<li>أضف الوثائق، اختر «أوافق» (تصريح على الشرف) ثم <b>«إرسال»</b>. انتبه: العرض <b>لا يُحفظ قبل الإرسال</b> و<b>يُرسل مرة واحدة فقط</b>.</li>"
        "<li>يُشفَّر العرض عند الإرسال ولا يُفتح إلا في الموعد المحدّد لفتح العروض. تصلك رسالة تأكيد بالبريد الإلكتروني. لا تنتظر الساعة الأخيرة: بعد آخر أجل يُرفض العرض.</li>"),
      etape(6, "Après l'envoi : résultats et réclamation", "بعد الإرسال: النتائج والاعتراض",
        "<li>Après l'ouverture des offres, les résultats se consultent dans l'onglet <b>« Résultats »</b> de TUNEPS.</li>"
        f"<li>Vous contestez ? Une réclamation peut être déposée au <b>COSEM</b> (comité de suivi et d'enquête des marchés publics) par le système TUNEPS. Délais et conditions : {AV} dans le décret n° 2014-1039.</li>",
        f"<li>بعد فتح العروض تُطّلع على النتائج في خانة <b>«النتائج»</b> بمنظومة {ISO('TUNEPS')}.</li>"
        f"<li>تعترض؟ يمكن تقديم شكوى إلى <b>لجنة متابعة الصفقات العمومية والتحقيق فيها</b> عبر المنظومة. الآجال والشروط: يُرجى التثبّت في الأمر عدد ⁦2014-1039⁩.</li>"),
      f"""<section class="carte" id="sources"><h2>{L("Sources officielles", "المصادر الرسمية")}</h2>
  <ul><li><a href="https://kit.tuneps.tn/" rel="noopener" target="_blank">{L("Kit officiel d'utilisation de TUNEPS (fournisseurs)", "دليل استعمال منظومة TUNEPS (المزوّدون)".replace("TUNEPS", ISO("TUNEPS")))}</a></li>
  <li><a href="https://www.tuntrust.tn/" rel="noopener" target="_blank">{L("TunTrust : certificat de signature électronique", "الوكالة الوطنية للمصادقة الإلكترونية: شهادة الإمضاء")}</a></li>
  <li><a href="https://www.marchespublics.gov.tn/" rel="noopener" target="_blank">{L("HAICOP : portail officiel des marchés publics", "الهيئة العليا للطلب العمومي: البوابة الرسمية")}</a></li>
  <li>{L("Décret n° 2014-1039 du 13 mars 2014 portant réglementation des marchés publics ; guide général des marchés publics (2015).", "الأمر عدد ⁦2014-1039⁩ المؤرخ في ⁦13⁩ مارس ⁦2014⁩ المتعلق بتنظيم الصفقات العمومية؛ الدليل العام للصفقات العمومية (⁦2015⁩).")}</li></ul>
  <p class="avert">{L("Ce guide est un résumé indicatif, lu sur les textes officiels le 30/12/2026. Seuls la fiche officielle et le cahier des charges font foi.", "هذا الدليل ملخص للإرشاد، قُرئ من النصوص الرسمية يوم ⁦30/12/2026⁩. البطاقة الرسمية وكراس الشروط هما المرجع الوحيد.")}</p></section>
<p class="guide-pro">{L("Pour ne rater aucun appel d'offres de votre métier :", "حتى لا يفوتك أي طلب عروض في اختصاصك:")} <a class="btn-pro" href="../abonnement/#inscription" data-clic="abonnement-guide">{L("Alertes Pro chaque matin sur Telegram", "تنبيهات Pro كل صباح على تيليغرام")}</a></p>""",
    ])
    titre = "Répondre à un appel d'offres public en Tunisie (TUNEPS)"
    desc = ("Les étapes pour répondre à un appel d'offres public en Tunisie : certificat TunTrust, inscription TUNEPS, caution provisoire, envoi de l'offre, résultats.")
    DESC_AR["comment-repondre/"] = "مراحل المشاركة في طلب عروض عمومي في تونس: الشهادة الإلكترونية، التسجيل في " + ISO("TUNEPS") + "، كراس الشروط، الضمان الوقتي، إرسال العرض، النتائج."
    pages.append(("comment-repondre/", page("comment-repondre/", "../", titre, desc, hero, contenu, v, etat)))

    # ---- publier un appel d'offres (entreprises privées, gratuit)
    hero = f"""{fil("../", "Publier un appel d'offres", "نشر طلب عروض")}
    <h1>{L("Publier un appel d'offres", "نشر طلب عروض")}</h1>
    <p class="intro">{L("Entreprise privée ? Publiez gratuitement votre appel d'offres : il apparaît sur le site après un contrôle automatique.", "مؤسسة خاصة؟ انشر طلب العروض مجانًا: يظهر في الموقع بعد مراقبة آلية.")}</p>"""
    if adr["formulaire"]:
        action = (f'<a class="btn-publier" id="btn-publier" href="{E(adr["formulaire"])}" target="_blank" rel="noopener">'
                  f'{L("Remplir le formulaire de publication", "املأ استمارة النشر")}</a>')
    else:
        action = (f'<p class="bientot-pub" id="btn-publier">{L("Bientôt : le formulaire de publication sera ouvert ici.", "قريبًا: ستُفتح استمارة النشر هنا.")}</p>')
    contenu = f"""<section class="carte comment-pass" id="comment-pass">
  <details class="comment-pli"><summary><h2>{L("Comment ça marche ?", "كيف يعمل؟")}</h2><span class="comment-n">{L("3 étapes", "⁦3⁩ خطوات")}</span></summary>
  <ol class="etapes" data-l="fr">
    <li>Vous remplissez le formulaire : entreprise, objet, métier, gouvernorat, <b>date limite</b>, contact.</li>
    <li>Un robot contrôle la demande (champs obligatoires, date limite à venir, pas de lien ni de publicité, pas de doublon).</li>
    <li>L'appel d'offres apparaît sur le site (accueil) dans les heures qui suivent, avec la mention <b>« Publié par l'entreprise — non vérifié par HAICOP »</b>, et disparaît après la date limite.</li>
  </ol>
  <ol class="etapes" data-l="ar">
    <li>تملأ الاستمارة: المؤسسة، الموضوع، الاختصاص، الولاية، <b>آخر أجل</b>، وسيلة الاتصال.</li>
    <li>يراقب برنامج آلي الطلب (الخانات الإجبارية، أجل لم يحن بعد، دون روابط أو إشهار، دون تكرار).</li>
    <li>يظهر طلب العروض في الموقع خلال ساعات مع عبارة <b>«نشرته المؤسسة — لم تتحقق منه الهيئة العليا للطلب العمومي»</b>، ويُحذف بعد آخر أجل.</li>
  </ol>
  {action}
  <p class="avert">{L("C'est gratuit. Les informations envoyées (dont le contact de l'entreprise) sont <b>publiées telles quelles</b> : n'indiquez que des coordonnées professionnelles. Les liens Internet ne sont pas acceptés.", "النشر مجاني. المعلومات المرسلة (ومنها وسيلة اتصال المؤسسة) <b>تُنشر كما هي</b>: لا تذكر إلا معطيات مهنية. الروابط غير مقبولة.")}</p>
  </details>
</section>
{section_prives(prives, "../")}"""
    titre = "Publier gratuitement un appel d'offres privé en Tunisie | Alertes appels d'offres"
    desc = ("Entreprises privées : publiez gratuitement votre appel d'offres en Tunisie. Contrôle automatique, publication rapide, "
            "mention « non vérifié par HAICOP ». نشر طلب عروض مجانًا.")
    pages.append(("publier/", page("publier/", "../", titre, desc, hero, contenu, v, etat)))

    # ---- ventes aux enchères publiques (Douane tunisienne)
    hero = f"""{fil("../", "Ventes aux enchères", "البيوعات بالمزاد")}
    <h1>{L("Ventes aux enchères publiques", "البيوعات بالمزاد العلني")}</h1>
    <p class="intro">{L(f"{len(encheres)} vente{'s' if len(encheres) > 1 else ''} aux enchères de la Douane tunisienne encore ouverte{'s' if len(encheres) > 1 else ''} (marchandises, véhicules, bétail…), triées par échéance. Source officielle : Douane tunisienne.",
                        f"{ISO(len(encheres))} بيع بالمزاد العلني للديوانة التونسية مفتوح (بضائع، عربات، مواشٍ…)، مرتبة حسب آخر أجل. المصدر الرسمي: الديوانة التونسية.")}</p>"""
    cartes_e = "\n".join(carte_enchere(x, "../") for x in encheres)
    contenu = f"""{recherche_seule()}
{liste_html(encheres, "../", jour, "Aucune vente aux enchères ouverte en ce moment. Revenez demain : la liste est mise à jour chaque jour.", "لا يوجد حاليًا بيع بالمزاد مفتوح. عُد غدًا: القائمة تُحيَّن يوميًا.",
            unite=("vente aux enchères ouverte", "ventes aux enchères ouvertes", "بيع بالمزاد مفتوح"), cartes_html=cartes_e)}
<section class="carte" style="margin-top:18px">
  <h2>{L("Source", "المصدر")}</h2>
  <p data-l="fr">Avis publiés par la <b>Douane tunisienne</b> sur sa page officielle <a href="{URL_DOUANE}" rel="noopener">« Ventes aux enchères publiques »</a>, lue une fois par jour. Chaque carte renvoie à l'avis officiel (PDF), seul à faire foi : conditions, lieu, caution et visite des lots y sont indiqués.</p>
  <p data-l="ar">إعلانات نشرتها <b>الديوانة التونسية</b> في صفحتها الرسمية <a href="https://www.douane.gov.tn/ar/ventes-aux-encheres-publiques_ar/" rel="noopener">«البيع بالمزاد العلني»</a>، تُقرأ مرة في اليوم. كل بطاقة مرفقة برابط الإعلان الرسمي، وهو المرجع الوحيد.</p>
  <p class="avert">{L("Ce site n'est pas officiel et n'est pas lié à la Douane. Vérifiez toujours l'avis officiel avant de participer.", "هذا الموقع ليس رسميًا ولا علاقة له بالديوانة. تثبّت دائمًا من الإعلان الرسمي قبل المشاركة.")}</p>
</section>"""
    titre = f"Ventes aux enchères publiques Tunisie (Douane) — {len(encheres)} ouvertes, consultation gratuite | Alertes appels d'offres"
    desc = ("Ventes aux enchères publiques de la Douane tunisienne encore ouvertes : marchandises, véhicules, bétail, avec échéance et lien "
            "vers l'avis officiel. Gratuit, sans inscription. البيوعات بالمزاد العلني للديوانة التونسية.")
    # plan Google B.1 (25/11/2026) : page MAIGRE tant qu'aucune vente n'est ouverte -> en ligne, mais noindex et hors du plan du site
    pages.append(("encheres/", page("encheres/", "../", titre, desc, hero, contenu, v, etat_encheres, indexer=bool(encheres))))

    # ---- Alertes Pro (abonnement payant) et ses conditions
    pages += pages_abonnement(adr, v, etat, vis, jour)

    # ---- Rapports du mois (18/10/2026, règle commune § 25) : chiffres tirés des annonces GRATUITES du site,
    # historique donnees/rapports.json (mois en cours recalculé, mois terminé figé ; robot/rapports.py)
    sys.path.insert(0, ICI)
    import rapports
    chemin_hist = os.path.join(dossier_donnees, "rapports.json")
    hist = rapports.charger_historique(chemin_hist)
    date_chiffres = min(maj[:10], jour) if maj else jour
    rapports.mettre_a_jour(hist, aos, rapports.charger_ventes(os.path.join(dossier_donnees, "encheres.json"), sys.modules[__name__]),
                           jour, date_chiffres, sys.modules[__name__])
    rapports.ecrire_historique(chemin_hist, hist)
    dates_pages = {}
    import apercus                                   # image d'aperçu PROPRE à chaque rapport (18/10/2026, Ahmed : Facebook montrait l'image du site)
    images = apercus.disponible()
    for chemin, contenu, date_chiffres_page, ap in rapports.construire_rapports(sys.modules[__name__], hist, v, etat, images=images):
        pages.append((chemin, contenu))
        dates_pages[chemin] = date_chiffres_page
        if ap:                                       # une seule image par page ; les anciennes (autres chiffres) sont effacées
            rel, titre_img, mois_img, chiffre, sous = ap
            dossier = os.path.join(sortie, chemin)
            for f in (os.listdir(dossier) if os.path.isdir(dossier) else []):
                if f.startswith("apercu-") and f.endswith(".jpg") and f != os.path.basename(rel):
                    os.remove(os.path.join(dossier, f))
            if not os.path.exists(os.path.join(sortie, rel)):
                apercus.fabriquer(os.path.join(sortie, rel), titre_img, mois_img, chiffre, sous)

    # sous-pages de rapport qui ne sont plus produites (ex. gouvernorat passé sous le minimum) : effacées,
    # sinon elles restent en ligne hors du plan du site (robot rouge du 01/11/2026 : 26 sous-pages)
    mois_faits = {c.split("/")[1] for c in dates_pages if c.startswith("rapports/") and c.count("/") >= 3}
    for mm_ in mois_faits:
        for t_ in ("gouvernorat", "metier"):
            base_ = os.path.join(sortie, "rapports", mm_, t_)
            for s_ in (os.listdir(base_) if os.path.isdir(base_) else []):
                if f"rapports/{mm_}/{t_}/{s_}/" not in dates_pages:
                    shutil.rmtree(os.path.join(base_, s_))

    # ---- écriture : UNE ADRESSE PAR LANGUE (08/11/2026, robot/langues.py) : <chemin> en français seul, ar/<chemin> en arabe seul
    LG.MIROIR.clear(); LG.MIROIR.update(c for c, _ in pages)
    for chemin, contenu in pages:
        fr, ar = LG.versions(contenu, chemin)
        for dossier, version in ((chemin, fr), ("ar/" + chemin, ar)):
            version, reste = separer_reste(version)          # accueil léger (19/11/2026) : reste de la liste à part
            ecrire(sortie, dossier + "index.html", version)
            if reste is not None:
                ecrire(sortie, dossier + "liste.json", json.dumps({"html": reste}, ensure_ascii=False, separators=(",", ":")))
            elif os.path.exists(os.path.join(sortie, dossier + "liste.json")):
                os.remove(os.path.join(sortie, dossier + "liste.json"))
    brancher_ds_disque(sortie)   # clicvia-ds (§ 91) : anciennes pages du disque comprises
    LG.nettoyer(sortie)                      # page arabe sans page française du jour = retirée
    # pages vidéo (video/) tirées de la page À propos : mêmes en-tête, pied, CSP et ?v= (tools/page_video.py)
    sys.path.insert(0, os.path.join(RACINE_SITE, "tools"))
    from page_video import pages_video
    with open(os.path.join(RACINE_SITE, "tools", "page_video.json"), encoding="utf-8") as fv:
        videos = pages_video(sortie, json.load(fv))
    # plan du site (25/11/2026, plan Google) : B.1 une page en noindex n'y est jamais ; B.2 date = dernier VRAI changement de chaque
    # page (robot/lastmod.py, mémoire donnees/lastmod.json : empreinte sans dates, ?v= ni compte à rebours), jamais « aujourd'hui » pour
    # tout ; un rapport du mois garde la date de ses chiffres
    import lastmod as LM
    noindex = lambda c: re.search(r'<meta name="robots" content="[^"]*noindex', open(os.path.join(sortie, c + "index.html"), encoding="utf-8").read())
    adresses_sm = [(c, c) for c, _ in pages] + [("ar/" + c, c) for c, _ in pages] + [(c, c) for c in videos]
    adresses_sm = [(a, c) for a, c in adresses_sm if os.path.exists(os.path.join(sortie, a + "index.html")) and not noindex(a)]
    compte_a_rebours = [re.compile(r'<small class="reste">.*?</small>', re.S), re.compile(r'data-panne="\d"'), re.compile(r'<div class="alerte-panne[^"]*" id="alerte-panne"[^>]*>.*?</div>', re.S), re.compile(r"\((?:encore \d+ jours|demain|aujourd’hui)\)")]
    DATES = LM.dates(sortie, [a + "index.html" for a, _ in adresses_sm], jour, "donnees/lastmod.json", compte_a_rebours)
    # LANGUES.LIENS (10/12/2026) : chaque page à deux langues porte ses xhtml:link fr / ar / x-default (mêmes adresses que le <head>)
    a_deux_langues = {c for c, _ in pages}
    sitemap = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for a, c in adresses_sm:
        alt = "".join(f'<xhtml:link rel="alternate" hreflang="{h}" href="{u}"/>' for h, u in (
            ("fr", URL_SITE + c), ("ar", URL_SITE + "ar/" + c), ("x-default", URL_SITE + c))) if c in a_deux_langues else ""
        sitemap.append(f"  <url><loc>{URL_SITE}{a}</loc><lastmod>{dates_pages.get(c) or DATES.get(a + 'index.html') or jour}</lastmod>{alt}</url>")
    sitemap.append("</urlset>")
    ecrire(sortie, "sitemap.xml", "\n".join(sitemap) + "\n")
    print(f"  {len(pages)} pages, {len(vis)} appels d'offres ouverts (sur {len(aos)} en mémoire), "
          f"version {v}{', AVERTISSEMENT : ' + raison if panne else ''}")
    return 0


def main():
    p = argparse.ArgumentParser(description="Construit le site statique des appels d'offres.")
    p.add_argument("--donnees", default=os.path.join(RACINE_SITE, "donnees", "appels-offres.json"))
    p.add_argument("--sortie", default=RACINE_SITE)
    p.add_argument("--aujourdhui", default=dt.date.today().isoformat(), help="date du jour AAAA-MM-JJ (tests)")
    a = p.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if not DATE.match(a.aujourdhui):
        print("date invalide"); return 2
    print("Construction du site…")
    return construire(a.donnees, a.sortie, a.aujourdhui)


if __name__ == "__main__":
    sys.exit(main())
