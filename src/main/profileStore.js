function genId() {
  return Array.from({ length: 12 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36))
  ).join('');
}

function createProfileStore(db, paths) {
  const insertProfile = db.prepare(
    `INSERT INTO profiles (id, name, description, tags, status, proxy_id, fingerprint_id, user_data_path)
     VALUES (@id, @name, @description, @tags, @status, @proxy_id, @fingerprint_id, @user_data_path)`
  );

  const updateProfile = db.prepare(
    `UPDATE profiles SET
      name=@name,
      description=@description,
      tags=@tags,
      status=@status,
      proxy_id=@proxy_id,
      fingerprint_id=@fingerprint_id,
      user_data_path=@user_data_path,
      updated_at=CURRENT_TIMESTAMP
    WHERE id=@id`
  );

  const listProfilesStmt = db.prepare(`SELECT * FROM profiles ORDER BY created_at DESC`);
  const getProfileStmt = db.prepare(`SELECT * FROM profiles WHERE id=?`);
  const deleteProfileStmt = db.prepare(`DELETE FROM profiles WHERE id=?`);
  const updateLastUsedStmt = db.prepare(
    `UPDATE profiles SET last_used_at=CURRENT_TIMESTAMP WHERE id=?`
  );

  function listProfiles() {
    return listProfilesStmt.all().map(parseProfile);
  }

  function getProfile(id) {
    const row = getProfileStmt.get(id);
    return row ? parseProfile(row) : null;
  }

  function saveProfile(profile) {
    const id = profile.id || genId();
    const tags = Array.isArray(profile.tags) ? JSON.stringify(profile.tags) : profile.tags || '[]';
    const payload = {
      proxy_id: null,
      fingerprint_id: null,
      ...profile,
      id,
      tags,
      status: profile.status || 'active',
      user_data_path: profile.user_data_path || buildUserDataPath(id, paths.profileRoot)
    };

    const exists = getProfile(id);
    if (exists) {
      updateProfile.run(payload);
    } else {
      insertProfile.run(payload);
    }
    return getProfile(id);
  }

  function removeProfile(id) {
    deleteProfileStmt.run(id);
  }

  function markUsed(id) {
    updateLastUsedStmt.run(id);
  }

  return {
    listProfiles,
    getProfile,
    saveProfile,
    removeProfile,
    markUsed
  };
}

function buildUserDataPath(id, profileRoot) {
  return require('path').join(profileRoot, id, 'user-data');
}

function parseProfile(row) {
  return {
    ...row,
    tags: row.tags ? JSON.parse(row.tags) : []
  };
}

module.exports = { createProfileStore, buildUserDataPath };
