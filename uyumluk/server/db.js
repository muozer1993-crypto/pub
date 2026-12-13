// SQLite storage via the built-in node:sqlite module (no native dependencies).

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = [
  // 1: initial schema
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    nick_key      TEXT NOT NULL UNIQUE,      -- HMAC of the normalised ekşi nick (kept after deletion: no second attempts)
    nick          TEXT,                      -- display nick, NULL once the account is deleted
    pass_hash     TEXT,
    verified_at   INTEGER,
    verify_method TEXT,                      -- bio | entry | manual | dev | cli
    banned        INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL,
    deleted_at    INTEGER
  );

  CREATE TABLE sessions (
    token_hash   TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE verifications (
    id          TEXT PRIMARY KEY,            -- secret, only the browser that started it knows it
    nick_key    TEXT NOT NULL,
    nick        TEXT NOT NULL,
    code        TEXT NOT NULL,
    pass_hash   TEXT NOT NULL,
    purpose     TEXT NOT NULL,               -- register | reset
    status      TEXT NOT NULL,               -- open | queued | done | rejected
    method      TEXT,
    evidence    TEXT,
    checks      INTEGER NOT NULL DEFAULT 0,
    last_check_at INTEGER,
    note        TEXT,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX verifications_status ON verifications(status, created_at);
  CREATE INDEX verifications_nick ON verifications(nick_key);

  CREATE TABLE quizzes (
    id          INTEGER PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    owner_id    INTEGER NOT NULL REFERENCES users(id),
    draft       TEXT NOT NULL,               -- working copy (JSON)
    title       TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL,               -- draft | open | closed | deleted
    listed      INTEGER NOT NULL DEFAULT 0,
    version_id  INTEGER,                     -- latest published version
    draft_dirty INTEGER NOT NULL DEFAULT 1,  -- draft differs from the published version
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE INDEX quizzes_owner ON quizzes(owner_id, status);
  CREATE INDEX quizzes_listed ON quizzes(listed, status, updated_at);

  CREATE TABLE quiz_versions (
    id         INTEGER PRIMARY KEY,
    quiz_id    INTEGER NOT NULL REFERENCES quizzes(id),
    num        INTEGER NOT NULL,
    data       TEXT NOT NULL,                -- immutable, validated quiz JSON
    created_at INTEGER NOT NULL,
    UNIQUE (quiz_id, num)
  );

  CREATE TABLE attempts (
    id          INTEGER PRIMARY KEY,
    quiz_id     INTEGER NOT NULL REFERENCES quizzes(id),
    version_id  INTEGER NOT NULL REFERENCES quiz_versions(id),
    solver_id   INTEGER NOT NULL REFERENCES users(id),
    status      TEXT NOT NULL,               -- active | done
    seed        TEXT NOT NULL,
    qorder      TEXT NOT NULL,               -- JSON array of question ids
    cur         INTEGER NOT NULL DEFAULT 0,
    served_at   INTEGER,                     -- when the current question was first shown
    answers     TEXT NOT NULL DEFAULT '{}',  -- JSON { qid: { v, ms, to, b } }
    percent     INTEGER,
    raw         REAL,
    deal        INTEGER,
    gold        INTEGER,
    breakdown   TEXT,                        -- JSON per-question scores (owner only)
    blur_total  INTEGER NOT NULL DEFAULT 0,
    code        TEXT UNIQUE,                 -- public result code
    hidden      INTEGER NOT NULL DEFAULT 0,
    scrubbed    INTEGER NOT NULL DEFAULT 0,  -- solver deleted their account: answers removed
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    UNIQUE (quiz_id, solver_id)
  );
  CREATE INDEX attempts_solver ON attempts(solver_id, status);
  CREATE INDEX attempts_quiz ON attempts(quiz_id, status, percent);

  CREATE TABLE audit (
    id         INTEGER PRIMARY KEY,
    at         INTEGER NOT NULL,
    actor_id   INTEGER,
    action     TEXT NOT NULL,
    detail     TEXT
  );
  `,
  // 2: result ranks frozen at finish time, owner-granted retries, reports, owner blocks
  `
  ALTER TABLE attempts ADD COLUMN rank_pos INTEGER;     -- rank among done attempts when this one finished
  ALTER TABLE attempts ADD COLUMN rank_total INTEGER;   -- number of done attempts at that moment (incl. this one)
  ALTER TABLE attempts ADD COLUMN try_num INTEGER NOT NULL DEFAULT 1; -- 2+ = owner granted another try

  -- previous results of an attempt that was reset by an owner-granted retry
  CREATE TABLE attempt_archive (
    id          INTEGER PRIMARY KEY,
    attempt_id  INTEGER NOT NULL REFERENCES attempts(id),
    quiz_id     INTEGER NOT NULL,
    version_id  INTEGER NOT NULL,
    solver_id   INTEGER NOT NULL,
    try_num     INTEGER NOT NULL,
    percent     INTEGER,
    answers     TEXT,
    breakdown   TEXT,
    code        TEXT,
    finished_at INTEGER,
    archived_at INTEGER NOT NULL,
    archived_by INTEGER
  );
  CREATE INDEX attempt_archive_attempt ON attempt_archive(attempt_id);

  -- user reports (şikayet): quiz, result card or user
  CREATE TABLE reports (
    id          INTEGER PRIMARY KEY,
    at          INTEGER NOT NULL,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    kind        TEXT NOT NULL,               -- quiz | result | user
    target      TEXT NOT NULL,               -- quiz slug | result code | user nick
    reason      TEXT NOT NULL,
    note        TEXT,
    status      TEXT NOT NULL DEFAULT 'open', -- open | done | dismissed
    resolved_by INTEGER,
    resolved_at INTEGER,
    UNIQUE (reporter_id, kind, target)
  );
  CREATE INDEX reports_status ON reports(status, at);
  CREATE INDEX reports_target ON reports(kind, target);

  -- a quiz owner keeps a nick away from all of their quizzes
  CREATE TABLE quiz_blocks (
    owner_id    INTEGER NOT NULL REFERENCES users(id),
    nick_key    TEXT NOT NULL,
    nick        TEXT,
    at          INTEGER NOT NULL,
    PRIMARY KEY (owner_id, nick_key)
  );
  `,
  // 3: nick keys move to the one canonical nick form (NFKC, Turkish lowercase, spaces and
  // hyphens folded). The keys are HMACs of the secret, so the re-key of users, verifications
  // and quiz blocks runs in the app on its next start (verify.js rekeyNicks): pending -> done
  `
  ALTER TABLE verifications ADD COLUMN typed_nick TEXT; -- display only: the nick as typed (lowercased), shown back to its browser
  INSERT INTO meta(key, value) VALUES('nick_rekey', 'pending') ON CONFLICT(key) DO UPDATE SET value = 'pending';
  `,
];

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  migrate(db);

  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = db.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };
  let depth = 0;
  return {
    raw: db,
    get: (sql, ...p) => prep(sql).get(...p),
    all: (sql, ...p) => prep(sql).all(...p),
    run: (sql, ...p) => prep(sql).run(...p),
    /** Synchronous transaction; never await inside fn. */
    tx(fn) {
      if (depth > 0) return fn();
      db.exec('BEGIN IMMEDIATE');
      depth++;
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => db.close(),
  };
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get();
  let v = row ? Number(row.value) : 0;
  while (v < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      v++;
      db.prepare("INSERT INTO meta(key, value) VALUES('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(v));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
