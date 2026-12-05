import { test, expect, estIphone } from "./outils";

// Connexion (27/11/2026) : Google, Apple et Microsoft quand leurs clés sont posées, et un code reçu
// par email pour tous les autres. Aucun test n'envoie de vrai code : on vérifie la page, et que le
// serveur refuse une adresse mal formée.

test("je peux me connecter avec Google ou avec un code reçu par email", async ({ page }) => {
  await page.goto("/signin");
  const carte = page.locator("#hero-cta");
  await expect(carte.getByRole("button", { name: "Continuer avec Google" })).toBeVisible();
  await expect(carte.getByRole("textbox", { name: "Votre adresse email" })).toBeVisible();
  await expect(carte.getByRole("button", { name: "Recevoir un code par email" })).toBeVisible();
});

test("le serveur refuse d'envoyer un code à une adresse mal formée", async ({ request }) => {
  const r = await request.post("/api/connexion/code", { data: { email: "pas-une-adresse" } });
  expect(r.status()).toBe(400);
});

// Création de compte de bout en bout (demandée par Nick le 27/11/2026) : un nouveau lecteur
// demande un code, le tape, et arrive connecté sur la page qu'il voulait. Avec le secret du robot
// QA (QA_LOGIN_SECRET), le serveur rend le code au test au lieu de l'envoyer, pour la seule
// adresse qa+inscription@classiques.app, et l'oublie avant chaque passage : c'est chaque fois
// une vraie première connexion. Sans le secret, le test est sauté.
test("je crée mon compte avec un code reçu par email", async ({ page }, info) => {
  test.skip(estIphone(info.project.name), "une seule adresse de test : un appareil à la fois");
  const secret = process.env.QA_LOGIN_SECRET;
  test.skip(!secret, "QA_LOGIN_SECRET absent");
  await page.route("**/api/connexion/code", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-qa-secret": secret! } }));
  await page.goto("/signin?callbackUrl=%2Fcorpus");
  const carte = page.locator("#hero-cta");
  await carte.getByRole("textbox", { name: "Votre adresse email" }).fill("qa+inscription@classiques.app");
  const [reponse] = await Promise.all([
    page.waitForResponse("**/api/connexion/code"),
    carte.getByRole("button", { name: "Recevoir un code par email" }).click(),
  ]);
  expect(reponse.status(), "le serveur a refusé le code de test").toBe(200);
  const { code } = await reponse.json();
  await carte.getByRole("textbox", { name: "Code reçu par email" }).fill(code);
  await carte.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/corpus$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Mes Corpus" })).toBeVisible();
});

// Listes de citations et corpus partageables (E13, benchmark-enseignants.md, demandes de Nick du
// 27/11/2026) : par un lien public, ou par un lien protégé par le mot de passe de la classe. Un élève
// sans compte les ouvre ; jamais dans Google ; revenus à « Moi seul », le lien ne mène plus nulle part.
// Dans ce fichier : ses tests passent l'un après l'autre, et l'adresse de test sert à un seul à la fois.
async function connecterQa(page: import("@playwright/test").Page, retour: string) {
  const secret = process.env.QA_LOGIN_SECRET!;
  await page.route("**/api/connexion/code", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-qa-secret": secret } }));
  await page.goto(`/signin?callbackUrl=${encodeURIComponent(retour)}`);
  const carte = page.locator("#hero-cta");
  await carte.getByRole("textbox", { name: "Votre adresse email" }).fill("qa+inscription@classiques.app");
  const [reponse] = await Promise.all([
    page.waitForResponse("**/api/connexion/code"),
    carte.getByRole("button", { name: "Recevoir un code par email" }).click(),
  ]);
  const { code } = await reponse.json();
  await carte.getByRole("textbox", { name: "Code reçu par email" }).fill(code);
  await carte.getByRole("button", { name: "Se connecter" }).click();
}

test("je partage une liste de citations et un corpus avec ma classe", async ({ page, browser, baseURL }, info) => {
  test.skip(estIphone(info.project.name), "une seule adresse de test : un appareil à la fois");
  test.skip(!process.env.QA_LOGIN_SECRET, "QA_LOGIN_SECRET absent");
  await connecterQa(page, "/favoris");
  await expect(page).toHaveURL(/\/favoris$/, { timeout: 30_000 });

  const { list } = await (await page.request.post("/api/favorites/lists", { data: { name: "L’ambition dans Le Menteur" } })).json();
  await page.request.post(`/api/favorites/lists/${list.id}/citations`, { data: {
    bookId: "le-menteur", lineIdx: 116,
    selection: "À la fin j’ai quitté la robe pour l’épée", contextLine: "À la fin j’ai quitté la robe pour l’épée :",
  } });
  const { corpus } = await (await page.request.post("/api/corpora", { data: { name: "Théâtre du bac 2027", bookIds: ["le-menteur", "on-ne-badine-pas-avec-l-amour"] } })).json();
  const eleve = await browser.newContext();
  await eleve.addCookies([{ name: "ph_optout", value: "1", url: baseURL! }]);
  const p2 = await eleve.newPage();
  try {
    // Liste : lien public.
    await page.goto(`/favoris/${list.id}`);
    await page.getByRole("button", { name: "Lien public" }).click();
    const adresse = page.getByRole("textbox", { name: "Adresse à partager" });
    await expect(adresse).toHaveValue(/\/listes\/[A-Za-z0-9]{12}$/);
    const url = await adresse.inputValue();
    await p2.goto(url);
    await expect(p2.getByRole("heading", { name: "L’ambition dans Le Menteur" })).toBeVisible();
    await expect(p2.getByText("À la fin j’ai quitté la robe pour l’épée").first()).toBeVisible();
    await expect(p2.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    // Liste : mot de passe de la classe. L'élève le tape une fois, la liste s'ouvre.
    await page.getByRole("button", { name: "Avec mot de passe" }).click();
    await page.getByPlaceholder(/Mot de passe de la classe/).fill("1reB-2027");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("button", { name: "Changer le mot de passe" })).toBeVisible();
    await p2.goto(url);
    await p2.getByLabel("Mot de passe de la classe").fill("faux");
    await p2.getByRole("button", { name: "Ouvrir" }).click();
    await expect(p2.getByText("Mot de passe incorrect.")).toBeVisible();
    await p2.getByLabel("Mot de passe de la classe").fill("1reB-2027");
    await p2.getByRole("button", { name: "Ouvrir" }).click();
    await expect(p2.getByText("À la fin j’ai quitté la robe pour l’épée").first()).toBeVisible();

    // Moi seul : le lien ne mène plus nulle part.
    await page.getByRole("button", { name: "Moi seul" }).click();
    await expect(page.getByText("Vous seul y avez accès.")).toBeVisible();
    expect((await p2.goto(url))!.status()).toBe(404);

    // Corpus : lien public ; l'élève voit les œuvres et cherche dedans.
    await page.goto(`/corpus/${corpus.id}`);
    await page.getByRole("button", { name: "Lien public" }).click();
    const urlCorpus = await page.getByRole("textbox", { name: "Adresse à partager" }).inputValue();
    expect(urlCorpus).toMatch(/\/corpus\/partage\/[A-Za-z0-9]{12}$/);
    await p2.goto(urlCorpus);
    await expect(p2.getByRole("heading", { name: "Théâtre du bac 2027" })).toBeVisible();
    const res = await p2.request.get(`/api/search?q=${encodeURIComponent("Dorante")}&corpus=${corpus.id}`);
    expect((await res.json()).total, "la recherche d'un élève porte sur le corpus partagé").toBeGreaterThan(0);
  } finally {
    await eleve.close();
    await page.request.delete(`/api/favorites/lists/${list.id}`);
    await page.request.delete(`/api/corpora/${corpus.id}`);
  }
});

// Dossier d'extraits (E5, benchmark-enseignants.md, demande de Nick du 27/11/2026) : le professeur
// rassemble les textes de l'oral. Sans compte, « Ajouter au dossier » mène à la connexion, puis
// revient ajouter l'extrait tout seul. Le dossier se range, s'imprime, se télécharge en Word (une
// section par texte, numéros qui repartent), et se partage avec le mot de passe de la classe.
test("je rassemble les textes de l'oral dans un dossier et je le partage avec ma classe", async ({ page, browser, baseURL }, info) => {
  test.skip(estIphone(info.project.name), "une seule adresse de test : un appareil à la fois");
  const secret = process.env.QA_LOGIN_SECRET;
  test.skip(!secret, "QA_LOGIN_SECRET absent");
  test.setTimeout(150_000);
  await page.route("**/api/connexion/code", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-qa-secret": secret! } }));

  // Un dossier laissé par un passage interrompu fait demander lequel choisir : on en crée un.
  const resultat = async () => {
    const toast = page.getByRole("status").filter({ hasText: "Ajouté au dossier" });
    const choix = page.getByRole("group", { name: "Choisir le dossier" });
    await expect(toast.or(choix)).toBeVisible({ timeout: 20_000 });
    if (await choix.isVisible()) {
      const nom = choix.getByRole("button", { name: /Oral 1re B/ });
      if (await nom.count()) await nom.first().click();
      else {
        await choix.getByRole("textbox", { name: "Nom du nouveau dossier" }).fill("Oral 1re B");
        await choix.getByRole("button", { name: "Créer" }).click();
      }
    }
    await expect(toast).toBeVisible({ timeout: 20_000 });
    return (await toast.getByRole("link", { name: "Voir le dossier" }).getAttribute("href"))!;
  };
  // Après un premier ajout, le bouton nomme le dossier en cours : « Ajouter à Mon dossier ».
  const ajouter = async () => {
    await page.getByRole("button", { name: /^Ajouter (au dossier|à )/ }).click();
    return resultat();
  };

  const eleve = await browser.newContext();
  await eleve.addCookies([{ name: "ph_optout", value: "1", url: baseURL! }]);
  const p2 = await eleve.newPage();
  try {
    await page.goto("/livres/corneille/le-menteur/acte-i-scene-premiere/extrait");
    await expect(page.locator("#ex-feuille .ex-nums span").first()).toHaveText("5");
    await page.getByRole("button", { name: "Ajouter au dossier" }).click();
    await expect(page).toHaveURL(/\/signin\?from=dossier/);
    // Arrivée par une redirection : la page peut encore se mettre en place (une adresse tapée trop tôt
    // est effacée). On attend qu'elle soit chargée, et on recommence la saisie s'il le faut.
    await page.waitForLoadState("networkidle");
    const carte = page.locator("#hero-cta");
    let code = "";
    await expect(async () => {
      await carte.getByRole("textbox", { name: "Votre adresse email" }).fill("qa+inscription@classiques.app");
      const [reponse] = await Promise.all([
        page.waitForResponse("**/api/connexion/code", { timeout: 5000 }),
        carte.getByRole("button", { name: "Recevoir un code par email" }).click(),
      ]);
      code = (await reponse.json()).code;
    }).toPass({ timeout: 30_000 });
    await carte.getByRole("textbox", { name: "Code reçu par email" }).fill(code);
    await carte.getByRole("button", { name: "Se connecter" }).click();
    // Retour sur l'extrait, ajouté tout seul (ou le choix du dossier, s'il en reste d'un passage précédent).
    await expect(page).toHaveURL(/\/acte-i-scene-premiere\/extrait\?de=/, { timeout: 30_000 });
    const dossier = await resultat();

    await page.goto("/livres/baudelaire/les-fleurs-du-mal/l-albatros/extrait");
    expect(await ajouter()).toBe(dossier);

    // Parti lire un texte, le professeur retrouve son dossier (retour de Nick du 28/11/2026).
    await page.goto("/livres/baudelaire/les-fleurs-du-mal/l-albatros");
    await page.getByRole("link", { name: /^← Dossier « / }).click();
    await expect(page).toHaveURL(new RegExp(`${dossier}$`));

    // Le dossier : récapitulatif, une feuille par texte, l'ordre se change.
    await page.goto(dossier);
    const recap = page.locator(".dos-recap-liste");
    await expect(recap).toContainText("Corneille, Le Menteur (1644), acte I, scène 1, vers 1 à 30.");
    await expect(recap).toContainText(/« [^»]*albatros »/i);
    await expect(page.locator(".dos-feuilles .ex-no").last()).toHaveText(/^Texte \d+$/);
    const n = await page.locator("li[data-texte]").count();
    // L'ordre s'enregistre en arrière-plan : on attend la réponse avant de recharger.
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/dossiers/") && r.request().method() === "PATCH"),
      page.getByRole("button", { name: `Monter le texte ${n}` }).click(),
    ]);
    await expect(recap.locator("li").nth(n - 2)).toContainText(/albatros/i);
    await page.reload();
    await expect(recap.locator("li").nth(n - 2)).toContainText(/albatros/i);

    // Word : une section par texte, chacune numérotée depuis son premier vers.
    const [telechargement] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Word" }).click()]);
    const docx = (await import("node:fs")).readFileSync((await telechargement.path())!, "latin1");
    expect(docx.match(/w:restart="newSection"/g)?.length, "une numérotation par texte").toBe(n);
    expect(docx).toMatch(/albatros/i);

    // Partage avec le mot de passe de la classe : l'élève a les mêmes textes, numérotés pareil.
    await page.getByRole("button", { name: "Avec mot de passe" }).click();
    await page.getByPlaceholder(/Mot de passe de la classe/).fill("1reB-2027");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    const url = await page.getByRole("textbox", { name: "Adresse à partager" }).inputValue();
    expect(url).toMatch(/\/dossiers\/partage\/[A-Za-z0-9]{12}$/);
    await p2.goto(url);
    await expect(p2.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await p2.getByLabel("Mot de passe de la classe").fill("faux");
    await p2.getByRole("button", { name: "Ouvrir" }).click();
    await expect(p2.getByText("Mot de passe incorrect.")).toBeVisible();
    await p2.getByLabel("Mot de passe de la classe").fill("1reB-2027");
    await p2.getByRole("button", { name: "Ouvrir" }).click();
    await expect(p2.getByRole("navigation", { name: "Les textes" })).toContainText("Corneille, Le Menteur (1644), acte I, scène 1, vers 1 à 30.");
    await expect(p2.locator(`#texte-${n - 1} .ex-ref`)).toContainText(/albatros/i);
    await expect(p2.locator(`#texte-${n - 1} .ex-nums span`).first()).toHaveText("5");

    // Copier un texte dans un nouveau dossier (l'oral de l'an prochain) ; il reste dans celui-ci.
    await page.getByRole("button", { name: "Actions du texte 1" }).click();
    await page.getByRole("menuitem", { name: "Copier dans un autre dossier" }).click();
    await page.getByRole("textbox", { name: "Nom du nouveau dossier" }).fill("Oral 1re B 2028");
    await page.getByRole("button", { name: "Créer et copier" }).click();
    await expect(page.getByRole("status")).toContainText("Copié dans Oral 1re B 2028 : texte 1.");
    await expect(page.locator("li[data-texte]")).toHaveCount(n);
  } finally {
    await eleve.close();
    // Ménage : tous les dossiers du compte de test.
    const r = await page.request.get("/api/dossiers");
    if (r.ok()) for (const d of (await r.json()).dossiers as { id: string }[]) await page.request.delete(`/api/dossiers/${d.id}`);
  }
});

// Emails aux lecteurs (30/11/2026) : six sortes d'emails, chacune s'arrête en un clic depuis l'email
// (lien `/preferences-email?t=…&arret=<sorte>`, et en-tête List-Unsubscribe pour le bouton
// « Se désabonner » de Gmail), et l'arrêt s'annule. Le jeton est celui que la page envoie au serveur.
test("je règle mes emails, et un clic dans un email en arrête une sorte", async ({ page, request }, info) => {
  test.skip(estIphone(info.project.name), "une seule adresse de test : un appareil à la fois");
  test.skip(!process.env.QA_LOGIN_SECRET, "QA_LOGIN_SECRET absent");
  await connecterQa(page, "/preferences-email");
  const interrupteurs = page.getByRole("switch");
  await expect(interrupteurs).toHaveCount(6);
  for (const nom of ["Rappels de lecture", "Idées de lecture", "Conseils", "Réponses à mes commentaires"]) {
    await expect(page.getByText(nom, { exact: true })).toBeVisible();
  }

  // Le jeton : celui que la page envoie quand on bascule un interrupteur (aller-retour, rien ne change).
  const conseils = page.getByRole("switch", { name: /Conseils$/ });
  const [envoi] = await Promise.all([
    page.waitForRequest("**/api/email-prefs"),
    page.waitForResponse("**/api/email-prefs"),
    conseils.click(),
  ]);
  const { token } = envoi.postDataJSON() as { token: string };
  await Promise.all([page.waitForResponse("**/api/email-prefs"), conseils.click()]);
  // Partir de « oui » pour les rappels.
  const rappels = page.getByRole("switch", { name: /Rappels de lecture$/ });
  if ((await rappels.getAttribute("aria-checked")) === "false") {
    await Promise.all([page.waitForResponse("**/api/email-prefs"), rappels.click()]);
  }

  // Le lien « Ne plus recevoir les rappels de lecture » d'un email.
  await page.goto(`/preferences-email?t=${token}&arret=rappels`);
  await expect(page.getByRole("status")).toContainText("vous ne recevrez plus les rappels de lecture");
  await expect(page.getByRole("switch", { name: /Rappels de lecture$/ })).toHaveAttribute("aria-checked", "false");
  await Promise.all([page.waitForResponse("**/api/email-prefs"), page.getByRole("button", { name: "Annuler" }).click()]);
  await expect(page.getByRole("switch", { name: /Rappels de lecture$/ })).toHaveAttribute("aria-checked", "true");

  // Le bouton « Se désabonner » de la messagerie : un POST sans cookie.
  const r = await request.post(`/api/email-prefs/unsubscribe?t=${token}&c=recommandations`);
  expect(r.status()).toBe(200);
  await page.goto(`/preferences-email?t=${token}`);
  const idees = page.getByRole("switch", { name: /Idées de lecture$/ });
  await expect(idees).toHaveAttribute("aria-checked", "false");
  await Promise.all([page.waitForResponse("**/api/email-prefs"), idees.click()]);
  await expect(idees).toHaveAttribute("aria-checked", "true");
});
