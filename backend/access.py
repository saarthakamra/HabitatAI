"""Optional code gate for the hosted studio."""
import hashlib
import hmac
import os

from fastapi import Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

COOKIE = 'habitat_access'


def unlock_screen(failed=False, status=200):
    message = '<p role="alert">Incorrect access code.</p>' if failed else ''
    return HTMLResponse(f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Unlock HabitatAI</title>
<style>
:root{{color-scheme:light dark;font:16px system-ui;background:#141c28;color:#edf2fa}}
body{{margin:0;display:grid;min-height:100vh;place-items:center}}
main{{padding:2rem;border:1px solid #42536e;border-radius:12px;width:min(22rem,80vw);background:#1d293a}}
input,button{{box-sizing:border-box;width:100%;padding:.7rem;margin-top:.5rem;font:inherit}}
button{{background:#3768c8;color:white;border:0;border-radius:5px}}
</style><main><h1>Unlock HabitatAI</h1><form action="/unlock" method="post">
<label for="code">Access code</label><input id="code" name="code" type="password" required maxlength="128" autofocus>
{message}<button>Unlock studio</button></form></main></html>''', status_code=status,
                        headers={'Cache-Control':'no-store'})


async def require_access(request: Request, call_next):
    code = os.getenv('HABITAT_ACCESS_CODE')
    if request.url.path == '/healthz':
        return await call_next(request)
    if not code:
        if os.getenv('RENDER') and os.getenv('GEMINI_API_KEY'):
            return JSONResponse({'detail':'Configure the studio access code first.'},status_code=503)
        return await call_next(request)
    token = hmac.new(code.encode(), b'habitatai:submission-access:v1', hashlib.sha256).hexdigest()
    if request.url.path == '/unlock' and request.method == 'POST':
        form = await request.form()
        submitted = form.get('code')
        if not isinstance(submitted,str) or not hmac.compare_digest(submitted.encode(),code.encode()):
            return unlock_screen(True,401)
        response = RedirectResponse('/',status_code=303)
        response.set_cookie(COOKIE,token,httponly=True,samesite='lax',max_age=86400,
                            secure=request.url.scheme=='https' or bool(os.getenv('RENDER')))
        return response
    if hmac.compare_digest(request.cookies.get(COOKIE,'').encode(),token.encode()):
        return await call_next(request)
    if request.url.path.startswith('/api/') or request.method!='GET':
        return JSONResponse({'detail':'Unlock the studio first.'},status_code=401)
    return unlock_screen()
