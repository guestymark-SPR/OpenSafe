'use strict';
// The secretary's own window: it can only show what it's sent and ask for these few things.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sec', {
  onInit: (fn) => ipcRenderer.on('sec:init', (_e, d) => fn(d)),
  onToken: (fn) => ipcRenderer.on('sec:token', (_e, t) => fn(t)),
  onDone: (fn) => ipcRenderer.on('sec:done', (_e, d) => fn(d)),
  onError: (fn) => ipcRenderer.on('sec:error', (_e, m) => fn(m)),
  stop: () => ipcRenderer.invoke('sec:stop'),
  copy: (text) => ipcRenderer.invoke('sec:copy', text),
  save: () => ipcRenderer.invoke('sec:save'),
  open: (id) => ipcRenderer.invoke('sec:open', id),
  toLetter: () => ipcRenderer.invoke('sec:letter')
});
