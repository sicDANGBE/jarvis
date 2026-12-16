import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { DesktopViewContext } from "@jarvis/extension-ui/browser";
import { Git, initialState, type GitAction, type GitFile, type GitState } from "./contract.ts";

const STYLE = `
.git{--muted:color-mix(in srgb,var(--foreground) 62%,transparent);--line:color-mix(in srgb,var(--foreground) 10%,transparent);--hover:color-mix(in srgb,var(--foreground) 5%,transparent);--red:light-dark(#b83b4e,#e8798a);
  font:13px/1.45 ui-sans-serif,system-ui,sans-serif;color:var(--foreground);min-height:100vh;padding:12px;display:flex;flex-direction:column;gap:16px}
.git,.git *{box-sizing:border-box}
.git button,.git select,.git textarea,.git input{font:inherit;color:inherit}
.git button{height:28px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:none;cursor:pointer;white-space:nowrap}
.git button:hover:not(:disabled){background:var(--hover)}
.git button:disabled{opacity:.45;cursor:default}
.git button.primary{background:var(--foreground);color:var(--background);border-color:transparent;font-weight:500}
.git button.link{border:0;padding:0 4px;color:var(--muted)}
.git :is(button,select,textarea,input):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.git select,.git input,.git textarea{border:1px solid var(--line);border-radius:8px;background:var(--background);padding:0 8px;height:28px;min-width:0}
.git input[type=checkbox]{width:16px;height:16px;margin:0;flex:none;accent-color:var(--accent)}
.git textarea{height:76px;padding:8px;resize:vertical;width:100%}
.git .bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.git .bar select,.git .bar input{flex:1}
.git h2{margin:0;font-size:12px;font-weight:500;color:var(--muted);flex:1}
.git p{margin:0}.git .muted{color:var(--muted);font-size:12px}
.git section{display:flex;flex-direction:column;gap:8px}
.git ul{list-style:none;margin:0;padding:0}
.git li{display:flex;align-items:center;gap:8px;min-height:28px;border-radius:6px}
.git li:hover{background:var(--hover)}
.git li button.name{border:0;padding:0;flex:1;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis;background:none!important}
.git .commit{align-items:baseline;padding:4px 0}
.git .commit span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}
.git .note{padding:8px 12px;border-radius:8px;background:var(--hover);overflow-wrap:anywhere}
.git .note[role=alert]{color:var(--red)}
.git [hidden]{display:none!important}
`;

