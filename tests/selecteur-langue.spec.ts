import { test, expect } from "./outils";

// Sélecteur de langue à drapeaux (retour de Nick sur la démo, 01/12/2026) : sur l'accueil français, anglais et
// espagnol, et sur la page d'une œuvre qui existe dans une autre langue (même règle que le hreflang). Un bouton au
// drapeau et au libellé de la langue de la page ouvre la liste des autres langues ; liens réels, clavier compris.
// Il choisit la langue des livres, pas celle de l'interface (1/12/2026, tests de langue-interface.spec.ts).
const LIBELLE = { fr: "Lire en français", en: "Read in English", es: "Leer en español" } as const;
const ACCUEIL = { fr: "/", en: "/en/", es: "/es/" } as const;
type Langue = keyof typeof ACCUEIL;
const LANGUES: Langue[] = ["fr", "en", "es"];

for (const locale of LANGUES) {
  test(`${locale} : l'accueil a le sélecteur de langue, ses liens mènent à l'accueil de chaque langue`, async ({ page, request }) => {
    const autres = LANGUES.filter((l) => l !== locale);
    // Liens réels dans le HTML du serveur, sélecteur fermé : un robot ou un navigateur sans JavaScript les suit.
    const html = await (await request.get(ACCUEIL[locale])).text();
    for (const l of autres) expect(html).toMatch(new RegExp(`<a[^>]+href="${ACCUEIL[l]}"[^>]+hreflang="${l}"`, "i"));

    await page.goto(ACCUEIL[locale]);
    const selecteur = page.locator("[data-language-selector]");
    await expect(selecteur).toHaveCount(1);
    const bouton = selecteur.locator("summary");
    await expect(bouton).toBeVisible();
    await expect(bouton).toHaveText(LIBELLE[locale]);
    await expect(bouton.locator("svg").first()).toBeVisible(); // le drapeau
    const liens = selecteur.locator("a[hreflang]");
    await expect(liens).toHaveCount(2);
    await expect(liens.first()).toBeHidden();

    // Clavier : flèche bas ouvre et parcourt la liste, Échap referme et rend le focus au bouton.
    await bouton.focus();
    await page.keyboard.press("ArrowDown");
    await expect(liens.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(liens.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(liens.first()).toBeHidden();
    await expect(bouton).toBeFocused();

    // Ouvert : chaque langue avec son drapeau et son libellé écrit dans sa langue.
    await bouton.click();
    for (const [i, l] of autres.entries()) {
      const a = liens.nth(i);
      await expect(a).toBeVisible();
      await expect(a).toHaveText(LIBELLE[l]);
      await expect(a).toHaveAttribute("lang", l);
      await expect(a).toHaveAttribute("href", ACCUEIL[l]);
      await expect(a.locator("svg")).toHaveCount(1);
    }
    // Le dernier lien mène à l'accueil de sa langue : ses livres, mais l'interface reste celle de la page de départ
    // (décision de Nick du 1/12/2026 : les drapeaux choisissent les livres, « Langue du site » l'interface).
    const cible = autres[autres.length - 1];
    await liens.nth(autres.length - 1).click();
    await expect(page).toHaveURL((u) => u.pathname === ACCUEIL[cible]);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("[data-language-selector] summary")).toHaveText(LIBELLE[cible]);
  });
}

test("une page livre française sans traduction n'a pas de sélecteur de langue", async ({ page }) => {
  await page.goto("/livres/flaubert/madame-bovary");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  // Même règle que le hreflang : pas d'autre langue, pas de sélecteur.
  await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
  await expect(page.locator("[data-language-selector]")).toHaveCount(0);
});
