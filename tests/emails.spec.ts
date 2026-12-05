import { test, expect } from "./outils";

// Emails aux lecteurs (30/11/2026) : ce qui se vérifie sans compte. Le geste connecté (régler ses
// emails, arrêt en un clic) est dans connexion.spec.ts, qui a l'adresse de test.

test("« Une idée ? » s'ouvre depuis le pied d'un email, et un message vide est refusé", async ({ page, request }) => {
  await page.goto("/idees?utm_source=email&utm_medium=email&utm_campaign=e1&utm_content=idee");
  await expect(page.getByRole("heading", { name: /Une idée/ })).toBeVisible();
  await expect(page.getByPlaceholder("Votre idée…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Envoyer" })).toBeDisabled();
  const r = await request.post("/api/idees", { data: { message: "  " } });
  expect(r.status()).toBe(400);
});

test("un lien de préférences périmé le dit, sans rien casser", async ({ page }) => {
  await page.goto("/preferences-email?t=00000000-0000-0000-0000-000000000000&arret=rappels");
  await expect(page.getByText("Ce lien de préférences n'est plus valide", { exact: false })).toBeVisible();
});

test("les routes d'envoi refusent qui n'a pas le secret ou n'est pas l'admin", async ({ request }) => {
  // Hors production (verif-push construit le site sur GitHub sans CLASSIQUES_EMAILS_SECRET), ces routes
  // répondent 503 « secret non configuré » : ce n'est pas une faille (fausse alerte du 03/12, issue #73,
  // registre verif-push-emails-tick-503). En production, elles doivent répondre 401.
  const sansSecret = (process.env.BASE_URL || "https://classiques.app") !== "https://classiques.app" ? [401, 503] : [401];
  expect(sansSecret).toContain((await request.post("/api/lecteurs/emails/tick")).status());
  expect(sansSecret).toContain((await request.post("/api/lecteurs/emails/resolution", { data: { id: "x", corrige: true } })).status());
  // Le webhook répond 503 tant que son secret n'est pas posé dans Vercel.
  expect([401, 503]).toContain((await request.post("/api/lecteurs/emails/resend", { data: {} })).status());
  expect((await request.get("/api/lecteurs/emails/apercu?type=e1")).status()).toBe(403);
  expect((await request.post("/api/email-prefs/unsubscribe?t=pas-un-jeton&c=rappels")).status()).toBe(400);
});
