const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { buildUserDataPath } = require('./profileStore');

function genId() {
  return Array.from({ length: 12 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36))
  ).join('');
}

function createSessionManager(db, paths, extensionStore, eventBus) {
  const sessions = new Map();

  const insertSessionStmt = db.prepare(
    `INSERT INTO sessions (id, profile_id, pid, debug_port, state, started_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)`
  );
  const updateStateStmt = db.prepare(
    `UPDATE sessions SET state=@state, crash_reason=@crash_reason, stopped_at=CURRENT_TIMESTAMP WHERE id=@id`
  );
  const getSessionStmt = db.prepare(`SELECT * FROM sessions WHERE id=?`);
  const listSessionsStmt = db.prepare(`SELECT * FROM sessions ORDER BY started_at DESC`);

  function getActiveSession(profileId) {
    return Array.from(sessions.values()).find((s) => s.profileId === profileId);
  }

  async function startSession(profile, opts = {}) {
    const active = getActiveSession(profile.id);
    if (active) {
      throw new Error(`Profile ${profile.name} already has a running session (${active.id}).`);
    }

    const id = genId();
    const debugPort = opts.debugPort || (await findOpenPort(9222, 20));
    const userDataDir = buildUserDataPath(profile.id, paths.profileRoot);
    ensureDir(userDataDir);

    const browserPath =
      opts.browserBinary ||
      process.env.BROWSER_BINARY ||
      (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : 'google-chrome');

    const extensionPaths = extensionStore
      ? extensionStore.getEffectiveExtensionsForLaunch(profile.id)
      : [];
    const { resolvedExtensions, missingExtensions } = resolveExtensions(extensionPaths);
    const args = buildLaunchArgs({
      profile,
      userDataDir,
      debugPort,
      opts,
      extensions: resolvedExtensions
    });
    const child = spawn(browserPath, args, { stdio: 'ignore', detached: true });

    insertSessionStmt.run(id, profile.id, child.pid, debugPort, 'launching');
    sessions.set(id, { id, profileId: profile.id, pid: child.pid, debugPort, child });

    writeSessionLog(paths.logRoot, id, resolvedExtensions, missingExtensions);

    child.on('spawn', () => {
      updateSessionState(id, 'running');
      emitEvent('session.started', {
        profileId: profile.id,
        sessionId: id,
        pid: child.pid,
        debugPort
      });
    });

    child.on('exit', (code, signal) => {
      const crashed = code && code !== 0;
      updateSessionState(id, crashed ? 'crashed' : 'stopped', signal || String(code || '0'));
      sessions.delete(id);
      emitEvent(crashed ? 'session.crashed' : 'session.stopped', {
        profileId: profile.id,
        sessionId: id,
        reason: signal || String(code || '0')
      });
    });

    child.unref();
    return { id, pid: child.pid, debugPort, userDataDir };
  }

  function stopSession(sessionId, reason = 'api_stop') {
    const session = sessions.get(sessionId);
    if (!session) return;

    try {
      process.kill(session.pid, 'SIGTERM');
    } catch (err) {
      // process may already be gone
    }
    updateSessionState(sessionId, 'stopped', reason);
    sessions.delete(sessionId);
    emitEvent('session.stopped', {
      profileId: session.profileId,
      sessionId,
      reason
    });
  }

  function updateSessionState(id, state, reason = null) {
    updateStateStmt.run({ id, state, crash_reason: reason });
  }

  function getActiveSessionById(sessionId) {
    return sessions.get(sessionId) || null;
  }

  function listActiveSessions() {
    return Array.from(sessions.values()).map((session) => ({
      id: session.id,
      profileId: session.profileId,
      pid: session.pid,
      debugPort: session.debugPort,
      state: 'running'
    }));
  }

  function getSessionById(sessionId) {
    return getSessionStmt.get(sessionId) || null;
  }

  function listSessions() {
    return listSessionsStmt.all();
  }

  function emitEvent(type, payload) {
    if (eventBus) {
      eventBus.emit(type, payload);
    }
  }

  return {
    startSession,
    stopSession,
    getActiveSession,
    getActiveSessionById,
    listActiveSessions,
    getSessionById,
    listSessions
  };
}

function buildLaunchArgs({ profile, userDataDir, debugPort, opts, extensions }) {
  const args = [
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    `--lang=${profile.language || 'en-US'}`,
    `--window-size=${profile.screen_width || 1280},${profile.screen_height || 800}`
  ];

  if (profile.proxy_id && opts.proxy) {
    const proxy = opts.proxy;
    const auth =
      proxy.username && proxy.password ? `${proxy.username}:${proxy.password}@` : '';
    args.push(`--proxy-server=${proxy.type || 'http'}://${auth}${proxy.host}:${proxy.port}`);
  }

  if (opts.fingerprint) {
    const fp = opts.fingerprint;
    if (fp.device_scale_factor)
      args.push(`--force-device-scale-factor=${fp.device_scale_factor}`);
    if (fp.timezone) args.push(`--timezone=${fp.timezone}`);
  }

  if (opts.extraFlags) {
    args.push(...opts.extraFlags);
  }

  if (opts.urls && Array.isArray(opts.urls)) {
    args.push(...opts.urls);
  }

  if (extensions && extensions.length) {
    const joined = extensions.join(',');
    args.push(`--disable-extensions-except=${joined}`);
    args.push(`--load-extension=${joined}`);
  }

  return args;
}

async function findOpenPort(start, limit) {
  let port = start;
  while (port < start + limit) {
    const free = await checkPort(port);
    if (free) return port;
    port++;
  }
  return start;
}

function checkPort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => {
      resolve(false);
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function resolveExtensions(extensions) {
  const resolvedExtensions = [];
  const missingExtensions = [];

  extensions.forEach((extPath) => {
    const resolvedPath = path.resolve(extPath);
    if (fs.existsSync(resolvedPath)) {
      resolvedExtensions.push(resolvedPath);
    } else {
      missingExtensions.push(resolvedPath);
    }
  });

  return { resolvedExtensions, missingExtensions };
}

function writeSessionLog(logRoot, sessionId, extensions, missingExtensions) {
  const logPath = path.join(logRoot, `session-${sessionId}.log`);
  const timestamp = new Date().toISOString();
  const lines = [
    `[${timestamp}] Session created`,
    extensions.length
      ? `[${timestamp}] Extensions loaded: ${extensions.join(', ')}`
      : `[${timestamp}] Extensions loaded: none`
  ];

  if (missingExtensions.length) {
    lines.push(`[${timestamp}] Extensions missing: ${missingExtensions.join(', ')}`);
  }

  fs.appendFileSync(logPath, `${lines.join('\n')}\n`);
}

module.exports = { createSessionManager };
