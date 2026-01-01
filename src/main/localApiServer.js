const http = require('http');
const { WebSocketServer } = require('ws');
const url = require('url');

function createLocalApiServer({
  settingsStore,
  profileStore,
  sessionManager,
  autorulesStore,
  taskOrchestrator,
  eventBus
}) {
  let server;
  let wss;
  let currentPort;
  let listenersBound = false;

  function start() {
    const settings = settingsStore.getSettings();
    if (!settings.enabled) {
      return { port: null };
    }

    if (server) {
      return { port: currentPort };
    }

    server = http.createServer(async (req, res) => {
      if (!authorizeRequest(req, settings.auth_token)) {
        return sendJson(res, 401, { error: 'unauthorized' });
      }

      const parsedUrl = url.parse(req.url, true);
      const pathname = parsedUrl.pathname || '';
      if (!pathname.startsWith('/api/v1')) {
        return sendJson(res, 404, { error: 'not_found' });
      }

      try {
        await routeRequest(req, res, pathname, parsedUrl.query);
      } catch (err) {
        sendJson(res, 500, { error: err.message || 'server_error' });
      }
    });

    wss = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => {
      const parsedUrl = url.parse(req.url, true);
      if (parsedUrl.pathname !== '/api/v1/events') {
        socket.destroy();
        return;
      }
      const token = getAuthToken(req, parsedUrl.query);
      if (token !== settings.auth_token) {
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });

    wss.on('connection', (ws) => {
      ws.send(JSON.stringify({ type: 'connected', at: new Date().toISOString() }));
    });

    const listener = server.listen(settings.port, settings.bind_host);
    currentPort = listener.address().port;

    if (eventBus && !listenersBound) {
      eventBus.on('session.started', (payload) => broadcast({ type: 'session.started', ...payload }));
      eventBus.on('session.stopped', (payload) => broadcast({ type: 'session.stopped', ...payload }));
      eventBus.on('session.crashed', (payload) => broadcast({ type: 'session.crashed', ...payload }));
      eventBus.on('task.queued', (payload) => broadcast({ type: 'task.queued', ...payload }));
      eventBus.on('task.started', (payload) => broadcast({ type: 'task.started', ...payload }));
      eventBus.on('task.log', (payload) => broadcast({ type: 'task.log', ...payload }));
      eventBus.on('task.finished', (payload) =>
        broadcast({ type: 'task.finished', ...payload })
      );
      listenersBound = true;
    }

    return { port: currentPort };
  }

  function stop() {
    return new Promise((resolve) => {
      if (!server) {
        resolve();
        return;
      }

      wss.close();
      server.close(() => {
        server = null;
        wss = null;
        currentPort = null;
        resolve();
      });
    });
  }

  function broadcast(event) {
    if (!wss) return;
    const message = JSON.stringify(event);
    wss.clients.forEach((client) => {
      if (client.readyState === 1) {
        client.send(message);
      }
    });
  }

  async function routeRequest(req, res, pathname, query) {
    const segments = pathname.replace('/api/v1', '').split('/').filter(Boolean);
    const method = req.method || 'GET';

    if (segments.length === 0) {
      return sendJson(res, 200, { status: 'ok' });
    }

    if (segments[0] === 'profiles' && method === 'GET' && segments.length === 1) {
      return sendJson(res, 200, profileStore.listProfiles());
    }

    if (segments[0] === 'profiles' && method === 'GET' && segments.length === 2) {
      const profile = profileStore.getProfile(segments[1]);
      return sendJson(res, profile ? 200 : 404, profile || { error: 'not_found' });
    }

    if (segments[0] === 'profiles' && segments[2] === 'start' && method === 'POST') {
      const profile = profileStore.getProfile(segments[1]);
      if (!profile) return sendJson(res, 404, { error: 'not_found' });
      const body = await readJson(req);
      const options = buildSessionOptions(body);
      const session = await sessionManager.startSession(profile, options);
      return sendJson(res, 200, {
        sessionId: session.id,
        state: 'running',
        pid: session.pid,
        debugPort: session.debugPort
      });
    }

    if (segments[0] === 'profiles' && segments[2] === 'stop' && method === 'POST') {
      const session = sessionManager.getActiveSession(segments[1]);
      if (!session) return sendJson(res, 404, { error: 'no_active_session' });
      sessionManager.stopSession(session.id, 'api_stop');
      return sendJson(res, 200, { sessionId: session.id, state: 'stopped' });
    }

    if (segments[0] === 'profiles' && segments[2] === 'restart' && method === 'POST') {
      const profile = profileStore.getProfile(segments[1]);
      if (!profile) return sendJson(res, 404, { error: 'not_found' });
      const body = await readJson(req);
      const options = buildSessionOptions(body);
      const current = sessionManager.getActiveSession(profile.id);
      if (current) {
        sessionManager.stopSession(current.id, 'api_restart');
      }
      const session = await sessionManager.startSession(profile, options);
      return sendJson(res, 200, {
        sessionId: session.id,
        state: 'running',
        debugPort: session.debugPort
      });
    }

    if (segments[0] === 'profiles' && segments[2] === 'autorules' && method === 'GET') {
      const rules = autorulesStore.getRules(segments[1]);
      return sendJson(res, 200, rules || {});
    }

    if (segments[0] === 'profiles' && segments[2] === 'autorules' && method === 'PUT') {
      const body = await readJson(req);
      const rules = autorulesStore.upsertRules(segments[1], normalizeAutorulesPayload(body));
      return sendJson(res, 200, rules);
    }

    if (segments[0] === 'profiles' && segments[2] === 'cdp' && method === 'GET') {
      const session = sessionManager.getActiveSession(segments[1]);
      if (!session) return sendJson(res, 404, { error: 'no_active_session' });
      return sendJson(res, 200, {
        sessionId: session.id,
        debugPort: session.debugPort,
        wsEndpointHint: `ws://127.0.0.1:${session.debugPort}/devtools/browser`
      });
    }

    if (segments[0] === 'sessions' && method === 'GET' && segments.length === 1) {
      return sendJson(res, 200, sessionManager.listSessions());
    }

    if (segments[0] === 'sessions' && method === 'GET' && segments.length === 2) {
      const session = sessionManager.getSessionById(segments[1]);
      return sendJson(res, session ? 200 : 404, session || { error: 'not_found' });
    }

    if (segments[0] === 'tasks' && method === 'POST' && segments.length === 1) {
      const body = await readJson(req);
      const result = taskOrchestrator.enqueueTask({
        profileId: body.profileId,
        name: body.name,
        type: body.type,
        payload: body.payload,
        priority: body.priority,
        requestedSession: body.requestedSession,
        stopSessionOnFinish: body.stopSessionOnFinish
      });
      return sendJson(res, 200, result);
    }

    if (segments[0] === 'tasks' && method === 'GET' && segments.length === 1) {
      return sendJson(res, 200, taskOrchestrator.listTasks());
    }

    if (segments[0] === 'tasks' && method === 'GET' && segments.length === 2) {
      const task = taskOrchestrator.getTask(segments[1]);
      return sendJson(res, task ? 200 : 404, task || { error: 'not_found' });
    }

    if (segments[0] === 'tasks' && segments[2] === 'runs' && method === 'GET') {
      return sendJson(res, 200, taskOrchestrator.listTaskRuns(segments[1]));
    }

    if (segments[0] === 'tasks' && segments[2] === 'run' && method === 'POST') {
      const result = await taskOrchestrator.runTask(segments[1]);
      return sendJson(res, 200, result);
    }

    if (segments[0] === 'tasks' && segments[2] === 'cancel' && method === 'POST') {
      taskOrchestrator.cancelTask(segments[1]);
      return sendJson(res, 200, { status: 'canceled' });
    }

    return sendJson(res, 404, { error: 'not_found' });
  }

  return { start, stop };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        resolve({});
      }
    });
  });
}

function authorizeRequest(req, token) {
  const auth = getAuthToken(req, null);
  return auth === token;
}

function getAuthToken(req, query) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length);
  }
  if (query && query.token) {
    return String(query.token);
  }
  return null;
}

function buildSessionOptions(body) {
  const options = { extraFlags: [] };
  if (body && body.headless) {
    options.extraFlags.push('--headless=new');
  }
  if (body && Array.isArray(body.urls)) {
    options.urls = body.urls;
  }
  return options;
}

function normalizeAutorulesPayload(body) {
  return {
    enabled: body.enabled,
    auto_start_on_app_launch: body.autoStartOnAppLaunch,
    auto_start_cron: body.autoStartCron,
    auto_stop_cron: body.autoStopCron,
    session_ttl_seconds: body.sessionTtlSeconds,
    stop_on_task_complete: body.stopOnTaskComplete,
    restart_on_crash: body.restartOnCrash,
    max_restarts: body.maxRestarts
  };
}

module.exports = { createLocalApiServer };
