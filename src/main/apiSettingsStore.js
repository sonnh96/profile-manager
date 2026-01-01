const crypto = require('crypto');

function createApiSettingsStore(db) {
  const getSettingsStmt = db.prepare(`SELECT * FROM api_settings WHERE id=?`);
  const insertSettingsStmt = db.prepare(
    `INSERT INTO api_settings (id, enabled, bind_host, port, auth_token)
     VALUES (@id, @enabled, @bind_host, @port, @auth_token)`
  );
  const updateSettingsStmt = db.prepare(
    `UPDATE api_settings SET
      enabled=@enabled,
      bind_host=@bind_host,
      port=@port,
      auth_token=@auth_token,
      updated_at=CURRENT_TIMESTAMP
     WHERE id=@id`
  );

  function ensureSettings() {
    const existing = getSettingsStmt.get('default');
    if (existing) return normalizeSettings(existing);

    const settings = {
      id: 'default',
      enabled: 0,
      bind_host: '127.0.0.1',
      port: 27123,
      auth_token: generateToken()
    };
    insertSettingsStmt.run(settings);
    return normalizeSettings(settings);
  }

  function getSettings() {
    return ensureSettings();
  }

  function updateSettings(patch) {
    const current = ensureSettings();
    const next = {
      ...current,
      ...patch,
      id: current.id,
      auth_token: patch.auth_token || current.auth_token
    };
    updateSettingsStmt.run({
      id: next.id,
      enabled: next.enabled ? 1 : 0,
      bind_host: next.bind_host,
      port: next.port,
      auth_token: next.auth_token
    });
    return getSettings();
  }

  function rotateToken() {
    return updateSettings({ auth_token: generateToken() });
  }

  return { getSettings, updateSettings, rotateToken };
}

function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

function normalizeSettings(row) {
  return {
    ...row,
    enabled: Boolean(row.enabled)
  };
}

module.exports = { createApiSettingsStore };
