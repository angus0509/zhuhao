const loadedAt = Object.create(null);
const dirtyAt = Object.create(null);

function markDirty(...keys) {
  const now = Date.now();
  keys.flat().filter(Boolean).forEach(key => { dirtyAt[key] = now; });
}

function shouldRefresh(key, ttl = 30000) {
  const lastLoaded = Number(loadedAt[key] || 0);
  const group = String(key || '').split(':')[0];
  const lastDirty = Math.max(Number(dirtyAt[key] || 0), Number(dirtyAt[group] || 0));
  return !lastLoaded || lastDirty > lastLoaded || Date.now() - lastLoaded > ttl;
}

function markLoaded(key) {
  loadedAt[key] = Date.now();
}

module.exports = { markDirty, shouldRefresh, markLoaded };
