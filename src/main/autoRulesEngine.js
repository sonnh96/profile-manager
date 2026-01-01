async function applyAutoRulesOnAppLaunch(autorulesStore, profileStore, sessionManager) {
  const rules = autorulesStore.listAutoStartOnLaunch();
  for (const rule of rules) {
    const profile = profileStore.getProfile(rule.profile_id);
    if (!profile) continue;
    const active = sessionManager.getActiveSession(profile.id);
    if (active) continue;
    try {
      await sessionManager.startSession(profile, {});
    } catch (err) {
      // ignore errors for auto-start to avoid blocking app launch
    }
  }
}

module.exports = { applyAutoRulesOnAppLaunch };
