const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  getProfile: (id) => ipcRenderer.invoke('profiles:get', id),
  saveProfile: (payload) => ipcRenderer.invoke('profiles:save', payload),
  deleteProfile: (id) => ipcRenderer.invoke('profiles:delete', id),
  startSession: (payload) => ipcRenderer.invoke('sessions:start', payload),
  stopSession: (id) => ipcRenderer.invoke('sessions:stop', id),
  listExtensions: () => ipcRenderer.invoke('extensions:list'),
  importExtensions: (payload) => ipcRenderer.invoke('extensions:import', payload),
  bulkAddExtensionsToProfiles: (payload) =>
    ipcRenderer.invoke('extensions:bulk-add', payload),
  listProfileExtensions: (profileId) =>
    ipcRenderer.invoke('profiles:extensions:list', profileId),
  getApiSettings: () => ipcRenderer.invoke('api:settings:get'),
  updateApiSettings: (patch) => ipcRenderer.invoke('api:settings:update', patch),
  rotateApiToken: () => ipcRenderer.invoke('api:settings:rotate')
});
