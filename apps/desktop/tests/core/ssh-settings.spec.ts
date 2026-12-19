import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { desktopShortcut, launchDesktop, makeUserDataDir } from "../helpers/electron-app";

// Settings › SSH: the hosts of ~/.ssh/config are listed, added, edited and deleted from a form;
// a command option is kept but never written; testing a host goes through the network gateway,
// which tells the user and blocks an Internet address in intranet mode.
test("SSH settings: list, add, edit, delete hosts and test through the gateway", async () => {
  test.setTimeout(120_000);
  const home = await mkdtemp(join(tmpdir(), "jarvis-ssh-home-"));
  const sshDir = join(home, ".ssh");
  await mkdir(sshDir, { recursive: true });
  await writeFile(
    join(sshDir, "config"),
    "Host bastion\n    HostName 203.0.113.9\n    ProxyCommand nc %h %p\n\nHost *\n    ServerAliveInterval 30\n",
  );
  await writeFile(join(sshDir, "id_test"), "PRIVATE KEY");
  await writeFile(join(sshDir, "id_test.pub"), "ssh-ed25519 AAAATEST test@poste\n");

  const harness = await launchDesktop(await makeUserDataDir(), {
    testMode: "background",
    envOverrides: { HOME: home },
  });
  try {
    const window = await harness.firstWindow();
    await window.keyboard.press(desktopShortcut(","));
    const settings = window.getByTestId("settings-surface");
    await settings.getByRole("button", { name: "SSH", exact: true }).click();

    await expect(window.getByTestId("ssh-host-bastion")).toContainText("203.0.113.9");
    await expect(window.getByTestId("ssh-host-*")).toContainText("ServerAliveInterval 30");
    await expect(window.getByRole("button", { name: "Edit *" })).toHaveCount(0);
    await expect(settings).toContainText("ssh-ed25519");
    await expect(settings).not.toContainText("PRIVATE KEY");

    // An Internet address is blocked before ssh runs, and the user sees the attempt.
    await window.getByRole("button", { name: "Test the connection to bastion" }).click();
    await expect(window.getByTestId("ssh-host-bastion").getByRole("alert")).toContainText(
      "The network policy blocks 203.0.113.9",
    );
    await expect(
      window.getByTestId("network-notice").filter({ hasText: "203.0.113.9" }),
    ).toBeVisible();

    // Add a host: it goes before the catch-all block.
    await window.getByTestId("ssh-add-host").click();
    const form = window.getByTestId("ssh-host-form");
    await form.getByLabel("Name", { exact: true }).fill("nas");
    await form.getByLabel("Address (name or IP)").fill("192.168.1.20");
    await form.getByLabel("User", { exact: true }).fill("alice");
    await form.getByLabel("Key", { exact: true }).selectOption("~/.ssh/id_test");
    await form.getByRole("button", { name: "Add an option" }).click();
    await form.getByLabel("Option 1 name").fill("ProxyCommand");
    await form.getByLabel("Option 1 value").fill("touch /tmp/pwned");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(window.locator(".ssh-messages").getByRole("alert")).toContainText(
      "The ProxyCommand option runs a program",
    );
    await form.getByRole("button", { name: "Remove option 1" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(window.getByRole("status").filter({ hasText: "Host nas saved." })).toBeVisible();
    await expect(window.getByTestId("ssh-host-nas")).toContainText("alice@192.168.1.20");
    expect(await readFile(join(sshDir, "config"), "utf8")).toContain(
      "Host nas\n    HostName 192.168.1.20\n    User alice\n    IdentityFile ~/.ssh/id_test\n\nHost *",
    );

    // Edit the bastion: its ProxyCommand stays as it was.
    await window.getByRole("button", { name: "Edit bastion" }).click();
    await expect(form).toContainText("Kept as they are");
    await form.getByLabel("Port").fill("2222");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(window.getByTestId("ssh-host-bastion")).toContainText("203.0.113.9:2222");
    const config = await readFile(join(sshDir, "config"), "utf8");
    expect(config).toContain(
      "Host bastion\n    HostName 203.0.113.9\n    Port 2222\n    ProxyCommand nc %h %p",
    );
    expect(await readFile(join(sshDir, "config.jarvis.bak"), "utf8")).toContain("Host nas");

    // Delete the new host.
    window.once("dialog", (dialog) => {
      dialog.accept().catch(() => undefined);
    });
    await window.getByRole("button", { name: "Delete nas" }).click();
    await expect(window.getByTestId("ssh-host-nas")).toHaveCount(0);
    expect(await readFile(join(sshDir, "config"), "utf8")).not.toContain("Host nas");
  } finally {
    await harness.close();
  }
});
