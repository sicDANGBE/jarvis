import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { expect, test } from "@playwright/test";
import { mainT, setMainLocale } from "../../electron/i18n/main-messages";

// Issue #9: what the main process shows itself (native dialogs, notifications, menus) goes
// through electron/i18n/main-messages.ts, never an English literal.
const electronRoot = resolve(__dirname, "../../electron");
/** Not prose: the product name, and editor names that read the same in every language. */
const allowed = new Set(["Jarvis", ""]);
const DIALOG_CALLS =
  /^dialog\.show(MessageBox|MessageBoxSync|OpenDialog|OpenDialogSync|SaveDialog|SaveDialogSync|ErrorBox)$/;
const DIALOG_TYPES = new Set(["info", "warning", "error", "question", "none"]);
const SHOWN_PROPERTIES = new Set(["title", "message", "detail", "buttons", "body"]);
const SHOWN_CALLS = new Set([
  "makeActivityItem",
  "makeSummaryItem",
  "finishComposerCommand",
  "appendLocalActivity",
  "withError",
  "withSessionError",
]);

async function sourceFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) files.push(path);
  }
  return files;
}

function propertyName(property: ts.ObjectLiteralElementLike): string | undefined {
  return ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)
    ? property.name.text
    : undefined;
}

test("native dialogs, notifications, menus and conversation rows use the main-process catalog", async () => {
  const literal: string[] = [];
  for (const file of await sourceFiles(electronRoot)) {
    if (file.endsWith(join("i18n", "main-messages.ts"))) continue;
    const source = await readFile(file, "utf8");
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const report = (node: ts.Node, text: string) => {
      if (!/[A-Za-z]{2}/.test(text) || allowed.has(text)) return;
      const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
      literal.push(`${relative(electronRoot, file)}:${line}: ${text}`);
    };
    const checkValue = (node: ts.Expression) => {
      if (ts.isStringLiteralLike(node)) report(node, node.text);
      else if (ts.isTemplateExpression(node)) report(node, node.head.text);
      else if (ts.isArrayLiteralExpression(node)) node.elements.forEach((e) => checkValue(e));
      else if (ts.isConditionalExpression(node)) {
        checkValue(node.whenTrue);
        checkValue(node.whenFalse);
      }
    };
    const checkShown = (object: ts.ObjectLiteralExpression, names: ReadonlySet<string>) => {
      for (const property of object.properties) {
        const name = propertyName(property);
        if (name && names.has(name) && ts.isPropertyAssignment(property)) {
          checkValue(property.initializer);
        }
      }
    };
    const walk = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const names = new Set(node.properties.map(propertyName));
        const typeProperty = node.properties.find((p) => propertyName(p) === "type");
        const dialogType =
          typeProperty &&
          ts.isPropertyAssignment(typeProperty) &&
          ts.isStringLiteral(typeProperty.initializer) &&
          DIALOG_TYPES.has(typeProperty.initializer.text);
        // A message box's options, wherever they are built.
        if (dialogType && names.has("message")) checkShown(node, SHOWN_PROPERTIES);
        // A tool the agent is given: its label shows in the conversation and Settings.
        if (names.has("label") && (names.has("execute") || names.has("parameters"))) {
          checkShown(node, new Set(["label"]));
        }
        // A menu item.
        if (
          names.has("label") &&
          (names.has("click") || names.has("role") || names.has("submenu"))
        ) {
          checkShown(node, new Set(["label"]));
        }
      }
      if (ts.isCallExpression(node) && DIALOG_CALLS.test(node.expression.getText(tree))) {
        for (const argument of node.arguments) {
          if (ts.isObjectLiteralExpression(argument)) checkShown(argument, SHOWN_PROPERTIES);
          else if (ts.isStringLiteralLike(argument)) report(argument, argument.text);
        }
      }
      // Rows and messages the conversation shows: activity, summaries, command feedback, errors.
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(tree).split(".").pop() ?? "";
        if (SHOWN_CALLS.has(callee)) {
          for (const argument of node.arguments) checkValue(argument);
        }
      }
      if (ts.isNewExpression(node) && node.expression.getText(tree) === "Notification") {
        for (const argument of node.arguments ?? []) {
          if (ts.isObjectLiteralExpression(argument)) checkShown(argument, SHOWN_PROPERTIES);
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(tree);
  }
  expect([...new Set(literal)], "Shown text must come from electron/i18n/main-messages.ts").toEqual(
    [],
  );
});

// Issue #9: activity rows and slash-command feedback built in the main process are French too.
test("conversation activity labels follow the main-process locale", () => {
  setMainLocale("fr");
  expect(mainT("timeline.workedFor", { duration: "12s" })).toBe("Travail de 12s");
  expect(mainT("tool.ran.detail", { tool: "bash", detail: "ls" })).toBe("bash exécuté : ls");
  expect(mainT("command.status.none")).toBe("Aucun réglage propre à cette session");
  setMainLocale("en");
  expect(mainT("tool.ran.detail", { tool: "bash", detail: "ls" })).toBe("Ran bash: ls");
});
