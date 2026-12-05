import { test, expect, estIphone } from "./outils";
import type { APIRequestContext, Page } from "@playwright/test";

// Blocage par pays (plan-international.md §7bis, décision de Nick du 30/11/2026) : un livre protégé dans le
// pays du visiteur y répond 451, sans un mot de son texte ; jamais aux États-Unis (Google y explore le site).
// Le pays est simulé par l'en-tête `x-classiques-qa-pays`, permis hors production, ou en production avec la
// marque des tests (`x-classiques-qa`, variable QA_PAREFEU_MARQUE dans Vercel). Sans simulation, les tests se
// mettent de côté et le disent.
//
// Sujet : le premier livre de la liste servi aux États-Unis. Verdicts réels de `books.droits.pays` (30/11/2026,
// src/droits_pays.py) : Colette, Simone Weil, Alain sont protégés en Côte d'Ivoire (vie + 99 ans), libres en
// France et aux États-Unis. Les pièces de Lorca, Unamuno, Quiroga (vie + 100 ans au Mexique) restent en liste
// pour le jour où leur verdict mexicain passe de « incertain » à « protégé ». BLOCAGE_SUJET en impose un autre :
// `CI /livres/colette/sido`.
type Sujet = { pays: string; chemin: string };
const CANDIDATS: Sujet[] = process.env.BLOCAGE_SUJET
  ? [{ pays: process.env.BLOCAGE_SUJET.split(" ")[0], chemin: process.env.BLOCAGE_SUJET.split(" ")[1] }]
  : [
      { pays: "CI", chemin: "/livres/colette/sido" },
      { pays: "CI", chemin: "/livres/colette/le-ble-en-herbe" },
      { pays: "CI", chemin: "/livres/simone-weil/l-enracinement" },
      { pays: "CI", chemin: "/livres/alain/propos-sur-le-bonheur" },
      { pays: "MX", chemin: "/es/libros/lorca/la-casa-de-bernarda-alba" },
      { pays: "MX", chemin: "/es/libros/unamuno/san-manuel-bueno-martir" },
    ];

