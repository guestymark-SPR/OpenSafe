'use strict';
// The Find my cases window: it can only ask for these few things.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cf', {
  start: () => ipcRenderer.invoke('cf:start'),
  stop: () => ipcRenderer.invoke('cf:stop'),
  make: (plan, story) => ipcRenderer.invoke('cf:make', plan, story),
  open: (id) => ipcRenderer.invoke('cf:open', id),
  openCase: (name) => ipcRenderer.invoke('cf:openCase', name),
  onProgress: (fn) => ipcRenderer.on('cf:progress', (_e, d) => fn(d))
});
