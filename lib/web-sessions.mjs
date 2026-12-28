import {db, digest, get, randomToken, transaction} from './core.mjs';

const day = 24 * 60 * 60;
const sweepInterval = 15 * 60 * 1000;

// Only a digest of the browser's random token is stored. Keep the same object
// for each live connection so pending writes and event streams can be revoked.
export function webSessions({secure, tunnel, disconnect}) {
  const cookieName = tunnel ? 'pocket_cloud' : 'pocket';
  const pattern = new RegExp('(?:^|; *)' + cookieName + '=([A-Za-z0-9_-]{43})(?:;|$)');
  const cache = new Map();
  db.exec('CREATE TABLE IF NOT EXISTS web_sessions (' +
    'id TEXT PRIMARY KEY, member TEXT NOT NULL, expires INTEGER NOT NULL, stamp TEXT NOT NULL) WITHOUT ROWID;' +
    'CREATE INDEX IF NOT EXISTS web_sessions_expiry ON web_sessions(expires);' +
    'CREATE INDEX IF NOT EXISTS web_sessions_member ON web_sessions(member);');
  const insert = db.prepare('INSERT INTO web_sessions(id,member,expires,stamp) VALUES(?,?,?,?)');
  const read = db.prepare('SELECT member,expires,stamp FROM web_sessions WHERE id=?');
  const remove = db.prepare('DELETE FROM web_sessions WHERE id=?');
  const removeOthers = db.prepare('DELETE FROM web_sessions WHERE member=? AND id<>?');
  const restamp = db.prepare('UPDATE web_sessions SET stamp=? WHERE id=? AND member=?');
  const removeExpired = db.prepare('DELETE FROM web_sessions WHERE expires<=?');
  let nextSweep = 0;

  // A password reset by an offline maintenance tool also invalidates old cookies.
  const stamp = (key, passwordHash) => digest(key + ':' + passwordHash);
  function valid(s, now = Date.now()) {
    return !!s && s.expires > now && cache.get(s.key) === s;
  }
  function forget(s) {
    if (s && cache.delete(s.key)) disconnect(s);
  }
  function revoke(s) {
    if (!s) return;
    remove.run(s.key);
    forget(s);
  }
  function session(req) {
    const token = req.headers.cookie?.match(pattern)?.[1];
    if (!token) return null;
    const key = digest(token);
    const cached = cache.get(key);
    if (cached) return valid(cached) ? cached : null;
    const row = read.get(key);
    if (!row || row.expires <= Date.now()) return null;
    const user = get('user', row.member);
    if (!user || row.stamp !== stamp(key, user.password)) {
      remove.run(key);
      return null;
    }
    const restored = {key, name: row.member, expires: row.expires};
    cache.set(key, restored);
    return restored;
  }
  function cookie(res, token = '', seconds = 0) {
    res.setHeader('Set-Cookie', cookieName + '=' + token +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (secure ? '; Secure' : ''));
  }
  function signIn(req, res, user, keepSignedIn) {
    const previous = session(req);
    const seconds = keepSignedIn === true ? 30 * day : day;
    const token = randomToken(), key = digest(token);
    const current = {key, name: user.name, expires: Date.now() + seconds * 1000};
    transaction(() => {
      if (previous) remove.run(previous.key);
      insert.run(key, user.name, current.expires, stamp(key, user.password));
    });
    forget(previous);
    cache.set(key, current);
    cookie(res, token, seconds);
  }
  function signOut(res, active) {
    revoke(active);
    cookie(res);
  }
  // Call inside the password transaction. Disconnect clients only after commit.
  function passwordChanged(name, hash, active) {
    const retained = active.name === name ? active.key : '';
    removeOthers.run(name, retained);
    if (retained) restamp.run(stamp(retained, hash), retained, name);
    return () => {
      for (const s of cache.values()) if (s.name === name && s !== active) forget(s);
    };
  }
  function sweep(now) {
    for (const s of cache.values()) if (s.expires <= now) forget(s);
    if (now >= nextSweep) {
      removeExpired.run(now);
      nextSweep = now + sweepInterval;
    }
  }
  sweep(Date.now());
  return {session, valid, revoke, signIn, signOut, passwordChanged, sweep};
}
