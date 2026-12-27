/*
 * Modes de lancement sans fenêtre (décision D8, issue #37), dans le même binaire :
 *   - `--daemon --run-due` : exécute les tâches planifiées et les missions arrivées à échéance,
 *     attend qu'elles aient fini, puis quitte. Lancé par le timer `systemd --user`.
 *   - `--background` : démarre sans fenêtre et reste ouvert (ouverture de session) ; les tâches
 *     tournent comme application ouverte, une fenêtre s'ouvre au prochain lancement.
 * Le verrou d'instance unique d'Electron, sous le dossier de données de l'utilisateur, est le
 * verrou partagé avec l'application : jamais deux exécuteurs en même temps.
 */

export type LaunchMode = "window" | "background" | "run-due";

export function parseLaunchMode(argv: readonly string[]): LaunchMode {
  if (argv.includes("--daemon") && argv.includes("--run-due")) return "run-due";
  if (argv.includes("--background")) return "background";
  return "window";
}

export interface IdleWaitOptions {
  /** Vrai tant qu'une discussion ou une mission tourne. */
  readonly busy: () => Promise<boolean> | boolean;
  /** Passages consécutifs au repos avant de conclure (un tour peut tarder à démarrer). */
  readonly settleChecks?: number;
  readonly intervalMs?: number;
  /** Au-delà, on rend la main quoi qu'il arrive. */
  readonly timeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

/** Attend que plus rien ne tourne ; renvoie false si le délai est dépassé. */
export async function waitUntilIdle(options: IdleWaitOptions): Promise<boolean> {
  const settle = options.settleChecks ?? 3;
  const interval = options.intervalMs ?? 1_000;
  const timeout = options.timeoutMs ?? 30 * 60_000;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const deadline = now() + timeout;
  let quiet = 0;
  while (now() < deadline) {
    quiet = (await options.busy()) ? 0 : quiet + 1;
    if (quiet >= settle) return true;
    await sleep(interval);
  }
  return false;
}