/** Ce que la page de blocage affiche, dans la langue de l'adresse (lib/blocageI18n.ts, noms de pays par Intl). */
const ATTENDU: Record<string, { h1: string; pays: Record<string, string> }> = {
  fr: { h1: "Ce livre n’est pas disponible dans votre pays", pays: { CI: "Côte d’Ivoire", MX: "Mexique" } },
  en: { h1: "This book is not available in your country", pays: { CI: "Côte d’Ivoire", MX: "Mexico" } },
  es: { h1: "Este libro no está disponible en tu país", pays: { CI: "Côte d’Ivoire", MX: "México" } },
};
const langueDe = (chemin: string) => (/^\/(en|es)\//.exec(chemin)?.[1] ?? "fr");

const marque = process.env.QA_PAREFEU_MARQUE;
const pays = (code: string): Record<string, string> => ({ "x-classiques-qa-pays": code, ...(marque ? { "x-classiques-qa": marque } : {}) });

test.beforeEach(({}, info) => { test.skip(estIphone(info.project.name), "ne dépend pas de l'appareil"); });

async function simulationActive(request: APIRequestContext): Promise<boolean> {
  const r = await request.get("/api/blocage", { headers: pays("MX") });
  if (!r.ok()) return false;
  const j = (await r.json()) as { pays?: string; simule?: boolean };
  return j.simule === true && j.pays === "MX";
}

async function sujet(request: APIRequestContext): Promise<Sujet | null> {
  for (const s of CANDIDATS) {
    const r = await request.get(s.chemin, { headers: pays("US"), maxRedirects: 0 });
    if (r.status() === 200) return s;
  }
  return null;
}

/** Une suite de mots du texte (lettres et espaces seulement, pour la chercher telle quelle dans le HTML). */
async function phraseDuTexte(page: Page): Promise<string> {
  const texte = await page.locator(".sec-body").first().innerText();
  for (const ligne of texte.split("\n")) {
    const m = ligne.match(/[\p{L}]+(?: [\p{L}]+){5,}/u);
    if (m && m[0].length >= 30) return m[0];
  }
  throw new Error("aucune phrase assez longue dans la section");
}

test("un livre protégé dans un pays y répond 451 sans son texte, et reste servi aux États-Unis et en France", async ({ page, request }) => {
  test.skip(!(await simulationActive(request)), "simulation de pays inactive ici (QA_PAREFEU_MARQUE absente de Vercel ?)");
  const s = await sujet(request);
  test.skip(!s, "aucun des livres protégés de la liste n'est en ligne");
  const chemin = s!.chemin;
  const langue = langueDe(chemin);

  // États-Unis : le livre et une section, avec leur texte.
  await page.setExtraHTTPHeaders(pays("US"));
  const us = await page.goto(chemin);
  expect(us!.status()).toBe(200);
  const section = await page.locator("#sommaire a").first().getAttribute("href");
  expect(section, "le livre a un sommaire de sections").toBeTruthy();
  await page.goto(section!);
  const phrase = await phraseDuTexte(page);

  // Pays protégé : la page de blocage, sur le livre comme sur la section, sans une phrase du texte.
  for (const adresse of [chemin, section!]) {
    const r = await request.get(adresse, { headers: pays(s!.pays), maxRedirects: 0 });
    expect(r.status(), adresse).toBe(451);
    expect(r.headers()["cache-control"]).toContain("no-store");
    const html = await r.text();
    expect(html).not.toContain(phrase);
    expect(html).toMatch(/<meta name="robots" content="noindex/);
  }
  await page.setExtraHTTPHeaders(pays(s!.pays));
  const bloque = await page.goto(chemin);
  expect(bloque!.status()).toBe(451);
  await expect(page.locator("html")).toHaveAttribute("lang", langue);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ATTENDU[langue].h1);
  await expect(page.locator("main")).toContainText(ATTENDU[langue].pays[s!.pays]);
  await expect(page.locator("form[data-blocage-formulaire]")).toBeVisible();
  await expect(page.locator(".sec-body")).toHaveCount(0);
  // Le texte ne passe pas non plus par la recherche.
  const recherche = await request.get(`/api/search?q=${encodeURIComponent(phrase.split(" ").slice(0, 3).join(" "))}&langue=${langue}`, { headers: pays(s!.pays) });
  const livre = chemin.split("/").pop()!;
  expect(((await recherche.json()) as { booksSearched: string[] }).booksSearched).not.toContain(livre);

  // France : servi, avec son texte.
  const fr = await request.get(section!, { headers: pays("FR") });
  expect(fr.status()).toBe(200);
  expect(await fr.text()).toContain(phrase);
});

// Tranches de texte statiques de la liseuse (`/livres-data/<id>/…json`, scripts/build-book-chunks.mjs) : le
// middleware y passe hors des États-Unis et bloque celles d'un livre protégé dans le pays du visiteur. Le blocage
// vient avant la lecture du fichier : une adresse de tranche devinée répond 451 aussi.
test("les tranches de texte d'un livre bloqué dans un pays y répondent 451, pas aux États-Unis", async ({ request }) => {
  test.skip(!(await simulationActive(request)), "simulation de pays inactive ici (QA_PAREFEU_MARQUE absente de Vercel ?)");
  const s = await sujet(request);
  test.skip(!s, "aucun des livres protégés de la liste n'est en ligne");
  const chemin = s!.chemin;
  // Une adresse /en ou /es porte le slug sans suffixe de langue : l'identifiant est `<slug>-<langue>` ou `<slug>`.
  const slug = chemin.split("/").pop()!;
  const langue = langueDe(chemin);
  const ids = langue === "fr" ? [slug] : [`${slug}-${langue}`, slug];
  let bloque: string | null = null;
  for (const id of ids) {
    const r = await request.get(`/livres-data/${id}/qa-blocage.json`, { headers: pays(s!.pays), maxRedirects: 0 });
    if (r.status() === 451) { bloque = id; expect(r.headers()["cache-control"]).toContain("no-store"); break; }
  }
  expect(bloque, `une tranche de ${ids.join(" ou ")} répond 451 (${s!.pays})`).toBeTruthy();
  // États-Unis : le middleware ne bloque jamais (fichier absent : 404, pas 451).
  const us = await request.get(`/livres-data/${bloque}/qa-blocage.json`, { headers: pays("US"), maxRedirects: 0 });
  expect(us.status()).not.toBe(451);
  // Une vraie tranche, si la page du livre en annonce une (gros livres seulement) : servie aux États-Unis, 451 au Mexique.
  const html = await (await request.get(chemin, { headers: pays("US") })).text();
  const vraie = html.match(new RegExp(`/livres-data/${bloque}/[^"\\\\]+?\\.json`))?.[0];
  if (vraie) {
    expect((await request.get(vraie, { headers: pays("US") })).status()).toBe(200);
    expect((await request.get(vraie, { headers: pays(s!.pays) })).status()).toBe(451);
  }
});

test("le formulaire de la page de blocage refuse un envoi de robot", async ({ request }) => {
  const json = { accept: "application/json" };
  // Sans jeton (robot qui poste à l'aveugle) : refusé, quel que soit le pays.
  const aveugle = await request.post("/api/blocage", { form: { message: "Bonjour", site_web: "" }, headers: json });
  expect(aveugle.status()).toBe(400);

  test.skip(!(await simulationActive(request)), "simulation de pays inactive ici (QA_PAREFEU_MARQUE absente de Vercel ?)");
  const s = await sujet(request);
  test.skip(!s, "aucun des livres protégés de la liste n'est en ligne");
  const chemin = s!.chemin;
  const page = await (await request.get(chemin, { headers: pays(s!.pays) })).text();
  const jeton = page.match(/name="jeton" value="([^"]+)"/)?.[1];
  expect(jeton, "la page de blocage porte un jeton").toBeTruthy();

  // Envoi immédiat (moins de 3 s après l'affichage) : refusé.
  const pressé = await request.post("/api/blocage", { form: { jeton: jeton!, message: "Test de robot pressé", site_web: "" }, headers: { ...json, ...pays(s!.pays) } });
  expect(pressé.status()).toBe(400);
  // Pot de miel rempli, même après le délai : refusé.
  await new Promise((r) => setTimeout(r, 3500));
  const piege = await request.post("/api/blocage", { form: { jeton: jeton!, message: "Test de robot", site_web: "https://spam.example" }, headers: { ...json, ...pays(s!.pays) } });
  expect(piege.status()).toBe(400);
  // Jeton forgé : refusé.
  const forge = await request.post("/api/blocage", { form: { jeton: `${jeton!.split(".")[0]}.AAAA`, message: "Test de robot", site_web: "" }, headers: { ...json, ...pays(s!.pays) } });
  expect(forge.status()).toBe(400);
  // Aucune de ces réponses ne mène au livre.
  for (const r of [pressé, piege, forge]) expect(await r.text()).not.toContain(chemin);
});
