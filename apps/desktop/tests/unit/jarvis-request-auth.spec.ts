import { expect, test } from "@playwright/test";

import { parseLocalDevConfig } from "../../electron/jarvis/local-config";
import { requestAuthHeaders } from "../../electron/jarvis/request-auth";

const deps = {
  rules: () => [
    { hosts: ["llm.agence.fr"], bearer: true, headers: { "X-Agence-Utilisateur": "{username}" } },
    { hosts: ["*.outils.agence.fr"], headers: { "X-Poste": "jarvis" } },
  ],
  accessToken: () => "jeton-alice",
  user: () => ({ displayName: "Alice", isAdmin: true, username: "alice" }),
};

test.describe("authentification des appels de l'agent", () => {
  test("ajoute le jeton et les en-têtes aux seules destinations configurées", () => {
    expect(requestAuthHeaders("https://llm.agence.fr/v1", deps)).toEqual({
      Authorization: "Bearer jeton-alice",
      "X-Agence-Utilisateur": "alice",
    });
    expect(requestAuthHeaders("https://api.outils.agence.fr/x", deps)).toEqual({
      "X-Poste": "jarvis",
    });
    expect(requestAuthHeaders("https://api.openai.com/v1", deps)).toBeUndefined();
    expect(requestAuthHeaders("https://llm.agence.fr.evil.com/v1", deps)).toBeUndefined();
  });

  test("sans session, n'ajoute pas de jeton", () => {
    expect(
      requestAuthHeaders("https://llm.agence.fr/v1", { ...deps, accessToken: () => undefined }),
    ).toEqual({
      "X-Agence-Utilisateur": "alice",
    });
  });

  test("valide les destinations de la configuration", () => {
    const providers = [{ id: "a", label: "A", issuer: "https://sso/realms/a", clientId: "c" }];
    expect(
      parseLocalDevConfig({
        auth: { providers, destinations: [{ hosts: ["llm.agence.fr"], bearer: true }] },
      }).auth?.destinations,
    ).toEqual([{ hosts: ["llm.agence.fr"], bearer: true }]);
    expect(() =>
      parseLocalDevConfig({ auth: { providers, destinations: [{ hosts: [] }] } }),
    ).toThrow(/au moins un hôte/);
    expect(() =>
      parseLocalDevConfig({
        auth: { providers, destinations: [{ hosts: ["x"], headers: { "X-A": "a\nb" } }] },
      }),
    ).toThrow(/retour à la ligne/);
  });
});
