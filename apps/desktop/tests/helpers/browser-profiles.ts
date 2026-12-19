/** Fake browser profiles for the sign-in import tests (issue #80). */
import { createCipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface FakeCookie {
  readonly host: string;
  readonly name: string;
  readonly value: string;
  readonly path?: string;
  readonly secure?: boolean;
  readonly httpOnly?: boolean;
  /** Unix seconds; 0 for a session cookie. */
  readonly expires?: number;
}

/** Chromium's Linux encryption: "v10" with the built-in password, "v11" with the keyring's. */
export function chromiumEncrypt(
  value: string,
  host: string,
  prefix: "v10" | "v11" = "v10",
  password = "peanuts",
): Uint8Array {
  const key = pbkdf2Sync(password, "saltysalt", 1, 16, "sha1");
  const cipher = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  const plain = Buffer.concat([createHash("sha256").update(host).digest(), Buffer.from(value)]);
  return Buffer.concat([Buffer.from(prefix), cipher.update(plain), cipher.final()]);
}

export function writeChromeProfile(
  home: string,
  cookies: readonly FakeCookie[],
  options: { readonly prefix?: "v10" | "v11"; readonly password?: string } = {},
): void {
  const root = path.join(home, ".config", "google-chrome");
  mkdirSync(path.join(root, "Default", "Network"), { recursive: true });
  writeFileSync(
    path.join(root, "Local State"),
    JSON.stringify({ profile: { info_cache: { Default: { name: "Travail" } } } }),
  );
  const db = new DatabaseSync(path.join(root, "Default", "Network", "Cookies"));
  db.exec(`CREATE TABLE meta (key TEXT, value TEXT);
    INSERT INTO meta VALUES ('version', '24');
    CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT,
      expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, samesite INTEGER);`);
  const insert = db.prepare("INSERT INTO cookies VALUES (?, ?, '', ?, ?, ?, ?, ?, 1)");
  for (const cookie of cookies) {
    insert.run(
      cookie.host,
      cookie.name,
      chromiumEncrypt(cookie.value, cookie.host, options.prefix, options.password),
      cookie.path ?? "/",
      cookie.expires ? (cookie.expires + 11_644_473_600) * 1e6 : 0,
      cookie.secure ? 1 : 0,
      cookie.httpOnly ? 1 : 0,
    );
  }
  db.close();
}

export function writeFirefoxProfile(home: string, cookies: readonly FakeCookie[]): void {
  const dir = path.join(home, ".mozilla", "firefox", "abcd1234.default-release");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "cookies.sqlite"));
  db.exec(`CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER,
    isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER);`);
  const insert = db.prepare("INSERT INTO moz_cookies VALUES (?, ?, ?, ?, ?, ?, ?, 0)");
  for (const cookie of cookies) {
    insert.run(
      cookie.host,
      cookie.name,
      cookie.value,
      cookie.path ?? "/",
      cookie.expires ?? 0,
      cookie.secure ? 1 : 0,
      cookie.httpOnly ? 1 : 0,
    );
  }
  db.close();
}
