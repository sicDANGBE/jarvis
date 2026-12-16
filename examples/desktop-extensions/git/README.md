# Git

Panneau Git pour Jarvis : indexer par fichier, valider, envoyer, récupérer, changer ou créer une
branche, relire les derniers commits. Il utilise le programme `git` du poste, avec vos identifiants.

- Chaque envoi affiche la branche et l'hôte de destination, puis attend votre accord.
- Aucune réécriture d'historique : ni envoi forcé, ni `--amend`, ni `rebase`, ni `reset`.
- **Récupérer** n'accepte qu'une avance simple. Si les branches ont divergé, rien n'est modifié.
- **Proposer un message** demande à l'agent de lire les modifications indexées ; il remplit le champ
  avec l'outil `git_propose_message`, mais ne valide et n'envoie rien par ce paquet.
- Dans Jarvis, les connexions HTTPS et SSH passent par la passerelle réseau. Un hôte à joindre par un
  rebond SSH (`ProxyJump`, `ProxyCommand`) n'est donc pas joignable depuis ce panneau.
- Les demandes de fusion et les issues GitHub sont dans le paquet **GitHub**.

Développement : `pnpm build` régénère `dist/desktop.js`, `pnpm test` et `pnpm typecheck` vérifient.
