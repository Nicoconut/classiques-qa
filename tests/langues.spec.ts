import { test, expect } from "./outils";
import type { Page } from "@playwright/test";
import fs from "node:fs";

/**
 * Pages /en et /es : aucun libellé d'interface français (décision Nick du 30/11/2026 : « il ne faut pas masquer ce
 * qui n'est pas traduit, il faut simplement traduire »), `html lang` juste, sélecteur de langue.
 *
 * Les libellés viennent du dictionnaire unique (web/src/lib/i18n/fr), par `node web/scripts/libelles-fr.mjs >
 * qa/regression/tests/libelles-fr.json` : morceaux fixes d'au moins deux mots, absents de l'anglais et de
 * l'espagnol de la même clé. Le texte du livre (lignes de la liseuse, corps des sections, sommaire) est exclu.
 */
const LIBELLES = (JSON.parse(fs.readFileSync(new URL("./libelles-fr.json", import.meta.url), "utf8")) as string[]).map((l) => l.normalize("NFC"));

/** Texte visible et attributs lus par un lecteur ou un lecteur d'écran, hors texte du livre. */
async function texteInterface(page: Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-line-content], .sec-body, #sommaire, script, style, noscript, template").forEach((n) => n.remove());
    const attrs = Array.from(clone.querySelectorAll("[aria-label], [title], [placeholder], [alt]"))
      .flatMap((n) => ["aria-label", "title", "placeholder", "alt"].map((a) => n.getAttribute(a) ?? ""));
    const meta = [document.title, document.querySelector('meta[name="description"]')?.getAttribute("content") ?? ""];
    return [clone.innerText, ...attrs, ...meta].join("\n").replace(/[  ]/g, " ").replace(/[ \t]+/g, " ").normalize("NFC");
  });
}

async function sansFrancais(page: Page, ou: string) {
  const texte = await texteInterface(page);
  const trouves = LIBELLES.filter((l) => texte.includes(l));
  expect(trouves, `libellés français sur ${ou}`).toEqual([]);
}

for (const [locale, seg] of [
  ["en", { books: "books", search: "search", signin: "sign-in", favorites: "favorites", corpora: "corpora", summaries: "summaries", short: "read-in-20-minutes", prefs: "email-preferences", excerpt: "excerpt", q: "love" }],
  ["es", { books: "libros", search: "buscar", signin: "iniciar-sesion", favorites: "favoritos", corpora: "corpus", summaries: "resumenes", short: "leer-en-20-minutos", prefs: "preferencias-email", excerpt: "extracto", q: "amor" }],
] as const) {
  const pages: [string, string, number][] = [
    ["accueil", `/${locale}/`, 200],
    ["recherche", `/${locale}/${seg.search}?q=${seg.q}`, 200],
    ["connexion", `/${locale}/${seg.signin}`, 200],
    ["favoris (sans compte → connexion)", `/${locale}/${seg.favorites}`, 200],
    ["corpus (sans compte → connexion)", `/${locale}/${seg.corpora}`, 200],
    ["tous les résumés", `/${locale}/${seg.summaries}`, 200],
    ["lire en 20 minutes", `/${locale}/${seg.short}`, 200],
    ["préférences email", `/${locale}/${seg.prefs}`, 200],
    ["page introuvable", `/${locale}/${seg.books}/personne/rien`, 404],
  ];
  for (const [nom, adresse, statut] of pages) {
    test(`${locale} : ${nom} — langue et aucun libellé français`, async ({ page }) => {
      const res = await page.goto(adresse);
      expect(res?.status()).toBe(statut);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await sansFrancais(page, adresse);
    });
  }

  test(`${locale} : menu, réglages de lecture et sélecteur de langue de l'accueil`, async ({ page }) => {
    await page.goto(`/${locale}/`);
    // Sélecteur de langue : chaque lien est écrit dans la langue qu'il propose et mène à son accueil.
    const langues = page.locator("nav[data-language-links] a");
    await expect(langues).toHaveCount(2);
    for (const a of await langues.all()) {
      const lang = await a.getAttribute("hreflang");
      expect(await a.getAttribute("lang")).toBe(lang);
      expect(await a.getAttribute("href")).toBe(lang === "fr" ? "/" : `/${lang}/`);
      expect(await a.textContent()).toBe({ fr: "Lire en français", en: "Read in English", es: "Leer en español" }[lang as "fr" | "en" | "es"]);
    }
    // Le menu ≡ et les réglages, ouverts : traduits eux aussi.
    await page.locator('[data-top-bar] button[aria-expanded]').last().click();
    await expect(page.getByRole("link", { name: locale === "en" ? "Sign in" : "Iniciar sesión", exact: true }).first()).toBeVisible();
    await sansFrancais(page, `menu de /${locale}/`);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: locale === "en" ? "Reading settings" : "Ajustes de lectura", exact: true }).first().click();
    await sansFrancais(page, `réglages de /${locale}/`);
  });

  test(`${locale} : auteur, livre, section et extrait — langue et aucun libellé français`, async ({ page }) => {
    await page.goto(`/${locale}/`);
    const auteurs = await page.locator(`h2 a[href^="/${locale}/${seg.books}/"]`).evaluateAll((n) => n.map((a) => a.getAttribute("href")!));
    if (!auteurs.length) {
      expect(process.env.INTL_REQUIRE_BOOKS, "La démonstration doit proposer un livre").not.toBe("1");
      test.skip(true, "Aucun livre de cette langue n'est encore public");
      return;
    }
    await page.goto(auteurs[0]);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await sansFrancais(page, auteurs[0]);
    const livre = await page.locator(`a[href^="/${locale}/${seg.books}/"]`).evaluateAll((n) => n.map((a) => a.getAttribute("href")!)
      .find((h) => h.split("?")[0].split("/").filter(Boolean).length === 4 && !/\/(poems|poemas)$/.test(h)));
    expect(livre).toBeTruthy();
    await page.goto(livre!);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await sansFrancais(page, livre!);
    // Liens vers les autres langues de la même œuvre, s'il y en a : chacun dans sa langue.
    for (const a of await page.locator("nav[data-language-links] a").all()) {
      const lang = (await a.getAttribute("hreflang"))!;
      const href = (await a.getAttribute("href"))!;
      expect(lang === "fr" ? href.startsWith("/livres/") : href.startsWith(`/${lang}/`)).toBe(true);
    }
    // Pas d'attente quand le livre n'a pas de sommaire (nouvelle de Lovecraft, 03/12/2026) : getAttribute attendrait
    // le lien jusqu'à la fin du test (60 s), comme le fait déjà international.spec.ts avec count().
    const sommaire = page.locator("#sommaire a").first();
    const section = (await sommaire.count()) ? await sommaire.getAttribute("href") : null;
    if (section) {
      await page.goto(section);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await sansFrancais(page, section);
    }
    const extrait = `${new URL(page.url()).pathname}/${seg.excerpt}`;
    if (section) {
      const res = await page.goto(extrait);
      if (res?.status() === 200) await sansFrancais(page, extrait);
    }
  });
}
