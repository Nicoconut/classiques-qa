import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const charger = () => createRequire(import.meta.url)(SCRIPT_CHEMIN) as { fabriquer: (l: string) => [string, { type: string; sujet: string; html: string } | null][] };

// Emails aux lecteurs dans la langue du lecteur (1/12/2026, « traduire et localiser les emails »). Un test par
// type d'email et par langue : on fabrique l'email (sans base, sans envoi) avec des données inventées et on
// vérifie ce que voit le lecteur : langue du document, aucun mot français dans un email anglais ou espagnol,
// liens et pages dans sa langue (pas de programmes d'examen français), suivi des liens (utm), page des
// préférences de sa langue. Le français doit rester français.
//
// Ces tests lisent le code du site (web/) : ils tournent dans le dépôt du projet, pas dans le miroir public
// `classiques-qa` (où web/ n'existe pas) : ils s'y ignorent. Aucun navigateur n'est lancé.

const SCRIPT = fileURLToPath(new URL("../../../web/scripts/emails-parcours-apercu.ts", import.meta.url));
const SCRIPT_CHEMIN = SCRIPT;
test.skip(!existsSync(SCRIPT), "le code du site n'est pas là (miroir public)");

type Pret = { type: string; sujet: string; html: string };
const LANGUES = ["fr", "en", "es"] as const;
const TYPES = ["e1", "e1-sans-livre", "e2", "e2multi", "e3", "e4", "e5", "lettre", "r1", "r3",
  "accuse_signalement", "signalement_corrige", "signalement_verifie", "reponse_commentaire", "code_connexion"];

/** Mots qui n'existent qu'en français : leur présence dans un email anglais ou espagnol est un oubli de traduction. */
const FRANCAIS = /(?<![\p{L}])(bonjour|vous|votre|vos|voir|lire|répondez|répondre|confidentialité|gérer|sauver|signaler|signalement|des|les|est|pour|avec|dans|cette|mois|livres?|merci|nous|reçu|nouveaux?|programmes?|bac|plus lus|résumés?|gratuitement|texte intégral|conditions d.utilisation)(?![\p{L}])/iu;

const texteVisible = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ");
const liens = (html: string) => [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

for (const langue of LANGUES) {
  test.describe(`emails en ${langue}`, () => {
    let emails: Map<string, Pret | null>;
    test.beforeAll(async () => {
      const { fabriquer } = charger();
      emails = new Map(fabriquer(langue) as [string, Pret | null][]);
    });

    for (const nom of TYPES) {
      test(`${nom} : fabriqué, dans la langue, avec ses liens`, async ({}, info) => {
        test.skip(info.project.name !== "ordinateur", "aucun navigateur : une seule passe suffit");
        const pret = emails.get(nom);
        if (!pret) { expect(nom, "e1 avec programme seulement en français").toBe("e1prog"); return; }
        expect(pret.sujet.length).toBeGreaterThan(5);
        expect(pret.html).toMatch(new RegExp(`<html lang="${langue}"`));
        const texte = texteVisible(pret.html) + " " + pret.sujet;
        const trouves = texte.match(new RegExp(FRANCAIS.source, "giu")) ?? [];
        if (langue === "fr") {
          expect(texte).toMatch(/Bonjour/);
        } else {
          expect(trouves, `mots français dans l'email ${nom} (${langue})`).toEqual([]);
          expect(pret.html, "typographie française dans un email étranger").not.toMatch(/&nbsp;[:;?!]/);
        }
        const aSuivre = liens(pret.html).filter((h) => h.startsWith("https://classiques.app"));
        expect(aSuivre.length).toBeGreaterThan(5);
        for (const h of aSuivre) {
          const u = new URL(h);
          const prefs = /\/(preferences-email|en\/email-preferences|es\/preferencias-email)$/.test(u.pathname);
          if (!prefs) {
            expect(u.searchParams.get("utm_source"), h).toBe("email");
            expect(u.searchParams.get("utm_medium"), h).toBe("email");
            expect(u.searchParams.get("utm_campaign"), h).toBe(pret.type);
            expect(u.searchParams.get("utm_content"), h).toBeTruthy();
          }
          if (langue !== "fr") {
            // Pas une page française : tout lien est sous /en/ ou /es/ (ou « Une idée ? », qui prend la langue en paramètre).
            expect(u.pathname.startsWith(`/${langue}/`) || u.pathname === `/${langue}` || u.pathname === "/idees", h).toBe(true);
            expect(u.pathname, "programme d'examen français dans un email étranger").not.toMatch(/programmes|resumes/);
          }
        }
        // Page de préférences dans la langue de l'email.
        const prefs = liens(pret.html).filter((h) => /preferences-email|email-preferences|preferencias-email/.test(h));
        if (nom !== "code_connexion") expect(prefs.length, "lien de préférences").toBeGreaterThan(0);
        const attendu = { fr: "/preferences-email", en: "/en/email-preferences", es: "/es/preferencias-email" }[langue];
        for (const h of prefs) expect(new URL(h).pathname).toBe(attendu);
        // Conditions et confidentialité de la langue.
        const legal = { fr: ["/conditions", "/confidentialite"], en: ["/en/terms", "/en/privacy"], es: ["/es/terminos", "/es/privacidad"] }[langue];
        for (const p of legal) expect(aSuivre.some((h) => new URL(h).pathname === p), p).toBe(true);
      });
    }
  });
}

test("e1 pour un programme d'examen : français seulement", async ({}, info) => {
  test.skip(info.project.name !== "ordinateur", "une seule passe");
  const { fabriquer } = charger();
  const parLangue = Object.fromEntries(LANGUES.map((l) => [l, new Map(fabriquer(l) as [string, Pret | null][])]));
  expect(parLangue.fr.get("e1prog")?.html).toMatch(/Vous préparez un examen/);
  expect(parLangue.en.has("e1prog")).toBe(false);
  expect(parLangue.es.has("e1prog")).toBe(false);
});

test("anglais et espagnol : le pied propose les fonctions qui existent dans la langue", async ({}, info) => {
  test.skip(info.project.name !== "ordinateur", "une seule passe");
  const { fabriquer } = charger();
  for (const langue of ["en", "es"] as const) {
    const e1 = new Map(fabriquer(langue) as [string, Pret | null][]).get("e1")!;
    // Ni résumés « catalogue », ni programmes d'examen : ils n'existent pas (encore) dans la langue.
    expect(liens(e1.html).some((h) => /\/(resumes|summaries|resumenes)|programmes/.test(h) && !/\/summary|\/resumen/.test(h))).toBe(false);
  }
});
