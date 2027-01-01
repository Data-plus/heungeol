const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hum', { call: (...a) => ipcRenderer.invoke('call', ...a), drag: () => ipcRenderer.send('drag-ext'), on: (ch, f) => ['view', 'style', 'art', 'move'].includes(ch) && ipcRenderer.on(ch, (_e, d) => f(d)) });
