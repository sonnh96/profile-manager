const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { buildPaths } = require('./paths');
const { initDatabase } = require('./db');
const { createProfileStore } = require('./profileStore');
const { createSessionManager } = require('./sessionManager');
const { createExtensionStore } = require('./extensionStore');
const { createApiSettingsStore } = require('./apiSettingsStore');
const { createAutorulesStore } = require('./autorulesStore');
const { createTaskOrchestrator } = require('./taskOrchestrator');
const { createLocalApiServer } = require('./localApiServer');
const { createEventBus } = require('./eventBus');
const { applyAutoRulesOnAppLaunch } = require('./autoRulesEngine');

let mainWindow;
let stores;
let sessionManager;
let paths;
let apiServer;
let eventBus;
let taskOrchestrator;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function registerIpcHandlers() {
  ipcMain.handle('profiles:list', () => stores.profiles.listProfiles());

  ipcMain.handle('profiles:get', (_evt, id) => stores.profiles.getProfile(id));

  ipcMain.handle('profiles:save', (_evt, payload) => stores.profiles.saveProfile(payload));

  ipcMain.handle('profiles:delete', (_evt, id) => stores.profiles.removeProfile(id));

  ipcMain.handle('sessions:start', async (_evt, payload) => {
    const profile = stores.profiles.getProfile(payload.profileId);
    if (!profile) throw new Error('Profile not found');
    stores.profiles.markUsed(profile.id);
    return sessionManager.startSession(profile, payload.options || {});
  });

  ipcMain.handle('sessions:stop', (_evt, sessionId) => {
    sessionManager.stopSession(sessionId);
  });

  ipcMain.handle('extensions:list', () => stores.extensions.listExtensions());

  ipcMain.handle('extensions:import', (_evt, payload) => {
    const paths = Array.isArray(payload.paths) ? payload.paths : [];
    return stores.extensions.importExtensions(paths, {
      sourceType: payload.sourceType
    });
  });

  ipcMain.handle('extensions:bulk-add', (_evt, payload) => {
    stores.extensions.bulkAddExtensionsToProfiles(
      payload.profileIds || [],
      payload.extensionIds || [],
      payload.enabled !== false
    );
  });

  ipcMain.handle('profiles:extensions:list', (_evt, profileId) =>
    stores.extensions.listProfileExtensions(profileId)
  );

  ipcMain.handle('api:settings:get', () => stores.apiSettings.getSettings());

  ipcMain.handle('api:settings:update', async (_evt, patch) => {
    const settings = stores.apiSettings.updateSettings(patch);
    await reconcileApiServer(settings);
    return settings;
  });

  ipcMain.handle('api:settings:rotate', async () => {
    const settings = stores.apiSettings.rotateToken();
    await reconcileApiServer(settings);
    return settings;
  });
}

app.whenReady().then(() => {
  paths = buildPaths(app.getPath('userData'));
  const db = initDatabase(paths.dbPath);
  eventBus = createEventBus();
  stores = {
    profiles: createProfileStore(db, paths),
    extensions: createExtensionStore(db, paths),
    apiSettings: createApiSettingsStore(db),
    autorules: createAutorulesStore(db)
  };
  sessionManager = createSessionManager(db, paths, stores.extensions, eventBus);
  taskOrchestrator = createTaskOrchestrator(
    db,
    paths,
    stores.profiles,
    sessionManager,
    eventBus,
    stores.autorules
  );
  apiServer = createLocalApiServer({
    settingsStore: stores.apiSettings,
    profileStore: stores.profiles,
    sessionManager,
    autorulesStore: stores.autorules,
    taskOrchestrator,
    eventBus
  });

  registerIpcHandlers();
  createWindow();

  applyAutoRulesOnAppLaunch(stores.autorules, stores.profiles, sessionManager);
  reconcileApiServer(stores.apiSettings.getSettings());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

async function reconcileApiServer(settings) {
  if (!apiServer) return;
  if (settings.enabled) {
    await apiServer.stop();
    apiServer.start();
  } else {
    await apiServer.stop();
  }
}
