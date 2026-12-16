import { expect, test } from "@playwright/test";

import { mainLocale, setMainLocale } from "../../electron/i18n/main-messages";
import { describeSshFailure, NODE_MISSING } from "../../electron/remote/ssh-errors";

test("an SSH failure says what to do and never shows the command", () => {
  const before = mainLocale();
  setMainLocale("fr");
  const failure = (stderr: string) => ({
    message: "Command failed: ssh -T dsm01 node=$(command -v node)",
    code: 255,
    stderr,
  });
  const text = (stderr: string) => describeSshFailure("dsm01", failure(stderr));
  expect(text(`${NODE_MISSING}\n`)).toContain("Node.js est absent de dsm01");
  expect(text("romeo@dsm01: Permission denied (publickey).")).toContain("clé SSH");
  expect(text("Host key verification failed.")).toContain("identité de dsm01");
  expect(text("ssh: connect to host dsm01 port 22: Connection refused")).toContain("injoignable");
  const other = text("première ligne\nerreur précise");
  expect(other).toContain("erreur précise");
  expect(other).not.toContain("command -v");
  setMainLocale(before);
});
