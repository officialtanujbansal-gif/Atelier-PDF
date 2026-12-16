const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('atelierNative', {
  onOpenFile(callback) {
    const handler = (_event, file) => callback(file);
    ipcRenderer.on('atelier:open-file', handler);
    return () => ipcRenderer.removeListener('atelier:open-file', handler);
  },
  // Tells the main process the renderer is listening, so queued files are flushed.
  ready() {
    ipcRenderer.send('atelier:renderer-ready');
  },
});
