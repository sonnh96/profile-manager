const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function createTaskOrchestrator(db, paths, profileStore, sessionManager, eventBus, autorulesStore) {
  const running = new Map();

  const insertTaskStmt = db.prepare(
    `INSERT INTO automation_tasks (
      id, profile_id, name, type, payload_json, status, priority,
      requested_session, stop_session_on_finish
    ) VALUES (
      @id, @profile_id, @name, @type, @payload_json, @status, @priority,
      @requested_session, @stop_session_on_finish
    )`
  );
  const updateTaskStatusStmt = db.prepare(
    `UPDATE automation_tasks SET
      status=@status,
      started_at=@started_at,
      finished_at=@finished_at,
      last_error=@last_error,
      logs_path=@logs_path
     WHERE id=@id`
  );
  const getTaskStmt = db.prepare(`SELECT * FROM automation_tasks WHERE id=?`);
  const listTasksStmt = db.prepare(`SELECT * FROM automation_tasks ORDER BY created_at DESC`);

  const insertRunStmt = db.prepare(
    `INSERT INTO automation_task_runs (id, task_id, session_id, attempt, status, logs_path)
     VALUES (@id, @task_id, @session_id, @attempt, @status, @logs_path)`
  );
  const updateRunStmt = db.prepare(
    `UPDATE automation_task_runs SET
      status=@status,
      finished_at=@finished_at,
      error=@error,
      logs_path=@logs_path
     WHERE id=@id`
  );
  const listRunsStmt = db.prepare(
    `SELECT * FROM automation_task_runs WHERE task_id=? ORDER BY started_at DESC`
  );

  function enqueueTask(task) {
    const id = genId();
    const payload = {
      id,
      profile_id: task.profileId,
      name: task.name,
      type: task.type,
      payload_json: JSON.stringify(task.payload || {}),
      status: 'queued',
      priority: task.priority || 0,
      requested_session: task.requestedSession === false ? 0 : 1,
      stop_session_on_finish: task.stopSessionOnFinish ? 1 : 0
    };
    insertTaskStmt.run(payload);
    emitEvent('task.queued', { taskId: id, profileId: task.profileId });
    return { taskId: id, status: 'queued' };
  }

  async function runTask(taskId) {
    const task = getTask(taskId);
    if (!task) throw new Error('Task not found');
    if (task.status === 'running') return { runId: null, status: 'running' };

    const profile = profileStore.getProfile(task.profile_id);
    if (!profile) throw new Error('Profile not found');

    let session = sessionManager.getActiveSession(profile.id);
    if (!session && task.requested_session) {
      const started = await sessionManager.startSession(profile, {});
      session = { id: started.id, debugPort: started.debugPort };
    }

    const runId = genId();
    const logPath = path.join(paths.logRoot, `task-${taskId}-${runId}.log`);

    insertRunStmt.run({
      id: runId,
      task_id: taskId,
      session_id: session ? session.id : null,
      attempt: 1,
      status: 'running',
      logs_path: logPath
    });
    updateTaskStatusStmt.run({
      id: taskId,
      status: 'running',
      started_at: new Date().toISOString(),
      finished_at: null,
      last_error: null,
      logs_path: logPath
    });

    emitEvent('task.started', {
      taskId,
      runId,
      sessionId: session ? session.id : null
    });

    const payload = safeParse(task.payload_json);
    if (task.type !== 'script') {
      return finishTaskWithError(
        taskId,
        runId,
        logPath,
        'Only script tasks are supported in MVP.'
      );
    }

    const child = startScriptTask(payload, logPath, (line) => {
      emitEvent('task.log', { taskId, runId, line });
    });

    running.set(taskId, {
      runId,
      child,
      sessionId: session ? session.id : null,
      logPath
    });

    child.on('exit', (code) => {
      running.delete(taskId);
      if (code === 0) {
        finalizeTask(taskId, runId, logPath, 'success', null);
      } else {
        finalizeTask(taskId, runId, logPath, 'failed', `exit_code_${code}`);
      }
    });

    child.on('error', (err) => {
      running.delete(taskId);
      finalizeTask(taskId, runId, logPath, 'failed', err.message);
    });

    return { runId, status: 'running' };
  }

  function cancelTask(taskId) {
    const runningTask = running.get(taskId);
    if (!runningTask) {
      updateTaskStatusStmt.run({
        id: taskId,
        status: 'canceled',
        started_at: null,
        finished_at: new Date().toISOString(),
        last_error: 'canceled',
        logs_path: null
      });
      emitEvent('task.finished', { taskId, runId: null, status: 'canceled' });
      return;
    }

    runningTask.child.kill('SIGTERM');
    finalizeTask(taskId, runningTask.runId, runningTask.logPath, 'canceled', 'canceled');
    running.delete(taskId);
  }

  function listTasks() {
    return listTasksStmt.all().map(normalizeTask);
  }

  function getTask(taskId) {
    const row = getTaskStmt.get(taskId);
    return row ? normalizeTask(row) : null;
  }

  function listTaskRuns(taskId) {
    return listRunsStmt.all(taskId);
  }

  function finalizeTask(taskId, runId, logPath, status, error) {
    updateRunStmt.run({
      id: runId,
      status,
      finished_at: new Date().toISOString(),
      error,
      logs_path: logPath
    });
    updateTaskStatusStmt.run({
      id: taskId,
      status,
      started_at: null,
      finished_at: new Date().toISOString(),
      last_error: error,
      logs_path: logPath
    });

    emitEvent('task.finished', { taskId, runId, status });

    const task = getTask(taskId);
    if (task && task.stop_session_on_finish && task.profile_id) {
      const session = sessionManager.getActiveSession(task.profile_id);
      if (session) {
        sessionManager.stopSession(session.id, 'task_finished');
      }
    }

    const rules = autorulesStore ? autorulesStore.getRules(task.profile_id) : null;
    if (rules && rules.stop_on_task_complete) {
      const session = sessionManager.getActiveSession(task.profile_id);
      if (session) {
        sessionManager.stopSession(session.id, 'task_complete_autorule');
      }
    }
  }

  function finishTaskWithError(taskId, runId, logPath, error) {
    finalizeTask(taskId, runId, logPath, 'failed', error);
    return { runId, status: 'failed' };
  }

  function emitEvent(type, payload) {
    if (eventBus) {
      eventBus.emit(type, payload);
    }
  }

  return {
    enqueueTask,
    runTask,
    cancelTask,
    listTasks,
    getTask,
    listTaskRuns
  };
}

function startScriptTask(payload, logPath, onLine) {
  const scriptPath = payload.scriptPath;
  if (!scriptPath) {
    throw new Error('payload.scriptPath is required for script tasks');
  }
  const args = Array.isArray(payload.args) ? payload.args : [];
  const env = { ...process.env, ...(payload.env || {}) };

  const outStream = fs.createWriteStream(logPath, { flags: 'a' });
  const child = spawn('node', [scriptPath, ...args], { env });

  child.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    outStream.write(text);
    onLine(text.trim());
  });

  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    outStream.write(text);
    onLine(text.trim());
  });

  child.on('close', () => {
    outStream.end();
  });

  return child;
}

function normalizeTask(row) {
  return {
    ...row,
    requested_session: Boolean(row.requested_session),
    stop_session_on_finish: Boolean(row.stop_session_on_finish)
  };
}

function safeParse(value) {
  try {
    return JSON.parse(value || '{}');
  } catch (err) {
    return {};
  }
}

function genId() {
  return Array.from({ length: 12 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36))
  ).join('');
}

module.exports = { createTaskOrchestrator };
