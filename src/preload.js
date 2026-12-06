const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('app:info'),
  loadPacks: () => ipcRenderer.invoke('packs:load'),
  account: {
    get: () => ipcRenderer.invoke('account:get'),
    microsoft: () => ipcRenderer.invoke('account:microsoft'),
    offline: (name) => ipcRenderer.invoke('account:offline', name),
    logout: () => ipcRenderer.invoke('account:logout'),
    skin: () => ipcRenderer.invoke('account:skin')
  },
  skins: {
    profile: () => ipcRenderer.invoke('skin:profile'),
    upload: (dataUrl, variant) => ipcRenderer.invoke('skin:upload', dataUrl, variant),
    reset: () => ipcRenderer.invoke('skin:reset'),
    cape: (capeId) => ipcRenderer.invoke('skin:cape', capeId),
    library: () => ipcRenderer.invoke('skin:library'),
    save: (dataUrl, name, variant) => ipcRenderer.invoke('skin:save', dataUrl, name, variant),
    remove: (id) => ipcRenderer.invoke('skin:remove', id)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch)
  },
  launch: (packId) => ipcRenderer.invoke('game:launch', packId),
  install: (packId) => ipcRenderer.invoke('game:install', packId),
  isInstalled: (packId) => ipcRenderer.invoke('pack:installed', packId),
  openInstance: (packId) => ipcRenderer.invoke('instance:open', packId),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onState: on('update:state')
  },
  onProgress: on('game:progress'),
  onState: on('game:state')
});
