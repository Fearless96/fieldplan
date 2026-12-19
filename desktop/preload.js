// Small, safe bridge between the FieldPlan pages and the desktop app (no direct Node access for web content)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fieldplanDesktop', {
  embedWeb: true, // this build can embed webmail in the page via <webview>
  info: () => ipcRenderer.invoke('fp:info'),
  pickFolder: () => ipcRenderer.invoke('fp:pick-folder'),
  discover: () => ipcRenderer.invoke('fp:discover'),
  testServer: (url) => ipcRenderer.invoke('fp:test', url),
  saveSetup: (cfg) => ipcRenderer.invoke('fp:save-setup', cfg),
  openSetup: () => ipcRenderer.invoke('fp:open-setup'),
  newWindow: (asOtherUser) => ipcRenderer.invoke('fp:new-window', asOtherUser),
  openWeb: (url, title) => ipcRenderer.invoke('fp:open-web', { url, title }),
  minimize: () => ipcRenderer.invoke('fp:minimize'),
  releases: () => ipcRenderer.invoke('fp:releases'),
  rollback: (opts) => ipcRenderer.invoke('fp:rollback', opts),
  resumeUpdates: () => ipcRenderer.invoke('fp:resume-updates'),
  updateState: () => ipcRenderer.invoke('fp:update-state'),
  checkUpdates: () => ipcRenderer.invoke('fp:update-check'),
  installUpdate: () => ipcRenderer.invoke('fp:update-install'),
  skipUpdate: () => ipcRenderer.invoke('fp:update-skip'),
  onUpdate: (cb) => ipcRenderer.on('update-state', (_e, s) => cb(s))
});
