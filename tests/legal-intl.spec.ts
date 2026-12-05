import { test, expect } from "./outils";

// Pages légales et préférences d'email en anglais et en espagnol (décision de Nick du 30/11/2026 :
// tout traduire). On vérifie ce qu'un lecteur étranger voit : la page s'ouvre, elle est dans sa
// langue (html lang, titre, canonique, hreflang vers les autres langues), et aucun libellé français
// ne traîne dans le texte. Le fond juridique se relit à part (RAPPORT-EMAILS-LEGAL.md).

const PAGES = [
  { locale: "en", kind: "terms", path: "/en/terms", fr: "/conditions", title: "Terms of use", heading: /Terms of use/, privacy: "/en/privacy" },
  { locale: "en", kind: "privacy", path: "/en/privacy", fr: "/confidentialite", title: "Privacy policy", heading: /Privacy policy/, privacy: "/en/privacy" },
  { locale: "en", kind: "notice", path: "/en/legal-notice", fr: "/contact", title: "Contact and legal notice", heading: /Contact and legal notice/, privacy: "/en/privacy" },
  { locale: "es", kind: "terms", path: "/es/terminos", fr: "/conditions", title: "Condiciones de uso", heading: /Condiciones de uso/, privacy: "/es/privacidad" },
  { locale: "es", kind: "privacy", path: "/es/privacidad", fr: "/confidentialite", title: "Política de privacidad", heading: /Política de privacidad/, privacy: "/es/privacidad" },
  { locale: "es", kind: "notice", path: "/es/aviso-legal", fr: "/contact", title: "Contacto y aviso legal", heading: /Contacto y aviso legal/, privacy: "/es/privacidad" },
] as const;

/** Mots qui n'existent qu'en français (pas en anglais ni en espagnol). « nos », « de la », « par »
 *  sont exclus : ils existent en espagnol ou dans « société par actions simplifiée » (nom d'une forme
 *  de société française, gardé tel quel) et dans l'adresse. */
const FRANCAIS = /\b(vous|votre|vos|nous|notre|dans|avec|sont|donn[ée]es|confidentialit[ée]|derni[èe]re|mise à jour|[ée]diteur|conditions d[’']utilisation|mentions l[ée]gales|signaler|gérer|préférences)\b/i;

for (const p of PAGES) {
  test(`${p.path} : page légale dans sa langue, canonique et hreflang`, async ({ page, request }) => {
    const response = await request.get(p.path);
    expect(response.status()).toBe(200);
    // Le HTML du serveur compte, pas seulement celui d'après hydratation.
    expect(await response.text()).toMatch(new RegExp(`<html[^>]+lang="${p.locale}"`));

    await page.goto(p.path);
    await expect(page.locator("html")).toHaveAttribute("lang", p.locale);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(p.heading);
    await expect(page).toHaveTitle(new RegExp(`^${p.title} \\| Classiques\\.app$`));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${p.path}$`));
    const hreflang = async (l: string) => new URL((await page.locator(`link[rel="alternate"][hreflang="${l}"]`).getAttribute("href"))!).pathname;
    expect(await hreflang(p.locale)).toBe(p.path);
    expect(await hreflang("fr")).toBe(p.fr);
    expect(["/en/terms", "/en/privacy", "/en/legal-notice"]).toContain(await hreflang("en"));
    expect(["/es/terminos", "/es/privacidad", "/es/aviso-legal"]).toContain(await hreflang("es"));
    expect(new URL((await page.locator('link[rel="alternate"][hreflang="x-default"]').getAttribute("href"))!).pathname).toBe(p.fr);

    // Aucun libellé français dans le texte de la page (corps et pied), hors données de la société.
    const texte = await page.locator("article, footer").allInnerTexts();
    const trouves = texte.join("\n").match(new RegExp(FRANCAIS.source, "gi")) ?? [];
    expect(trouves, "mots français dans la page").toEqual([]);

    // Les liens légaux du pied restent dans la langue, et le lien de langue mène à la page française.
    await expect(page.locator("footer").getByRole("link", { name: "Français" })).toHaveAttribute("href", p.fr === "/contact" ? "/contact#mentions-legales" : p.fr);
  });
}

// « Domaine public » ne se dit plus sans pays (1/12/2026) : le texte est libre sur le marché principal de
// sa langue, et un livre encore protégé dans le pays du lecteur y est bloqué (page de blocage). On vérifie
// la formulation dans l'article 4 des conditions, dans les trois langues, et qu'aucune page légale ne
// redise « les œuvres sont dans le domaine public » sans le pays.
for (const [path, article, motifs] of [
  ["/conditions", "textes", [/domaine public sur le marché principal de la langue du livre/, /page de blocage/, /ne s’applique pas aux États-Unis/]],
  ["/en/terms", "texts", [/public domain in the main market of the language of the book/, /blocking page/, /does not apply in the United States/]],
  ["/es/terminos", "textos", [/dominio público en el mercado principal del idioma del libro/, /página de bloqueo/, /no se aplica en Estados Unidos/]],
] as const) {
  test(`${path} : l'article sur les textes dit le domaine public par pays et le blocage`, async ({ page }) => {
    await page.goto(path);
    const texte = await page.locator(`#${article}`).innerText();
    for (const motif of motifs) expect(texte).toMatch(motif);
    // Le formulaire de la page de blocage ne donne jamais accès : la page le dit.
    expect(texte).toMatch(/jamais donner accès|never gives access|nunca da acceso/);
    // Aucune phrase nue « les œuvres sont dans le domaine public » dans le corps de la page.
    const corps = (await page.locator("article").innerText()).replace(/\s+/g, " ");
    expect(corps).not.toMatch(/(œuvres publiées|published works|obras publicadas) (sont|are|son) (dans le domaine public|in the public domain|de dominio público)[.]/i);
  });
}

for (const [locale, kind, titre, voisines] of [
  ["en", "terms", "Terms of use", ["/en/privacy", "/en/legal-notice"]],
  ["es", "terms", "Condiciones de uso", ["/es/privacidad", "/es/aviso-legal"]],
] as const) {
  test(`${locale} : le pied de page relie les trois pages légales de la même langue`, async ({ page }) => {
    await page.goto(`/${locale}/${locale === "en" ? "terms" : "terminos"}`);
    for (const voisine of voisines) {
      await expect(page.locator("footer").locator(`a[href="${voisine}"]`)).toHaveCount(1);
    }
    await page.locator("footer").locator(`a[href="${voisines[0]}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${voisines[0]}$`));
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    void kind; void titre;
  });
}

for (const [locale, path, titre, invalide] of [
  ["en", "/en/email-preferences", "Email preferences", /no longer valid/],
  ["es", "/es/preferencias-email", "Preferencias de correo", /ya no es válido/],
] as const) {
  test(`${path} : la page des préférences d'email s'ouvre dans sa langue`, async ({ page, request }) => {
    expect((await request.get(path)).status()).toBe(200);
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titre);
    // Sans compte ni lien d'un email : on propose de se connecter, dans la langue de la page.
    await expect(page.getByRole("link", { name: locale === "en" ? "Sign in" : "Inicia sesión" })).toBeVisible();
    // Un lien d'email périmé le dit dans la langue de la page, sans formulaire.
    await page.goto(`${path}?t=00000000-0000-0000-0000-000000000000`);
    await expect(page.getByText(invalide)).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });
}
