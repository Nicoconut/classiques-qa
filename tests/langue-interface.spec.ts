import { test, expect, estIphone } from "./outils";
import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";

// Langue de l'interface séparée de la langue des livres (décision de Nick du 1/12/2026).
// - « Langue du site » (menu ≡ et pied de page) choisit l'interface : textes système, dates, durées, nombres.
//   Le choix vit dans le cookie `langue_site` ; la page se recharge à la même adresse.
// - Le sélecteur à drapeaux choisit les livres, sans changer l'interface.
// - Une page « croisée » (livres d'une langue, interface d'une autre) n'est jamais indexée : noindex (balise et
//   X-Robots-Tag), canonique vers la page native, absente des sitemaps, jamais liée. Sans cookie, rien ne change.
// - Le blocage par pays passe avant tout.
const COOKIE = "langue_site";
const LIVRE_FR = "/livres/flaubert/madame-bovary";
const SECTION_FR = "/livres/moliere/le-malade-imaginaire/acte-i-scene-iii";
const ACCROCHE = {
  fr: "Les livres les plus captivants de la littérature.",
  en: "The most gripping books in literature.",
  es: "Los libros más apasionantes de la literatura.",
} as const;

async function choisir(context: BrowserContext, baseURL: string, langue: "fr" | "en" | "es") {
  await context.addCookies([{ name: COOKIE, value: langue, url: baseURL }]);
}

async function cookieUi(context: BrowserContext): Promise<string | undefined> {
  return (await context.cookies()).find((c) => c.name === COOKIE)?.value;
}

/** Ouvre le menu ≡ de la page. */
async function ouvrirMenu(page: Page) {
  await page.getByRole("button", { name: "Menu" }).first().click();
}

test("le menu choisit la langue de l'interface ; l'adresse et les livres ne changent pas", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await ouvrirMenu(page);
  const groupe = page.getByRole("group", { name: "Langue du site" });
  await expect(groupe).toBeVisible();
  await expect(groupe.getByRole("button", { name: "Français" })).toHaveAttribute("aria-pressed", "true");
  await Promise.all([page.waitForEvent("load"), groupe.getByRole("button", { name: "English" }).click()]);

  await expect(page).toHaveURL((u) => u.pathname === "/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByText(ACCROCHE.en)).toBeVisible();
  expect(await cookieUi(context)).toBe("en");
  // Toujours les livres français : leurs liens restent les adresses françaises.
  await expect(page.locator(`a[href="${LIVRE_FR}"]`).first()).toBeAttached();
  await expect(page.locator('a[href^="/en/books/"]')).toHaveCount(0);
  // Le menu dit maintenant « Site language », avec « English » choisi.
  await ouvrirMenu(page);
  const groupeEn = page.getByRole("group", { name: "Site language" });
  await expect(groupeEn.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
});

test("l'interface choisie est gardée de page en page", async ({ page, context, baseURL }) => {
  await choisir(context, baseURL!, "en");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Livre français, interface anglaise : durée « hr », texte du livre marqué en français.
  await page.goto(SECTION_FR);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByText(/Read the whole book · \d+(\.\d)? (hr|min)/).first()).toBeVisible();
  await expect(page.locator(".sec-body").first()).toHaveAttribute("lang", "fr");
  // Lien « livre » du fil d'Ariane : navigation dans le site, toujours en anglais.
  await page.locator(`nav a[href="/livres/moliere/le-malade-imaginaire"]`).first().click();
  await expect(page).toHaveURL((u) => u.pathname === "/livres/moliere/le-malade-imaginaire");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("le pied de page choisit aussi la langue de l'interface", async ({ page, context }) => {
  await page.goto("/");
  const pied = page.locator("footer").getByRole("group", { name: "Langue du site" });
  await expect(pied).toBeVisible();
  await Promise.all([page.waitForEvent("load"), pied.getByRole("button", { name: "Español" }).click()]);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByText(ACCROCHE.es)).toBeVisible();
  await expect(page.locator("footer").getByRole("group", { name: "Idioma del sitio" })).toBeVisible();
  expect(await cookieUi(context)).toBe("es");
});

test("les drapeaux choisissent les livres et gardent l'interface : livres anglais, interface française", async ({ page, context }) => {
  await page.goto("/");
  const selecteur = page.locator("[data-language-selector]");
  await selecteur.locator("summary").click();
  await selecteur.locator('a[hreflang="en"]').click();
  await expect(page).toHaveURL((u) => u.pathname === "/en/");
  // Livres anglais (adresses /en/books/…), interface française.
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByText(ACCROCHE.fr)).toBeVisible();
  // Aucun livre français dans la liste : elle ne montre que des livres anglais (/en/books/…), et reste vide
  // tant qu'aucun livre anglais n'est public (le test avant push du 1/12 a tourné avant leur publication).
  const livresFr = await page.locator("a[href]").evaluateAll((liens) =>
    liens.filter((a) => /^\/livres\/[^/]+\/[^/]+\/?$/.test(new URL((a as HTMLAnchorElement).href).pathname)).length);
  expect(livresFr).toBe(0);
  expect(await cookieUi(context)).toBe("fr");
  // Le sélecteur de drapeaux dit toujours la langue des livres de la page.
  await expect(page.locator("[data-language-selector] summary")).toHaveText("Read in English");
});

