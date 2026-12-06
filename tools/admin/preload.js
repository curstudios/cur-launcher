const { contextBridge, ipcRenderer } = require('electron');

// Cada llamada devuelve { ok, value } o { ok: false, error }; aquí se convierte en promesa normal.
const call = (channel) => async (...args) => {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.value;
};

contextBridge.exposeInMainWorld('admin', {
  load: call('admin:load'),
  save: call('admin:save'),
  setDirty: call('admin:dirty'),
  git: {
    status: call('git:status'),
    publish: call('git:publish'),
    pull: call('git:pull')
  },
  image: {
    pick: call('image:pick'),
    preview: call('image:preview')
  },
  versions: {
    minecraft: call('versions:minecraft'),
    loader: call('versions:loader')
  },
  mods: {
    search: call('mods:search'),
    resolve: call('mods:resolve'),
    fromUrl: call('mods:url'),
    update: call('mods:update')
  },
  extras: {
    search: call('extras:search'),
    resolve: call('extras:resolve')
  },
  openExternal: call('shell:open'),
  openFolder: call('shell:folder')
});
