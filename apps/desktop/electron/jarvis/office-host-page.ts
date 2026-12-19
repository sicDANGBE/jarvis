/**
 * Page hôte de la suite bureautique (issue #81) : elle charge le convertisseur x2t (WebAssembly) et
 * les éditeurs ONLYOFFICE, sans serveur de documents, et répond aux commandes du process main
 * (ouvrir, lire, modifier, enregistrer) relayées par `office-preload.ts`.
 *
 * Le protocole « serveur fictif » (`connectMockServer`) est celui des éditeurs construits par
 * CryptPad : un seul participant, aucun verrou partagé, aucune donnée envoyée ailleurs.
 */
import { OFFICE_SCHEME } from "./office-paths";

export const OFFICE_HOST_PAGE = "jarvis-host.html";
export const OFFICE_X2T_PREFIX = "jarvis-x2t";

const ORIGIN = `${OFFICE_SCHEME}://app`;

/** The script run by the host page (plain browser JavaScript, no module). */
const HOST_SCRIPT = String.raw`
"use strict";
const bridge = window.jarvisOffice;
const OOXML = { docx: "docx", odt: "docx", xlsx: "xlsx", ods: "xlsx", pptx: "pptx", odp: "pptx" };
const KIND = { docx: "word", odt: "word", xlsx: "cell", ods: "cell", pptx: "slide", odp: "slide" };
const BUILDER = { word: "Word", cell: "Cell", slide: "Slide" };
const MAX_CELLS = 5000;

let x2tResolve;
const x2tReady = new Promise((resolve) => { x2tResolve = resolve; });
window.jarvisX2tLoaded = () => {
  for (const dir of ["/working", "/working/media", "/working/fonts", "/working/themes"]) {
    try { Module.FS.mkdir(dir); } catch (_error) { /* already there */ }
  }
  x2tResolve(Module);
};

let sequence = 0;
function convert(x2t, data, from, to, extra) {
  const source = "/working/file" + (++sequence) + "." + from;
  const target = source + "." + to;
  x2t.FS.writeFile(source, data);
  x2t.FS.writeFile("/working/params.xml",
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<TaskQueueDataConvert xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">' +
    "<m_sFileFrom>" + source + "</m_sFileFrom>" +
    "<m_sThemeDir>/working/themes</m_sThemeDir>" +
    "<m_sFileTo>" + target + "</m_sFileTo>" +
    (extra || "") +
    "<m_bIsNoBase64>false</m_bIsNoBase64>" +
    "</TaskQueueDataConvert>");
  const code = x2t.ccall("main1", "number", ["string"], ["/working/params.xml"]);
  let result;
  try { result = x2t.FS.readFile(target); } catch (_error) { result = null; }
  for (const file of [source, target]) { try { x2t.FS.unlink(file); } catch (_error) { /* absent */ } }
  if (!result) throw new Error("Conversion " + from + " → " + to + " failed (x2t " + code + ").");
  return result;
}

let docEditor = null;
let current = null;
let pdfWaiter = null;
let saveIndex = 0;
const writtenFonts = new Set();

function frameWindow() {
  const frame = document.querySelector('iframe[name="frameEditor"]');
  return frame ? frame.contentWindow : null;
}

function handles() {
  const frame = frameWindow();
  const api = frame && (frame.editor || frame.editorCell);
  if (!current || !api) throw new Error("No document is open.");
  return { frame, api, Api: frame.AscBuilder[BUILDER[current.kind]].Api };
}

function nativeBin(api) {
  const bin = api.asc_nativeGetFile();
  return typeof bin === "string" ? new TextEncoder().encode(bin) : bin;
}

function destroyEditor() {
  if (docEditor) {
    try { docEditor.destroyEditor(); } catch (_error) { /* already gone */ }
  }
  docEditor = null;
  current = null;
  document.getElementById("app").innerHTML = '<div id="placeholder"></div>';
}

async function writeFonts(x2t, api) {
  const fonts = api.FontLoader.fontInfos;
  const files = api.FontLoader.fontFiles;
  const suffixes = { indexR: "", indexB: "_Bold", indexBI: "_Bold_Italic", indexI: "_Italic" };
  for (const font of fonts) {
    if (!font.NeedStyles) continue;
    for (const key of Object.keys(suffixes)) {
      if (typeof font[key] !== "number" || font[key] === -1) continue;
      const name = font.Name + suffixes[key] + ".ttf";
      if (writtenFonts.has(name)) continue;
      const response = await fetch("/fonts/" + files[font[key]].Id);
      if (!response.ok) continue;
      x2t.FS.writeFile("/working/fonts/" + name, new Uint8Array(await response.arrayBuffer()));
      writtenFonts.add(name);
    }
  }
}

/** The editor's print and "download as PDF" end here: the layout becomes a PDF through x2t. */
async function printPdf(dataContainer, callback) {
  const waiter = pdfWaiter;
  pdfWaiter = null;
  try {
    const x2t = await x2tReady;
    const { api } = handles();
    await writeFonts(x2t, api);
    x2t.FS.writeFile("/working/pdf.bin", dataContainer.data);
    const pdf = convert(x2t, nativeBin(api), "bin", "pdf", "<m_sFontDir>/working/fonts/</m_sFontDir>");
    if (waiter) waiter.resolve(pdf);
    else bridge.event("pdf", pdf);
  } catch (error) {
    if (waiter) waiter.reject(error);
    else bridge.event("error", String(error && error.message || error));
  }
  callback(null);
}

async function open(command) {
  const x2t = await x2tReady;
  const ext = command.ext;
  if (!KIND[ext]) throw new Error("Unsupported document type: " + ext);
  const ooxml = OOXML[ext];
  let data = command.bytes;
  if (ooxml !== ext) data = convert(x2t, data, ext, ooxml);
  const bin = convert(x2t, data, ooxml, "bin");
  destroyEditor();
  const kind = KIND[ext];
  const url = URL.createObjectURL(new Blob([bin]));
  await new Promise((resolve, reject) => {
    let settled = false;
    docEditor = new DocsAPI.DocEditor("placeholder", {
      document: {
        fileType: ooxml,
        key: "jarvis-" + Date.now(),
        title: command.title,
        url,
        permissions: { edit: true, download: true, print: true, comment: false, chat: false, review: false },
      },
      documentType: kind,
      width: "100%",
      height: "100%",
      editorConfig: {
        mode: "edit",
        lang: command.lang,
        user: { id: "jarvis-user", name: command.user },
        customization: {
          compactHeader: true,
          compactToolbar: false,
          hideRightMenu: true,
          help: false,
          feedback: false,
          goback: false,
          plugins: false,
          macros: false,
          uiTheme: command.theme,
        },
      },
      events: {
        onDocumentReady: () => {
          if (settled) return;
          settled = true;
          current = { kind, ext };
          resolve();
        },
        onError: (event) => {
          if (settled) return;
          settled = true;
          reject(new Error("The editor could not open the document: " + JSON.stringify(event && event.data)));
        },
      },
    });
    const send = (message) => docEditor.sendMessageToOO(message);
    docEditor.connectMockServer({
      getParticipants: () => ({
        index: 1,
        list: [{ id: "jarvis-user-1", idOriginal: "jarvis-user", username: command.user, indexUser: 1,
          connectionId: "jarvis", isCloseCoAuthoring: false, view: false }],
      }),
      getInitialChanges: () => [],
      onAuth: () => undefined,
      onMessage: (message) => {
        switch (message.type) {
          case "isSaveLock":
            send({ type: "saveLock", saveLock: false });
            return;
          case "getLock": {
            const block = Array.isArray(message.block) ? message.block[0] : message.block;
            const lock = { time: Date.now(), user: "jarvis-user-1", block };
            send({ type: "getLock", locks: kind === "cell" ? [lock] : { [typeof block === "string" ? block : "jarvis"]: lock } });
            return;
          }
          case "getMessages":
            send({ type: "message" });
            return;
          case "saveChanges":
            send({ type: "unSaveLock", index: saveIndex++, time: Date.now() });
            bridge.event("changed", null);
            return;
          case "unLockDocument":
            if (message.isSave) send({ type: "unSaveLock", index: -1, time: -1 });
            return;
          default:
            return;
        }
      },
    });
  });
  URL.revokeObjectURL(url);
  return kind;
}

async function save(command) {
  const x2t = await x2tReady;
  const { api, frame } = handles();
  const format = command.format;
  if (format === "pdf") {
    return await new Promise((resolve, reject) => {
      pdfWaiter = { resolve, reject };
      api.asc_DownloadAs(new frame.Asc.asc_CDownloadOptions(frame.Asc.c_oAscFileType.PDF));
    });
  }
  const ooxml = OOXML[format];
  if (!ooxml || KIND[format] !== current.kind) throw new Error("This document cannot be written as " + format + ".");
  const data = convert(x2t, nativeBin(api), "bin", ooxml);
  return ooxml === format ? data : convert(x2t, data, ooxml, format);
}

function text(element) {
  try { return typeof element.GetText === "function" ? String(element.GetText()).replace(/\r?\n$/, "") : ""; }
  catch (_error) { return ""; }
}

function contentText(content) {
  const parts = [];
  for (let i = 0; i < content.GetElementsCount(); i++) parts.push(text(content.GetElement(i)));
  return parts.join("\n");
}

function readWord(Api) {
  const doc = Api.GetDocument();
  const elements = [];
  for (let i = 0; i < doc.GetElementsCount(); i++) {
    const element = doc.GetElement(i);
    const type = element.GetClassType();
    if (type === "table") {
      const rows = [];
      for (let r = 0; r < element.GetRowsCount(); r++) {
        const row = element.GetRow(r);
        const cells = [];
        for (let c = 0; c < row.GetCellsCount(); c++) cells.push(contentText(row.GetCell(c).GetContent()));
        rows.push(cells);
      }
      elements.push({ index: i, type, rows });
    } else {
      let style;
      try { style = element.GetStyle && element.GetStyle() ? element.GetStyle().GetName() : undefined; }
      catch (_error) { style = undefined; }
      elements.push({ index: i, type, style, text: text(element) });
    }
  }
  return { kind: "word", elements };
}

function readCell(Api) {
  const sheets = [];
  let budget = MAX_CELLS;
  const active = Api.GetActiveSheet().GetName();
  for (const sheet of Api.GetSheets()) {
    const range = sheet.GetUsedRange();
    const first = range.GetCells(1, 1);
    const top = first.GetRow();
    const left = first.GetCol();
    const rows = range.GetRowsCount();
    const cols = range.GetColumnsCount();
    const cells = [];
    for (let r = 0; r < rows && budget > 0; r++) {
      for (let c = 0; c < cols && budget > 0; c++) {
        const cell = sheet.GetCells(top + r, left + c);
        const value = cell.GetValue();
        const formula = cell.GetFormula();
        const hasFormula = typeof formula === "string" && formula.startsWith("=");
        if (value === "" && !hasFormula) continue;
        const entry = { address: cell.GetAddress(false, false, "xlA1", false), value };
        if (hasFormula) entry.formula = formula.replace(/^=\s+/, "=");
        cells.push(entry);
        budget--;
      }
    }
    sheets.push({ name: sheet.GetName(), usedRange: range.GetAddress(false, false, "xlA1", false), cells });
  }
  return { kind: "cell", activeSheet: active, sheets, truncated: budget <= 0 };
}

function readSlide(Api) {
  const presentation = Api.GetPresentation();
  const slides = [];
  for (let i = 0; i < presentation.GetSlidesCount(); i++) {
    const slide = presentation.GetSlideByIndex(i);
    const shapes = [];
    for (const shape of slide.GetAllShapes()) {
      const content = shape.GetDocContent && shape.GetDocContent();
      shapes.push({ text: content ? contentText(content) : "" });
    }
    slides.push({ index: i, shapes });
  }
  return { kind: "slide", slides };
}

function read() {
  const { Api } = handles();
  if (current.kind === "word") return JSON.stringify(readWord(Api));
  if (current.kind === "cell") return JSON.stringify(readCell(Api));
  return JSON.stringify(readSlide(Api));
}

function serialize(value) {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try { return JSON.stringify(value); } catch (_error) { return String(value); }
}

/** Ends a builder script: the editor loads the fonts and images it uses, then calls back. */
function afterEval(api) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    api._afterEvalCommand(finish);
    setTimeout(finish, 20000);
  });
}

async function run(command) {
  const { api, Api } = handles();
  const script = new Function("Api", '"use strict";\n' + command.code);
  api._beforeEvalCommand();
  let result;
  let failure;
  try {
    result = script(Api);
  } catch (error) {
    failure = error;
  }
  await afterEval(api);
  bridge.event("changed", null);
  if (failure) throw failure;
  return serialize(result);
}

window.APP = { printPdf };
const handlers = { open, save, read, run, close: () => destroyEditor() };
// One command at a time: the editors are not reentrant.
let queue = Promise.resolve();
bridge.onCommand((command) => {
  queue = queue.then(async () => {
    try {
      const handler = handlers[command.type];
      if (!handler) throw new Error("Unknown command " + command.type);
      bridge.reply(command.id, true, await handler(command));
    } catch (error) {
      bridge.reply(command.id, false, String(error && error.message || error));
    }
  });
});
x2tReady.then(() => bridge.event("loaded", null));
`;

/** Jarvis's host page: x2t, the editors' API, and the script above. */
export function officeHostPage(): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; frame-src 'self'; worker-src 'self' blob:">
<style>html,body,#app,#placeholder{margin:0;border:0;width:100%;height:100%;overflow:hidden}</style>
</head><body><div id="app"><div id="placeholder"></div></div>
<script>var Module = { onRuntimeInitialized: function () { window.jarvisX2tLoaded(); } };</script>
<script src="${ORIGIN}/${OFFICE_X2T_PREFIX}/x2t.js"></script>
<script src="${ORIGIN}/web-apps/apps/api/documents/api.js"></script>
<script>${HOST_SCRIPT}</script>
</body></html>`;
}
