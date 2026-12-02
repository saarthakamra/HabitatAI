"""Persistent, transactional Gemini limits for the local studio."""
import os
from contextlib import contextmanager
from pathlib import Path
import sqlite3
from time import time

MINUTE = 60
DAY = 86400
CACHE_TTL = 1800
CACHE_LIMIT = 128


def limit(name, default):
    raw = os.environ.get(name, '')
    return int(raw) if raw.isascii() and raw.isdecimal() and len(raw) <= 9 and int(raw) > 0 else default


def limits():
    return (limit('HABITAT_GEMINI_RPM', 8), limit('HABITAT_GEMINI_RPD', 80),
            limit('HABITAT_GEMINI_TPD', 120_000))


@contextmanager
def transaction():
    path = Path(os.environ.get('HABITAT_GEMINI_DB', Path(__file__).resolve().parents[1] / '.habitatai' / 'gemini.sqlite3'))
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=2)
    try:
        connection.executescript("""
            CREATE TABLE IF NOT EXISTS calls (
                id INTEGER PRIMARY KEY, scope TEXT, digest TEXT, created REAL, tokens INTEGER, pending INTEGER
            );
            CREATE INDEX IF NOT EXISTS calls_scope_time ON calls(scope, created);
            CREATE TABLE IF NOT EXISTS proposals (digest TEXT PRIMARY KEY, created REAL, body TEXT);
            CREATE TABLE IF NOT EXISTS cooldowns (scope TEXT PRIMARY KEY, until REAL);
            CREATE TABLE IF NOT EXISTS public_calls (
                session TEXT, network TEXT, created REAL
            );
            CREATE INDEX IF NOT EXISTS public_session ON public_calls(session, created);
            CREATE INDEX IF NOT EXISTS public_network ON public_calls(network, created);
            CREATE TABLE IF NOT EXISTS alert_counts (reason TEXT PRIMARY KEY, count INTEGER);
            CREATE TABLE IF NOT EXISTS alert_clock (id INTEGER PRIMARY KEY, sent REAL);
        """)
        connection.execute('BEGIN IMMEDIATE')
        yield connection
        connection.commit()
    finally:
        connection.close()


def usage_row(connection, scope, now):
    row = connection.execute("""
        SELECT count(*), coalesce(sum(created > ?), 0), coalesce(sum(tokens), 0)
        FROM calls WHERE scope=? AND created>?
        """, (now-MINUTE, scope, now-DAY)).fetchone()
    return row


def reserve(scope, digest, estimated_tokens, visitor=None):
    now = time()
    rpm, rpd, tpd = limits()
    with transaction() as connection:
        connection.execute('DELETE FROM calls WHERE created <= ?', (now-DAY,))
        connection.execute('DELETE FROM proposals WHERE created <= ?', (now-CACHE_TTL,))
        connection.execute('DELETE FROM cooldowns WHERE until <= ?', (now,))
        cached = connection.execute('SELECT body FROM proposals WHERE digest=?', (digest,)).fetchone()
        if cached:
            return 'cached', cached[0]
        if connection.execute('SELECT 1 FROM cooldowns WHERE scope=?', (scope,)).fetchone():
            return 'cooldown', None
        if connection.execute('SELECT 1 FROM calls WHERE digest=? AND pending=1 AND created>?',
                              (digest, now-MINUTE)).fetchone():
            return 'duplicate', None
        day, minute, tokens = usage_row(connection, scope, now)
        if visitor:
            session, network = visitor
            connection.execute('DELETE FROM public_calls WHERE created <= ?', (now-DAY,))
            used = connection.execute('SELECT count(*) FROM public_calls WHERE session=?', (session,)).fetchone()[0]
            if used >= 10:
                return 'session_limit', None
            used = connection.execute('SELECT count(*) FROM public_calls WHERE network=? AND created>?',
                                      (network, now-MINUTE)).fetchone()[0]
            if used >= 2:
                return 'network_limit', None
        if minute >= rpm or day >= rpd or tokens + estimated_tokens > tpd:
            return 'limit', None
        if visitor:
            connection.execute('INSERT INTO public_calls VALUES (?,?,?)', (*visitor, now))
        call = connection.execute('INSERT INTO calls(scope,digest,created,tokens,pending) VALUES(?,?,?,?,1)',
                                  (scope,digest,now,estimated_tokens))
        return 'send', call.lastrowid


def finish(scope, digest, call_id, actual_tokens=None, proposal=None, cooldown=0):
    now = time()
    with transaction() as connection:
        connection.execute('UPDATE calls SET pending=0,tokens=coalesce(?,tokens) WHERE id=?',
                           (actual_tokens,call_id))
        if proposal is not None:
            connection.execute('INSERT OR REPLACE INTO proposals VALUES(?,?,?)', (digest,now,proposal))
            connection.execute('DELETE FROM proposals WHERE digest IN (SELECT digest FROM proposals ORDER BY created DESC LIMIT -1 OFFSET ?)',
                               (CACHE_LIMIT,))
        if cooldown:
            connection.execute('INSERT OR REPLACE INTO cooldowns VALUES(?,?)', (scope,now+cooldown))


def report(scope):
    with transaction() as connection:
        day, minute, tokens = usage_row(connection,scope,time())
    rpm,rpd,tpd = limits()
    return {'minute':minute,'day':day,'tokens':tokens,'rpm':rpm,'rpd':rpd,'tpd':tpd}
