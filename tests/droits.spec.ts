import { test, expect, ouvrirLiseuse } from "./outils";

// Mention de droits en fin de texte (27/11/2026, demande de Nick) : le texte est libre, le corpus est
// protégé comme base de données (conditions, article 5). Avant sa première mise en ligne (nuit du 27
// au 28/11), la production ne l'a pas : le test se met de côté jusqu'au 30/11, puis son absence le
// fait échouer.
async function mentionEnLigne(page: import("@playwright/test").Page) {
  const mention = page.locator("[data-rights-notice]");
  test.skip((await mention.count()) === 0 && Date.now() < Date.parse("2026-11-30T00:00:00Z"), "mention de droits pas encore en ligne");
  return mention;
}

test("en bas d'un chapitre, je lis que le texte est libre et le lien mène à l'article sur le corpus", async ({ page }) => {
  await page.goto("/livres/voltaire/candide/ce-qu-ils-virent-dans-le-pays-d-eldorado");
  const mention = await mentionEnLigne(page);
  await expect(mention).toContainText("domaine public");
  await mention.getByRole("link", { name: "conditions d’utilisation" }).click();
  await expect(page).toHaveURL(/\/conditions#corpus$/);
  await expect(page.locator("#corpus")).toContainText("5. Le corpus");
});

test("à la fin d'un livre, dans la liseuse, je trouve la mention de droits", async ({ page }) => {
  // La Cafetière : quelques pages, chargées d'un coup, donc la fin du livre est là dès l'ouverture.
  await ouvrirLiseuse(page, "/livres/gautier/la-cafetiere");
  const mention = await mentionEnLigne(page);
  await mention.scrollIntoViewIfNeeded();
  await expect(mention).toBeVisible();
  await expect(mention).toContainText("protégé comme base de données");
});

// Les mêmes droits, dits aux machines (01/12/2026, demande de Nick) : réserve de fouille de textes
// (TDMRep), licence et conditions dans les données structurées, section de llms.txt. Avant leur
// première mise en ligne, la production ne les a pas : mis de côté jusqu'au 04/12.
const AVANT_MISE_EN_LIGNE = () => Date.now() < Date.parse("2026-12-04T00:00:00Z");

test("un robot trouve la réserve de fouille de textes du site (TDMRep)", async ({ request }) => {
  const r = await request.get("/.well-known/tdmrep.json");
  test.skip(r.status() === 404 && AVANT_MISE_EN_LIGNE(), "tdmrep.json pas encore en ligne");
  expect(r.status()).toBe(200);
  const regles = await r.json();
  expect(regles).toEqual([expect.objectContaining({ location: "/", "tdm-reservation": 1 })]);
  expect(regles[0]["tdm-policy"]).toMatch(/\/conditions#corpus$/);
});

test("les données structurées d'un chapitre disent la licence du texte et renvoient aux conditions", async ({ page }) => {
  await page.goto("/livres/voltaire/candide/ce-qu-ils-virent-dans-le-pays-d-eldorado");
  const blocs = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t));
  const chapitre = blocs.find((b) => b["@type"] === "Chapter");
  expect(chapitre, "bloc Chapter").toBeTruthy();
  test.skip(!chapitre.usageInfo && AVANT_MISE_EN_LIGNE(), "licence pas encore en ligne");
  expect(chapitre.license).toBe("https://creativecommons.org/publicdomain/mark/1.0/");
  expect(chapitre.usageInfo).toMatch(/\/conditions#corpus$/);
});

test("llms.txt dit aux assistants comment réutiliser les textes", async ({ request }) => {
  const texte = await (await request.get("/llms.txt")).text();
  test.skip(!texte.includes("## Réutiliser les textes") && AVANT_MISE_EN_LIGNE(), "section pas encore en ligne");
  expect(texte).toContain("## Réutiliser les textes");
  expect(texte).toContain("/conditions#corpus");
  expect(texte).toContain("/.well-known/tdmrep.json");
});
