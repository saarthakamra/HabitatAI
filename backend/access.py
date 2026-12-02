"""Optional code gate for the hosted studio."""
import hashlib
import hmac
import os
from ipaddress import ip_address
from secrets import token_hex

from fastapi import Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

COOKIE = 'habitat_access'
VISITOR_COOKIE = 'habitat_visitor'
PUBLIC_BRAND_ASSETS = frozenset(('/brand/habitat-lockup.png', '/brand/habitat-mark.svg'))


def unlock_screen(failed=False, status=200):
    message = '<p role="alert">Incorrect access code.</p>' if failed else ''
    return HTMLResponse(f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#151515"><title>HabitatAI — Room Studio</title>
<link rel="icon" href="/brand/habitat-mark.svg" type="image/svg+xml">
<style>
*{{box-sizing:border-box}}
:root{{color-scheme:dark;font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#151515;color:#f3f3f3}}
body{{margin:0;min-height:100vh}}
.shell{{min-height:100vh;max-width:1440px;margin:auto;padding:34px clamp(24px,5vw,76px) 40px;display:flex;flex-direction:column}}
header{{display:flex;align-items:center;justify-content:space-between}}
.brand{{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit}}
.mark{{display:block;width:37px;height:37px}}
.course{{color:#b4b4b4;font-size:13px;text-align:right}}
.content{{flex:1;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(320px,.9fr);align-items:center;gap:clamp(32px,6vw,90px);padding:55px clamp(0px,3vw,48px)}}
.story{{margin:0;max-width:560px;width:100%;justify-self:center}}
.story img{{display:block;width:100%;height:auto;aspect-ratio:1.35;object-fit:cover;mix-blend-mode:lighten}}
.login{{width:100%;max-width:350px;justify-self:center}}
h1{{font-size:clamp(26px,3vw,36px);line-height:1.15;letter-spacing:-.045em;margin:0 0 10px}}
.intro{{color:#999999;font-size:14px;margin:0 0 31px}}
label{{display:block;font-size:12px;color:#c4c4c4;margin-bottom:8px}}
input,button{{box-sizing:border-box;width:100%;height:51px;padding:0 14px;font:inherit;border-radius:3px}}
input{{background:#202020;border:1px solid #484848;color:#f3f3f3;letter-spacing:.08em;transition:border-color .18s,box-shadow .18s}}
input:focus{{outline:none;border-color:#d7d7d7;box-shadow:0 0 0 2px #e8e8e822}}
button{{margin-top:11px;background:#efefef;color:#121212;border:1px solid #efefef;font-size:14px;font-weight:650;cursor:pointer;transition:background .18s,color .18s}}
button:hover{{background:#d5d5d5;border-color:#d5d5d5}}
button:focus-visible{{outline:2px solid #f4f4f4;outline-offset:3px}}
[role=alert]{{color:#b8b8b8;font-size:13px;margin:10px 0 0}}
footer{{color:#a0a0a0;font-size:11px;letter-spacing:.08em;text-transform:uppercase}}
@media(max-width:820px){{.content{{grid-template-columns:1fr;align-content:center;gap:18px;padding:32px 0}}.story img{{aspect-ratio:1.8}}}}
@media(max-width:520px){{.shell{{padding:20px}}.content{{padding:24px 0}}.course{{font-size:12px}}}}
</style>
<div class="shell">
<header><a class="brand" href="/" aria-label="HabitatAI home"><img class="mark" src="/brand/habitat-mark.svg" alt="" width="37" height="37"></a><span class="course">Samsung Innovation Campus</span></header>
<div class="content">
<figure class="story">
<img src="/brand/habitat-lockup.png" alt="HabitatAI Room Studio" width="1254" height="1254" fetchpriority="high">
</figure>
<main class="login"><h1>Unlock the studio</h1><p class="intro">Enter your access code to continue.</p>
<form action="/unlock" method="post">
<label for="code">Access code</label>
<input id="code" name="code" type="password" required maxlength="128" autocomplete="current-password" aria-describedby="access-error">
<div id="access-error">{message}</div>
<button type="submit">Enter the studio <span aria-hidden="true">↗</span></button>
</form></main></div>
<footer>Private preview</footer></div></html>''', status_code=status,
                        headers={'Cache-Control':'no-store'})


async def require_access(request: Request, call_next):
    code = os.getenv('HABITAT_ACCESS_CODE')
    if request.url.path == '/healthz' or (
        request.method in ('GET', 'HEAD') and request.url.path in PUBLIC_BRAND_ASSETS
    ):
        return await call_next(request)
    email_configured = all(os.getenv(name) for name in (
        'RESEND_API_KEY', 'HABITAT_ALERT_FROM', 'HABITAT_ALERT_TO',
    ))
    hosted = bool(os.getenv('RENDER'))
    public = os.getenv('HABITAT_PUBLIC_STUDIO', '1' if hosted else '0') == '1'
    if public and email_configured:
        if request.url.path != '/api/assistant/interpret' or request.method != 'POST':
            return await call_next(request)
        key = os.getenv('GEMINI_API_KEY', '')
        if not key:
            return await call_next(request)
        raw = request.cookies.get(VISITOR_COOKIE, '')
        visitor, _, signature = raw.partition('.')

        def sign(value):
            return hmac.new(key.encode(), value.encode(), hashlib.sha256).hexdigest()

        fresh = len(visitor) != 32 or not hmac.compare_digest(signature.encode(), sign('session:'+visitor).encode())
        if fresh:
            visitor = token_hex(16)
        host = request.client.host if request.client else 'unknown'
        if hosted and request.headers.get('cf-ray'):
            # Render's public ingress sits behind Cloudflare, which sets this header.
            try:
                host = str(ip_address(request.headers.get('cf-connecting-ip', '')))
            except ValueError:
                pass
        request.state.gemini_visitor = (visitor, sign('network:'+host))
        response = await call_next(request)
        if fresh:
            response.set_cookie(VISITOR_COOKIE, visitor+'.'+sign('session:'+visitor),
                                httponly=True, samesite='lax',
                                secure=request.url.scheme=='https' or bool(os.getenv('RENDER')))
        return response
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
