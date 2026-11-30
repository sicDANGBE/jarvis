/**
 * Preload of the embedded draw.io editor's host page (issue #29): relays the editor's messages
 * to the main process and back, on this view's own IPC; nothing else is exposed.
 */
import { contextBridge, ipcRenderer } from "electron";

const CHANNEL = "jarvis:drawio-message";

contextBridge.exposeInMainWorld("jarvisDrawio", {
  send: (message: unknown) => {
    if (typeof message === "string") ipcRenderer.send(CHANNEL, message);
  },
  onMessage: (listener: (message: string) => void) => {
    ipcRenderer.on(CHANNEL, (_event, message: unknown) => {
      if (typeof message === "string") listener(message);
    });
  },
});
