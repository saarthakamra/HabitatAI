"""Send grouped limit alerts through the configured HTTPS email provider."""
import json
import logging
import os
import sqlite3
from time import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from .assistant_usage import transaction

logger = logging.getLogger(__name__)
REASONS = {
    'session_limit': 'Browser session cap',
    'network_limit': 'Network rate limit',
    'limit': 'App-wide Gemini budget',
    'cooldown': 'Gemini provider limit',
}


def record_limit(reason):
    logger.info('Gemini request blocked: %s', reason)
    key = os.getenv('RESEND_API_KEY')
    recipient = os.getenv('HABITAT_ALERT_TO')
    sender = os.getenv('HABITAT_ALERT_FROM')
    if not all((key, recipient, sender)):
        return
    now = time()
    try:
        with transaction() as connection:
            connection.execute(
                'INSERT INTO alert_counts VALUES (?,1) ON CONFLICT(reason) DO UPDATE SET count=count+1',
                (reason,),
            )
            previous = connection.execute('SELECT sent FROM alert_clock WHERE id=1').fetchone()
            if previous and now - previous[0] < 3600:
                return
            counts = connection.execute('SELECT reason,count FROM alert_counts ORDER BY reason').fetchall()
            connection.execute('INSERT OR REPLACE INTO alert_clock VALUES (1,?)', (now,))
        details = '\n'.join(f'{REASONS[name]}: {count}' for name, count in counts)
        body = json.dumps({
            'from': sender, 'to': [recipient],
            'subject': 'HabitatAI Gemini usage limit reached',
            'text': 'HabitatAI blocked Gemini requests after reaching a limit.\n\n' + details,
        }).encode()
        request = Request('https://api.resend.com/emails', data=body, headers={
            'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json',
            'User-Agent': 'HabitatAI/1.0',
        })
        with urlopen(request, timeout=8):
            pass
        with transaction() as connection:
            connection.executemany('UPDATE alert_counts SET count=count-? WHERE reason=?',
                                   [(count, name) for name, count in counts])
            connection.execute('DELETE FROM alert_counts WHERE count<=0')
    except HTTPError as error:
        logger.warning('Gemini limit email rejected with HTTP %s', error.code)
        with transaction() as connection:
            connection.execute('UPDATE alert_clock SET sent=? WHERE id=1 AND sent=?', (now-3540, now))
    except (OSError, sqlite3.Error) as error:
        logger.warning('Gemini limit email delivery failed: %s', type(error).__name__)
