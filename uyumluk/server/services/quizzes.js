// Quizzes: a mutable draft plus immutable published versions. Attempts always
// point at the version they were started on, so editing never changes results.

import { HttpError } from '../http.js';
import { randomCode } from '../security.js';
import { sanitizeQuiz, validateQuiz } from '../../shared/schema.js';
import { lintQuiz, mergeWarnings } from '../../shared/lint.js';

const EMPTY = { title: '', intro: '', settings: {}, questions: [] };

export function parseQuiz(json) {
  try {
    return sanitizeQuiz(JSON.parse(json));
  } catch {
    return sanitizeQuiz(EMPTY);
  }
}

/**
 * Short content hash of a stored draft (cyrb53). The builder sends back the
 * revision it last saw, so a stale tab can't silently overwrite newer edits.
 * The same function lives in public/js/builder.js.
 */
export function draftRev(json) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Does the revision a client sent match the stored draft (as stored, or as the builder page serves it)? */
function revMatches(stored, rev) {
  if (rev === draftRev(stored)) return true;
  let page = '';
  try {
    page = JSON.stringify(sanitizeQuiz(JSON.parse(stored)));
  } catch {
    page = JSON.stringify(sanitizeQuiz(EMPTY));
  }
  return rev === draftRev(page);
}

export function makeQuizzes({ cfg, db }) {
  const now = () => cfg.now();

  function create(owner, input) {
    const count = db.get("SELECT COUNT(*) AS c FROM quizzes WHERE owner_id = ? AND status != 'deleted'", owner.id).c;
    if (count >= cfg.maxQuizzesPerUser) throw new HttpError(400, `en fazla ${cfg.maxQuizzesPerUser} testin olabilir, eskilerden birini sil`);
    const draft = sanitizeQuiz(input || EMPTY);
    const ts = now();
    for (let i = 0; i < 5; i++) {
      const slug = randomCode(7);
      try {
        const r = db.run(
          "INSERT INTO quizzes(slug, owner_id, draft, title, status, listed, created_at, updated_at) VALUES (?,?,?,?,'draft',0,?,?)",
          slug,
          owner.id,
          JSON.stringify(draft),
          draft.title,
          ts,
          ts,
        );
        return { id: Number(r.lastInsertRowid), slug };
      } catch (e) {
        if (!/UNIQUE/.test(String(e.message))) throw e;
      }
    }
    throw new HttpError(500, 'test oluşturulamadı');
  }

  function owned(id, owner) {
    const q = db.get("SELECT * FROM quizzes WHERE id = ? AND status != 'deleted'", Number(id) || 0);
    if (!q || q.owner_id !== owner.id) throw new HttpError(404, 'test bulunamadı');
    return q;
  }

  /**
   * Store the draft. With `rev` (the revision the builder last saw) the save
   * is refused with 409 when the stored draft changed since, e.g. in another tab.
   */
  function saveDraft(id, owner, input, rev) {
    const q = owned(id, owner);
    if (typeof rev === 'string' && rev && !revMatches(q.draft, rev)) {
      throw new HttpError(409, 'bu test başka bir sekmede değişmiş, sayfayı yenile', { conflict: true });
    }
    const draft = sanitizeQuiz(input);
    db.run('UPDATE quizzes SET draft = ?, title = CASE WHEN version_id IS NULL THEN ? ELSE title END, draft_dirty = 1, updated_at = ? WHERE id = ?', JSON.stringify(draft), draft.title, now(), q.id);
    return draft;
  }

  const revOf = (draft) => draftRev(JSON.stringify(draft));

  /** Auto-unlisted by reports and not relisted by an admin since: stays off keşfet. */
  function heldByModeration(slug) {
    const last = db.get("SELECT action FROM audit WHERE action IN ('auto_unlist', 'relist') AND detail = ? ORDER BY id DESC LIMIT 1", slug);
    return !!last && last.action === 'auto_unlist';
  }

  function publish(id, owner, input) {
    const q = owned(id, owner);
    const draft = sanitizeQuiz(input !== undefined ? input : JSON.parse(q.draft));
    const v = validateQuiz(draft);
    let lint = { warnings: [] };
    try {
      lint = lintQuiz(draft);
    } catch {
      // lint is advice only: never let it block publishing
    }
    const warnings = mergeWarnings(lint.warnings, v.warnings);
    if (!v.ok) throw new HttpError(422, 'yayınlanamadı: düzeltilecek şeyler var', { errors: v.errors, warnings });
    return db.tx(() => {
      const ts = now();
      const num = (db.get('SELECT MAX(num) AS m FROM quiz_versions WHERE quiz_id = ?', q.id).m || 0) + 1;
      const vid = Number(db.run('INSERT INTO quiz_versions(quiz_id, num, data, created_at) VALUES (?,?,?,?)', q.id, num, JSON.stringify(draft), ts).lastInsertRowid);
      const status = q.status === 'closed' ? 'closed' : 'open';
      db.run(
        'UPDATE quizzes SET draft = ?, title = ?, version_id = ?, status = ?, listed = ?, draft_dirty = 0, updated_at = ? WHERE id = ?',
        JSON.stringify(draft),
        draft.title,
        vid,
        status,
        draft.settings.listed && !heldByModeration(q.slug) ? 1 : 0,
        ts,
        q.id,
      );
      return { versionId: vid, num, slug: q.slug, status, warnings, best: lint.best, worst: lint.worst };
    });
  }

  function setStatus(id, owner, status) {
    const q = owned(id, owner);
    if (status === 'deleted') {
      db.run("UPDATE quizzes SET status = 'deleted', listed = 0, updated_at = ? WHERE id = ?", now(), q.id);
      return 'deleted';
    }
    if (status !== 'open' && status !== 'closed') throw new HttpError(400, 'geçersiz durum');
    if (!q.version_id) throw new HttpError(400, 'önce yayınla');
    db.run('UPDATE quizzes SET status = ?, updated_at = ? WHERE id = ?', status, now(), q.id);
    return status;
  }

  function listOwned(owner) {
    return db.all(
      `SELECT q.id, q.slug, q.title, q.status, q.listed, q.version_id, q.draft_dirty, q.created_at, q.updated_at,
              (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.status = 'done' AND a.percent IS NOT NULL) AS solves,
              (SELECT ROUND(AVG(a.percent)) FROM attempts a WHERE a.quiz_id = q.id AND a.status = 'done' AND a.percent IS NOT NULL AND a.hidden = 0) AS avg,
              (SELECT num FROM quiz_versions v WHERE v.id = q.version_id) AS version_num
         FROM quizzes q WHERE q.owner_id = ? AND q.status != 'deleted' ORDER BY q.updated_at DESC`,
      owner.id,
    );
  }

  /** Public lookup: published (open/closed) quizzes only. */
  function bySlug(slug) {
    if (typeof slug !== 'string' || !/^[a-z0-9]{4,16}$/.test(slug)) return null;
    const q = db.get(
      `SELECT q.*, u.nick AS owner_nick, u.verified_at AS owner_verified, u.deleted_at AS owner_deleted
         FROM quizzes q JOIN users u ON u.id = q.owner_id WHERE q.slug = ?`,
      slug,
    );
    if (!q || q.status === 'deleted' || q.owner_deleted) return null;
    return q;
  }

  function version(versionId) {
    const v = db.get('SELECT * FROM quiz_versions WHERE id = ?', versionId);
    if (!v) return null;
    return { id: v.id, num: v.num, quizId: v.quiz_id, data: parseQuiz(v.data), createdAt: v.created_at };
  }

  function listed(limit = 60, offset = 0) {
    return db.all(
      `SELECT q.slug, q.title, q.updated_at, u.nick AS owner_nick,
              (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.status = 'done' AND a.percent IS NOT NULL) AS solves,
              (SELECT data FROM quiz_versions v WHERE v.id = q.version_id) AS data
         FROM quizzes q JOIN users u ON u.id = q.owner_id
        WHERE q.listed = 1 AND q.status = 'open' AND u.deleted_at IS NULL AND u.banned = 0
        ORDER BY q.updated_at DESC, q.id DESC LIMIT ? OFFSET ?`,
      limit,
      Math.max(0, Math.floor(Number(offset) || 0)),
    ).map((r) => {
      const d = parseQuiz(r.data);
      return { slug: r.slug, title: r.title, ownerNick: r.owner_nick, solves: r.solves, updatedAt: r.updated_at, questions: d.questions.length, intro: d.intro };
    });
  }

  function byOwnerNickPublic(userId) {
    return db.all(
      `SELECT q.slug, q.title, q.updated_at,
              (SELECT COUNT(*) FROM attempts a WHERE a.quiz_id = q.id AND a.status = 'done' AND a.percent IS NOT NULL) AS solves
         FROM quizzes q WHERE q.owner_id = ? AND q.status = 'open' AND q.listed = 1 ORDER BY q.updated_at DESC`,
      userId,
    );
  }

  return { create, owned, saveDraft, revOf, publish, setStatus, listOwned, bySlug, version, listed, byOwnerNickPublic };
}
