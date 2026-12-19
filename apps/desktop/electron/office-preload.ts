/**
 * Preload of the office suite's host page (issue #81): carries the main process's commands to the
 * page and the page's answers and events back, on this view's own IPC; nothing else is exposed.
 */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("jarvisOffice", {
  onCommand: (listener: (command: unknown) => void) => {
    ipcRenderer.on("jarvis:office-command", (_event, command: unknown) => listener(command));
  },
  reply: (id: unknown, ok: unknown, value: unknown) => {
    ipcRenderer.send("jarvis:office-reply", { id, ok, value });
  },
  event: (name: unknown, payload: unknown) => {
    ipcRenderer.send("jarvis:office-event", { name, payload });
  },
});
