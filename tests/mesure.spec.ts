import { request as playwright } from "@playwright/test";
import { test, expect, estIphone } from "./outils";

// Relais des statistiques (vm/relais/README.md, 30/11/2026) : sur le site en ligne, les navigateurs
// envoient leurs statistiques à relais.classiques.app (Caddy sur la VM). Si le relais tombe, la mesure
// d'audience s'arrête sans rien casser de visible : ce test le voit. Il n'envoie aucun événement.
// Contexte de requêtes neuf : les en-têtes secrets des tests (marque du pare-feu, contournement de
// la protection Vercel) ne doivent pas partir vers le relais, qui les transmettrait à PostHog.
test("le relais des statistiques sert le SDK et accepte les envois de classiques.app", async ({}, info) => {
  test.skip(estIphone(info.project.name), "une seule fois suffit");
  const request = await playwright.newContext();
  const sdk = await request.get("https://relais.classiques.app/static/array.js");
  expect(sdk.status()).toBe(200);
  expect((await sdk.text()).length).toBeGreaterThan(10_000);
  const preflight = await request.fetch("https://relais.classiques.app/i/v0/e/", {
    method: "OPTIONS",
    headers: { Origin: "https://classiques.app", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
  });
  expect(preflight.status()).toBeLessThan(300);
  expect(preflight.headers()["access-control-allow-origin"]).toBe("https://classiques.app");
  await request.dispose();
});