const KINDS: Record<GitFile["kind"], string> = {
  added: "ajouté",
  modified: "modifié",
  deleted: "supprimé",
  renamed: "renommé",
  conflict: "conflit",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, className = ""): HTMLButtonElement {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;

export async function mount(root: HTMLElement, host: DesktopViewContext) {
  host.signal.throwIfAborted();
  let state: GitState = initialState();
  let confirming = false;
  let creating = false;
  let lastSuggestion: string | null = null;
  let callError = "";
  let disposed = false;

  const view = el("main", "git");
  const style = el("style");
  style.textContent = STYLE;

  const branch = el("select");
  branch.setAttribute("aria-label", "Branche");
  const newBranch = el("input");
  newBranch.setAttribute("aria-label", "Nom de la nouvelle branche");
  newBranch.placeholder = "Nom de la branche";
  const create = button("Nouvelle branche", () => {
    creating = true;
    render();
    newBranch.focus();
  });
  const createConfirm = button("Créer", () => submitBranch());
  const createCancel = button("Annuler", () => {
    creating = false;
    render();
    create.focus();
  });
  const sync = el("p", "muted");
  const fetch = button("Vérifier", () => run({ type: "fetch" }));
  const pull = button("Récupérer", () => run({ type: "pull" }));
  const push = button("Envoyer", () => {
    confirming = true;
    render();
    pushConfirm.focus();
  });
  const refresh = button("Actualiser", () => run({ type: "refresh" }));
  const confirmText = el("p");
  const pushConfirm = button(
    "Confirmer l'envoi",
    () => {
      confirming = false;
      run({ type: "push" });
    },
    "primary",
  );
  const pushCancel = button("Annuler", () => {
    confirming = false;
    render();
    push.focus();
  });
  const confirmBox = el("div", "note bar");
  confirmBox.setAttribute("role", "group");
  confirmBox.setAttribute("aria-label", "Confirmer l'envoi");
  confirmBox.append(confirmText, pushConfirm, pushCancel);

  const alert = el("p", "note");
  alert.setAttribute("role", "alert");
  const status = el("p", "muted");
  status.setAttribute("role", "status");

  const filesTitle = el("h2");
  const stageAll = button(
    "",
    () => {
      const staged = state.files.some((file) => !file.staged || file.partial);
      run({ type: "stage", paths: state.files.flatMap(pathsOf), staged });
    },
    "link",
  );
  const files = el("ul");
  const message = el("textarea");
  message.setAttribute("aria-label", "Message du commit");
  message.placeholder = "Message du commit";
  message.addEventListener("input", () => render());
  const commit = button("Valider", () => submitCommit(), "primary");
  const suggest = button("Proposer un message", () => run({ type: "suggest" }));
  const commits = el("ul");

  const bar = (...nodes: HTMLElement[]) => {
    const node = el("div", "bar");
    node.append(...nodes);
    return node;
  };
  const section = (...nodes: HTMLElement[]) => {
    const node = el("section");
    node.append(...nodes);
    return node;
  };
  const createBar = bar(newBranch, createConfirm, createCancel);
  const repositoryParts = [
    section(bar(branch, create), createBar, sync, bar(push, pull, fetch, refresh), confirmBox),
    section(bar(filesTitle, stageAll), files, message, bar(commit, suggest)),
    section(el("h2", "", "Derniers commits"), commits),
  ];
  const retry = button("Réessayer", () => run({ type: "refresh" }));
  view.append(alert, status, retry, ...repositoryParts);
  root.replaceChildren(style, view);

  const binding = host.services.open({
    services: [Git],
    assertAccess: () => host.signal.throwIfAborted(),
    onError: (reason) => report(reason),
  });
  const service = binding.use(Git);

  function report(reason: unknown) {
    if (disposed) return;
    callError = reason instanceof Error ? reason.message : String(reason);
    render();
  }
  function run(action: GitAction, after?: () => void) {
    callError = "";
    service.run(action, BACKGROUND_CONTEXT).then(() => {
      if (!disposed) after?.();
    }, report);
  }
  function submitCommit() {
    const text = message.value;
    run({ type: "commit", message: text }, () => {
      // Kept when Git refused the commit, so that nothing typed is lost.
      if (!state.error && message.value === text) message.value = "";
      render();
    });
  }
  function submitBranch() {
    run({ type: "create", branch: newBranch.value.trim() }, () => {
      if (!state.error) {
        creating = false;
        newBranch.value = "";
      }
      render();
    });
  }
  newBranch.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && newBranch.value.trim()) submitBranch();
  });
  newBranch.addEventListener("input", () => render());
  branch.addEventListener("change", () => run({ type: "switch", branch: branch.value }));

  function fileRow(file: GitFile): HTMLElement {
    const row = el("li");
    const box = el("input");
    box.type = "checkbox";
    box.checked = file.staged;
    box.indeterminate = file.partial;
    box.disabled = state.busy !== null;
    box.dataset.path = file.path;
    box.setAttribute("aria-label", `Indexer ${file.path}`);
    box.addEventListener("change", () =>
      run({ type: "stage", paths: pathsOf(file), staged: file.partial || box.checked }),
    );
    const name = button(
      file.path,
      () => {
        host.actions.openFile({ path: file.path }).catch(report);
      },
      "name",
    );
    name.title = file.from ? `${file.from} → ${file.path}` : file.path;
    name.disabled = file.kind === "deleted";
    row.append(box, name, el("span", "muted", KINDS[file.kind]));
    return row;
  }

  function render() {
    if (disposed) return;
    const busy = state.busy !== null;
    const ready = state.status === "ready";
    const error = callError || state.error;
    alert.hidden = !error;
    alert.textContent = error ?? "";
    const line =
      state.status === "loading" ? "Lecture du dépôt…" : busy ? `${state.busy}…` : state.notice;
    status.hidden = !line;
    status.textContent = line ?? "";
    retry.hidden = state.status !== "error";
    for (const part of repositoryParts) part.hidden = !ready;
    if (!ready) return;

    const names =
      state.branch && !state.branches.includes(state.branch)
        ? [state.branch, ...state.branches]
        : state.branches;
    const options = names.map((name) => {
      const option = el("option", "", name);
      option.value = name;
      return option;
    });
    if (!state.branch) {
      const detached = el("option", "", "Aucune branche");
      detached.value = "";
      options.unshift(detached);
    }
    branch.replaceChildren(...options);
    branch.value = state.branch ?? "";
    branch.disabled = busy;
    create.hidden = creating;
    create.disabled = busy;
    createBar.hidden = !creating;
    createConfirm.disabled = busy || !newBranch.value.trim();

    const counts = [
      state.ahead ? `${plural(state.ahead, "commit")} à envoyer` : "",
      state.behind ? `${plural(state.behind, "commit")} à récupérer` : "",
    ].filter(Boolean);
    sync.textContent = !state.remote
      ? "Aucun dépôt distant"
      : !state.upstream
        ? `Branche jamais envoyée vers ${state.remote}`
        : `${state.remote} · ${counts.join(", ") || "à jour au dernier contrôle"}`;
    const canPush = Boolean(state.remote && state.branch && (!state.upstream || state.ahead > 0));
    if (!canPush) confirming = false;
    push.disabled = busy || !canPush || confirming;
    pull.disabled = busy || !state.upstream;
    fetch.disabled = busy || !state.remote;
    refresh.disabled = busy;
    confirmBox.hidden = !confirming;
    const what = state.upstream ? `${plural(state.ahead, "commit")} de` : "la branche";
    const where = [state.upstream, state.remote].filter(Boolean).join(", ");
    confirmText.textContent = `Envoyer ${what} « ${state.branch ?? ""} » vers ${where} ?`;
    pushConfirm.disabled = busy;

    const focused = (document.activeElement as HTMLElement | null)?.dataset.path;
    const staged = state.files.filter((file) => file.staged).length;
    filesTitle.textContent = state.files.length
      ? `Modifications · ${staged} sur ${state.files.length} à valider`
      : "Aucune modification";
    stageAll.hidden = state.files.length === 0;
    stageAll.disabled = busy;
    stageAll.textContent = state.files.some((file) => !file.staged || file.partial)
      ? "Tout indexer"
      : "Tout retirer";
    files.replaceChildren(...state.files.map(fileRow));
    if (focused) {
      files.querySelectorAll<HTMLElement>("input").forEach((box) => {
        if (box.dataset.path === focused) box.focus();
      });
    }
    if (state.suggestion !== lastSuggestion) {
      lastSuggestion = state.suggestion;
      if (state.suggestion) message.value = state.suggestion;
    }
    commit.disabled = busy || staged === 0 || !message.value.trim();
    suggest.disabled = busy || staged === 0;

    commits.replaceChildren(
      ...state.commits.map((item) => {
        const row = el("li", "commit");
        row.title = item.hash;
        const date = new Date(item.date).toLocaleDateString("fr", {
          day: "numeric",
          month: "short",
        });
        row.append(
          el("span", "", item.subject),
          el("span", "muted", `${item.local ? "à envoyer · " : ""}${item.author}, ${date}`),
        );
        return row;
      }),
    );
    if (state.commits.length === 0) commits.append(el("li", "muted", "Aucun commit"));
  }

  let unsubscribe = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    host.signal.removeEventListener("abort", dispose);
    binding.dispose(BACKGROUND_CONTEXT).catch(() => undefined);
    root.replaceChildren();
  };
  host.signal.addEventListener("abort", dispose, { once: true });
  render();
  try {
    await binding.ready(BACKGROUND_CONTEXT);
    host.signal.throwIfAborted();
  } catch (error) {
    dispose();
    throw error;
  }
  if (service.state.value) state = service.state.value;
  unsubscribe = service.state.subscribe((next) => {
    state = next;
    render();
  });
  run({ type: "refresh" });
  return dispose;
}

/** A renamed file is staged with its former path, or the deletion would be left behind. */
function pathsOf(file: GitFile): string[] {
  return file.from ? [file.from, file.path] : [file.path];
}