test("livre français avec l'interface anglaise : page croisée", async ({ page, context, baseURL }) => {
  await choisir(context, baseURL!, "en");
  const reponse = await page.goto(LIVRE_FR);
  expect(reponse!.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${LIVRE_FR}$`));
  await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
  // Le texte du livre garde sa langue (lecteurs d'écran).
  await expect(page.locator('[lang="fr"]').filter({ hasText: /\p{L}{4,}/u }).first()).toBeAttached();
});

for (const cas of [
  { titre: "livre français, interface anglaise", chemin: LIVRE_FR, ui: "en" },
  { titre: "section française, interface espagnole", chemin: SECTION_FR, ui: "es" },
  { titre: "accueil anglais, interface française", chemin: "/en/", ui: "fr" },
] as const) {
  test(`page croisée (${cas.titre}) : noindex, canonique native, aucun lien vers la variante`, async ({ request }, info) => {
    test.skip(estIphone(info.project.name), "ne dépend pas de l'appareil");
    const r = await request.get(cas.chemin, { headers: { cookie: `${COOKIE}=${cas.ui}` } });
    expect(r.status()).toBe(200);
    expect(r.headers()["x-robots-tag"]).toContain("noindex");
    const html = await r.text();
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    const canonique = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    expect(canonique, "canonique").toBeTruthy();
    expect(new URL(canonique!).pathname).toBe(cas.chemin);
    expect(html).not.toMatch(/<link rel="alternate" hrefLang=/i);
    expect(html).toContain(`data-ui-lang="${cas.ui}"`);
    expect(html).not.toMatch(/href="[^"]*\/interface\//);
  });
}

test("sans préférence, la page native ne change pas : indexable, langue de l'adresse", async ({ request }, info) => {
  test.skip(estIphone(info.project.name), "ne dépend pas de l'appareil");
  // (La scène courte SECTION_FR est en noindex par choix, page « thin » : elle n'est pas dans cette liste.)
  for (const [chemin, langue] of [["/", "fr"], [LIVRE_FR, "fr"], ["/bibliographie/balzac", "fr"], ["/en/", "en"]] as const) {
    const r = await request.get(chemin);
    expect(r.status(), chemin).toBe(200);
    expect(r.headers()["x-robots-tag"], chemin).toBeUndefined();
    const html = await r.text();
    expect(html, chemin).toContain(`<html lang="${langue}"`);
    expect(html, chemin).not.toMatch(/<meta name="robots" content="noindex/);
    expect(html.match(/<link rel="canonical" href="([^"]+)"/)?.[1], chemin).toBeTruthy();
    // Pas de fournisseur de langue sur une page française (budgets de poids) ; /en/ a le sien.
    if (langue === "fr") expect(html, chemin).not.toContain("data-ui-lang");
  }
  // Une préférence égale à la langue de l'adresse ne fait pas de page croisée.
  const meme = await request.get("/", { headers: { cookie: `${COOKIE}=fr` } });
  expect(meme.headers()["x-robots-tag"]).toBeUndefined();
  expect(await meme.text()).not.toMatch(/<meta name="robots" content="noindex/);
});

test("les variantes croisées n'ont pas d'adresse à elles et sont absentes des sitemaps", async ({ request }, info) => {
  test.skip(estIphone(info.project.name), "ne dépend pas de l'appareil");
  const direct = await request.get(`/interface/en/fr${LIVRE_FR}`, { maxRedirects: 0 });
  expect(direct.status()).toBe(404);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Disallow: \/interface\//);
  const index = await (await request.get("/sitemap.xml")).text();
  expect(index).not.toContain("/interface");
  const sitemaps = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => /sitemap/i.test(u)).slice(0, 3);
  for (const s of sitemaps) expect(await (await request.get(new URL(s).pathname)).text(), s).not.toContain("/interface/");
});

// Dates des commentaires au format de l'interface (email74, P3 : « 30 nov., 21:43 » en français, au lieu de
// « Nov 30, 9:43pm »). Commentaire simulé (réponse de l'API remplacée), heure de Paris.
test.describe("dates des commentaires", () => {
  test.use({ timezoneId: "Europe/Paris" });
  const QUAND = Date.UTC(2026, 10, 30, 20, 43); // 30/11/2026, 21 h 43 à Paris
  const ATTENDU = { fr: /Lecteur QA · 30 nov\., 21:43/, en: /Lecteur QA · Nov 30, 9:43\sPM/, es: /Lecteur QA · 30 nov, 21:43/ } as const;

  async function simulerCommentaire(page: Page) {
    await page.route(/\/api\/comments\?bookId=/, (route) => {
      const bookId = new URL(route.request().url()).searchParams.get("bookId");
      return route.fulfill({
        json: { comments: [{ id: "qa-date-1", bookId, lineIdx: 20, charOffset: null, selectedText: "", contextPrefix: null, contextSuffix: null, commentText: "Commentaire du test des dates", authorName: "Lecteur QA", parentId: null, createdAt: QUAND }] },
      });
    });
  }

  for (const langue of ["fr", "en", "es"] as const) {
    test(`interface ${langue} : la fenêtre de commentaire date au format de la langue`, async ({ page, context, baseURL }) => {
      if (langue !== "fr") await choisir(context, baseURL!, langue);
      await simulerCommentaire(page);
      await page.goto(`${LIVRE_FR}?comment=qa-date-1`);
      await expect(page.locator("html")).toHaveAttribute("lang", langue);
      await expect(page.getByText(ATTENDU[langue]).last()).toBeVisible();
    });
  }
});

// Blocage par pays : passe avant la page croisée, jamais contourné par le cookie.
async function simulationActive(request: APIRequestContext): Promise<boolean> {
  const r = await request.get("/api/blocage", { headers: { "x-classiques-qa-pays": "MX", ...(process.env.QA_PAREFEU_MARQUE ? { "x-classiques-qa": process.env.QA_PAREFEU_MARQUE } : {}) } });
  if (!r.ok()) return false;
  const j = (await r.json()) as { simule?: boolean };
  return j.simule === true;
}

test("le blocage par pays s'applique aussi avec une autre interface", async ({ request }, info) => {
  test.skip(estIphone(info.project.name), "ne dépend pas de l'appareil");
  test.skip(!(await simulationActive(request)), "simulation de pays inactive ici");
  const marque = process.env.QA_PAREFEU_MARQUE ? { "x-classiques-qa": process.env.QA_PAREFEU_MARQUE } : {};
  let chemin: string | null = null;
  for (const c of ["/livres/colette/sido", "/livres/simone-weil/l-enracinement", "/livres/alain/propos-sur-le-bonheur"]) {
    if ((await request.get(c, { headers: { "x-classiques-qa-pays": "US", ...marque }, maxRedirects: 0 })).status() === 200) { chemin = c; break; }
  }
  test.skip(!chemin, "aucun livre protégé de la liste n'est en ligne");
  for (const ui of ["en", "es"]) {
    const r = await request.get(chemin!, { headers: { "x-classiques-qa-pays": "CI", cookie: `${COOKIE}=${ui}`, ...marque }, maxRedirects: 0 });
    expect(r.status(), `interface ${ui}`).toBe(451);
    expect(await r.text()).not.toContain("data-ui-lang");
  }
});
