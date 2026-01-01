function createAutorulesStore(db) {
  const getRulesStmt = db.prepare(`SELECT * FROM profile_autorules WHERE profile_id=?`);
  const insertRulesStmt = db.prepare(
    `INSERT INTO profile_autorules (
      id, profile_id, enabled, auto_start_on_app_launch, auto_start_cron, auto_stop_cron,
      session_ttl_seconds, stop_on_task_complete, max_restarts, restart_on_crash
    ) VALUES (
      @id, @profile_id, @enabled, @auto_start_on_app_launch, @auto_start_cron, @auto_stop_cron,
      @session_ttl_seconds, @stop_on_task_complete, @max_restarts, @restart_on_crash
    )`
  );
  const updateRulesStmt = db.prepare(
    `UPDATE profile_autorules SET
      enabled=@enabled,
      auto_start_on_app_launch=@auto_start_on_app_launch,
      auto_start_cron=@auto_start_cron,
      auto_stop_cron=@auto_stop_cron,
      session_ttl_seconds=@session_ttl_seconds,
      stop_on_task_complete=@stop_on_task_complete,
      max_restarts=@max_restarts,
      restart_on_crash=@restart_on_crash,
      updated_at=CURRENT_TIMESTAMP
     WHERE profile_id=@profile_id`
  );
  const listLaunchRulesStmt = db.prepare(
    `SELECT * FROM profile_autorules
     WHERE enabled=1 AND auto_start_on_app_launch=1`
  );

  function getRules(profileId) {
    const row = getRulesStmt.get(profileId);
    return row ? normalizeRules(row) : null;
  }

  function upsertRules(profileId, patch) {
    const current = getRules(profileId);
    if (!current) {
      const payload = normalizeRules({
        id: genId(),
        profile_id: profileId,
        enabled: patch.enabled ?? 1,
        auto_start_on_app_launch: patch.auto_start_on_app_launch ?? 0,
        auto_start_cron: patch.auto_start_cron ?? null,
        auto_stop_cron: patch.auto_stop_cron ?? null,
        session_ttl_seconds: patch.session_ttl_seconds ?? null,
        stop_on_task_complete: patch.stop_on_task_complete ?? 0,
        max_restarts: patch.max_restarts ?? 0,
        restart_on_crash: patch.restart_on_crash ?? 0
      });
      insertRulesStmt.run({
        ...payload,
        enabled: payload.enabled ? 1 : 0,
        auto_start_on_app_launch: payload.auto_start_on_app_launch ? 1 : 0,
        stop_on_task_complete: payload.stop_on_task_complete ? 1 : 0,
        restart_on_crash: payload.restart_on_crash ? 1 : 0
      });
      return getRules(profileId);
    }

    const next = {
      ...current,
      ...patch,
      profile_id: profileId
    };
    updateRulesStmt.run({
      ...next,
      enabled: next.enabled ? 1 : 0,
      auto_start_on_app_launch: next.auto_start_on_app_launch ? 1 : 0,
      stop_on_task_complete: next.stop_on_task_complete ? 1 : 0,
      restart_on_crash: next.restart_on_crash ? 1 : 0
    });
    return getRules(profileId);
  }

  function listAutoStartOnLaunch() {
    return listLaunchRulesStmt.all().map(normalizeRules);
  }

  return { getRules, upsertRules, listAutoStartOnLaunch };
}

function genId() {
  return Array.from({ length: 12 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36))
  ).join('');
}

function normalizeRules(row) {
  return {
    ...row,
    enabled: Boolean(row.enabled),
    auto_start_on_app_launch: Boolean(row.auto_start_on_app_launch),
    stop_on_task_complete: Boolean(row.stop_on_task_complete),
    restart_on_crash: Boolean(row.restart_on_crash)
  };
}

module.exports = { createAutorulesStore };
