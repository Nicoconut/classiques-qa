import { test, expect } from "./outils";

// Parcours /en et /es (plan-international.md §2, §7bis). Interface entièrement traduite depuis le 30/11/2026 :
// même accueil, même liseuse, mêmes encarts que le français (« on traduit, on ne masque pas »). Les libellés
// français absents des pages étrangères sont vérifiés à part (langues.spec.ts).
for (const [locale, segment] of [["en", "books"], ["es", "libros"]] as const) {
  test(`${locale} : accueil public, langue HTML et canonique propres`, async ({ page, request }) => {
    const response = await request.get(`/${locale}/`);
    expect(response.status()).toBe(200);
    // Vérifier aussi le HTML serveur : une correction après hydratation ne suffit pas.
    expect(await response.text()).toMatch(new RegExp(`<html[^>]+lang="${locale}"`));
    await page.goto(`/${locale}/`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Classiques.app");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/${locale}/$`));
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute("href", /\/en\/$/);
    await expect(page.locator('link[rel="alternate"][hreflang="es"]')).toHaveAttribute("href", /\/es\/$/);
    expect(new URL((await page.locator('link[rel="alternate"][hreflang="x-default"]').getAttribute("href"))!).pathname).toBe("/");
    // Le catalogue ne propose que les routes de sa langue.
    const links = await page.locator(`a[href*="/${segment}/"], a[href^="/livres/"], a[href^="/bibliographie/"]`)
      .evaluateAll((nodes) => nodes.map((a) => a.getAttribute("href")));
    expect(links.every((href) => href?.startsWith(`/${locale}/${segment}/`))).toBe(true);
  });

  test(`${locale} : catalogue → auteur → livre → section, réglages et retour`, async ({ page, request }) => {
    await page.goto(`/${locale}/`);
    const author = page.locator(`h2 a[href^="/${locale}/${segment}/"]`).first();
    if (await author.count() === 0) {
      // Le premier lot peut n'avoir aucun livre publié ; la démonstration locale rend ce test obligatoire.
      expect(process.env.INTL_REQUIRE_BOOKS, "La démonstration doit proposer un livre").not.toBe("1");
      test.skip(true, "Aucun livre de cette langue n'est encore public");
      return;
    }
    await author.click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/${segment}/[^/]+$`));
    const href = await page.locator(`a[href^="/${locale}/${segment}/"]`).evaluateAll((nodes) => nodes.map((a) => a.getAttribute("href")!)
      .find((h) => h.split("?")[0].split("/").filter(Boolean).length === 4 && !/\/(poems|poemas)$/.test(h)));
    expect(href, "un lien vers un livre de l'auteur").toBeTruthy();
    await page.goto(href!);
    const bookUrl = page.url();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const canonical = page.locator('link[rel="canonical"]');
    await expect.poll(async () => new URL((await canonical.getAttribute("href"))!).pathname).toBe(new URL(bookUrl).pathname);
    // hreflang : seulement quand l'œuvre existe dans une autre langue (lib/international.ts, bookAlternates). Un livre
    // seul dans sa langue (Oedipus Rex en anglais) n'en a aucun, c'est voulu ; sinon la langue de la page pointe le livre.
    const alternates = page.locator('link[rel="alternate"][hreflang]');
    if (await alternates.count()) {
      expect(await alternates.count(), "au moins deux langues dès qu'il y a un hreflang").toBeGreaterThan(1);
      expect(new URL((await page.locator(`link[rel="alternate"][hreflang="${locale}"]`).getAttribute("href"))!).pathname).toBe(new URL(bookUrl).pathname);
    }
    const settings = locale === "en" ? "Reading settings" : "Ajustes de lectura";
    await expect(page.getByRole("button", { name: settings, exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: settings, exact: true }).first().click();
    await expect(page.getByText(locale === "en" ? "Font size" : "Tamaño de letra", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: locale === "en" ? "Close" : "Cerrar", exact: true }).first().click();
    const ld = await page.locator('script[type="application/ld+json"]').evaluateAll((nodes) =>
      nodes.map((n) => JSON.parse(n.textContent!)).flatMap((j) => (j["@graph"] ?? [j])).find((j) => j["@type"] === "Book"));
    expect(ld?.inLanguage).toBe(locale);
    const contents = page.locator("#sommaire a").first();
    if (await contents.count()) {
      const sectionHref = (await contents.getAttribute("href"))!;
      expect(sectionHref.startsWith(new URL(bookUrl).pathname + "/")).toBe(true);
      const response = await request.get(sectionHref);
      expect(response.status()).toBe(200);
      expect(await response.text()).toMatch(new RegExp(`<html[^>]+lang="${locale}"`));
      await page.goto(sectionHref);
      await expect(page.locator(".sec-body").first()).toBeVisible();
      await expect(page.locator(".sec-body").first()).not.toBeEmpty();
    }
  });

  // Correction demandée par Nick (30/11/2026) : comme en français, la liste des chapitres est dans le HTML (pour les
  // robots) mais invisible pour le lecteur sur la page livre (sauf texte intégral non progressif).
  test(`${locale} : page livre, liste des chapitres présente mais masquée`, async ({ page }) => {
    await page.goto(`/${locale}/`);
    const bookLinks = await page.locator(`a[href^="/${locale}/${segment}/"]`).evaluateAll((nodes) =>
      nodes.map((a) => a.getAttribute("href")!).filter((h) => h.split("?")[0].split("/").filter(Boolean).length === 4));
    if (!bookLinks.length) {
      expect(process.env.INTL_REQUIRE_BOOKS, "La démonstration doit proposer un livre").not.toBe("1");
      test.skip(true, "Aucun livre de cette langue n'est encore public");
      return;
    }
    // Un livre à chapitres : la nav n'existe qu'à partir de deux sections.
    for (const href of bookLinks.slice(0, 6)) {
      await page.goto(href);
      const nav = page.locator("nav#sommaire");
      if (await nav.count() === 0) continue;
      await expect(nav).toHaveCount(1);
      await expect(nav).toBeHidden();
      expect(await nav.locator("a").count()).toBeGreaterThan(1);
      return;
    }
    test.skip(true, "Aucun des premiers livres n'a de liste de chapitres");
  });

  // 04/12/2026 (tâche « Vercel caps », email105, recommandation 1) : comme en français, une page de livre ou de
  // chapitre d'un visiteur anonyme vient du cache (générée à la première visite, gardée jusqu'au déploiement suivant
  // ou à la publication), et un robot reçoit la version légère du chapitre : HTML simple, sans React, un seul lien
  // vers le livre, sans `?line=`. Avant, chaque visite et chaque robot les faisaient recalculer.
  test(`${locale} : livre et chapitre en cache, chapitre léger pour les robots`, async ({ request }) => {
    const [livre, chapitre] = locale === "en"
      ? ["/en/books/austen/persuasion", "i"]
      : ["/es/libros/homero/iliada", "canto-primero-peste-colera"];
    for (const chemin of [livre, `${livre}/${chapitre}`]) {
      const r = await request.get(chemin);
      expect(r.status(), chemin).toBe(200);
      expect(r.headers()["cache-control"], `${chemin} : page en cache, pas recalculée à chaque visite`).not.toMatch(/private|no-store/);
      expect(await r.text()).toMatch(new RegExp(`<html[^>]+lang="${locale}"`));
    }
    const robot = await request.get(`${livre}/${chapitre}`, { headers: { "user-agent": "classiques-qa bot/1.0" } });
    expect(robot.status()).toBe(200);
    const html = await robot.text();
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).not.toContain("_next/static");
    expect(html).not.toContain("?line=");
    expect(html).toContain(`href="${livre}"`);
    expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]*${livre}/${chapitre}">`));
    expect(html).toContain(`hreflang="${locale}"`);
    // L'extrait à imprimer est un outil de lecteur (E1, comme en français) : un robot ne le fait pas calculer.
    const extrait = await request.get(`${livre}/${chapitre}/${locale === "en" ? "excerpt" : "extracto"}`, { headers: { "user-agent": "classiques-qa bot/1.0" } });
    expect(extrait.status()).toBe(404);
    // Les variantes en cache n'ont pas d'adresse à elles.
    expect((await request.get(`/${locale}/statique${livre.slice(locale.length + 1)}`)).status()).toBe(404);
    expect((await request.get(`/${locale}/statique-jour`)).status()).toBe(404);
  });

  test(`${locale} : aucune lecture sous une autre langue ou un autre auteur`, async ({ request }) => {
    expect((await request.get(`/${locale}/${segment}/flaubert/madame-bovary`)).status()).toBe(404);
    expect((await request.get(`/${locale}/${segment}/unknown/unknown`)).status()).toBe(404);
    expect((await request.get(`/${locale}/${locale === "en" ? "libros" : "books"}/cervantes/unknown`)).status()).toBe(404);
  });

  test(`${locale} : ancien slug d'auteur français → 301 vers le slug traduit`, async ({ request }) => {
    const translated = locale === "en" ? "homer" : "homero";
    const res = await request.get(`/${locale}/${segment}/homere/iliad`, { maxRedirects: 0 });
    expect([301, 308]).toContain(res.status());
    expect(new URL(res.headers()["location"], "http://x").pathname).toBe(`/${locale}/${segment}/${translated}/iliad`);
  });

  test(`${locale} : recherche du corpus limitée côté serveur`, async ({ request }) => {
    const res = await request.get(`/api/search?langue=${locale}&q=life&exact=1`);
    expect(res.ok()).toBe(true);
    const data = await res.json();
    expect(data.allBooks.some((b: { id: string }) => b.id === "madame-bovary")).toBe(false);
    const forbidden = await request.get(`/api/search?langue=${locale}&book=madame-bovary&q=Emma&exact=1`);
    expect((await forbidden.json()).results).toEqual([]);
  });
}

test("les pages françaises conservent leur langue et leur adresse", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Classiques.app");
  // L'accueil français garde son texte ; il a le sélecteur de langue à drapeaux, comme /en et /es (Nick, 01/12/2026,
  // selecteur-langue.spec.ts).
  await expect(page.getByText("Les livres les plus captivants de la littérature.", { exact: false })).toBeVisible();
  await expect(page.locator("[data-language-selector] summary")).toHaveText("Lire en français");
});

test("les sitemaps de langue sont annoncés et ne publient aucune démonstration", async ({ request }) => {
  const index = await (await request.get("/sitemap.xml")).text();
  for (const group of ["en-books", "es-libros"]) {
    expect(index).toContain(`/sitemaps/${group}.xml`);
    const res = await request.get(`/sitemaps/${group}.xml`);
    expect(res.ok()).toBe(true);
    const xml = await res.text();
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).not.toContain("local-demo-");
  }
});
