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
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#151515"><title>HabitatAI — Private studio</title>
<style>
*{{box-sizing:border-box}}
:root{{color-scheme:dark;font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#151515;color:#f3f3f3}}
body{{margin:0;min-height:100vh;background:radial-gradient(ellipse at 18% 14%,#212121 0,transparent 38%),#151515}}
.shell{{min-height:100vh;max-width:1440px;margin:auto;padding:34px clamp(24px,5vw,76px) 40px;display:flex;flex-direction:column}}
header{{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #2a2a2a;padding-bottom:23px}}
.brand{{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit}}
.mark{{width:37px;height:37px;display:grid;place-items:center;border:1px solid #555555;border-radius:50%;font-size:18px;color:#f3f3f3}}
.brand strong{{font-size:16px;letter-spacing:-.04em}}
.brand small,.status{{display:block;color:#929292;font-size:11px;letter-spacing:.13em;text-transform:uppercase}}
.status{{display:flex;align-items:center;gap:8px}}
.status i{{width:6px;height:6px;background:#b7b7b7;border-radius:50%}}
.content{{flex:1;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(360px,.9fr);align-items:center;gap:clamp(45px,9vw,140px);padding:55px 5vw}}
.story{{max-width:540px}}
.eyebrow{{font-size:11px;color:#a8a8a8;letter-spacing:.18em;text-transform:uppercase}}
h1{{font-size:clamp(42px,6vw,78px);line-height:.99;letter-spacing:-.075em;font-weight:550;margin:20px 0}}
.story>p{{max-width:390px;color:#a3a3a3;font-size:16px;line-height:1.7;margin:0}}
.plan{{margin-top:52px;max-width:480px;border:1px solid #343434;border-radius:4px;padding:22px 24px 17px;background:linear-gradient(140deg,#151515,#0e0e0e 70%);position:relative;overflow:hidden}}
.plan:after{{content:"";position:absolute;inset:0;background:linear-gradient(115deg,transparent 25%,#ffffff05 50%,transparent 75%);pointer-events:none}}
.plan svg{{display:block;width:100%;height:auto}}
.plan-meta{{display:flex;justify-content:space-between;margin-top:14px;font:10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#858585;letter-spacing:.08em}}
.login{{width:100%;max-width:430px;justify-self:end;border:1px solid #343434;border-radius:5px;background:#111111;padding:clamp(25px,4vw,42px);box-shadow:0 28px 90px #10101088}}
.login .eyebrow{{color:#999999}}
h2{{font-size:28px;line-height:1.15;letter-spacing:-.045em;margin:13px 0 7px}}
.intro{{color:#999999;font-size:14px;margin:0 0 31px}}
label{{display:block;font-size:12px;color:#c4c4c4;margin-bottom:8px}}
input,button{{box-sizing:border-box;width:100%;height:51px;padding:0 14px;font:inherit;border-radius:3px}}
input{{background:#151515;border:1px solid #484848;color:#f3f3f3;letter-spacing:.08em;transition:border-color .18s,box-shadow .18s}}
input:focus{{outline:none;border-color:#d7d7d7;box-shadow:0 0 0 2px #e8e8e822}}
button{{margin-top:11px;background:#efefef;color:#121212;border:1px solid #efefef;font-size:14px;font-weight:650;cursor:pointer;transition:background .18s,color .18s}}
button:hover{{background:#d5d5d5;border-color:#d5d5d5}}
button:focus-visible{{outline:2px solid #f4f4f4;outline-offset:3px}}
[role=alert]{{color:#b8b8b8;font-size:13px;margin:10px 0 0}}
.footnote{{display:flex;align-items:center;gap:8px;border-top:1px solid #2a2a2a;margin-top:25px;padding-top:17px;color:#8e8e8e;font-size:11px}}
.footnote svg{{flex:none}}
footer{{display:flex;justify-content:space-between;gap:12px;border-top:1px solid #2a2a2a;padding-top:16px;color:#747474;font-size:10px;letter-spacing:.08em;text-transform:uppercase}}
@media(max-width:820px){{.content{{grid-template-columns:1fr;gap:34px;padding:48px 0}}.story{{max-width:600px}}.plan{{margin-top:28px}}.login{{justify-self:start;max-width:600px}}}}
@media(max-width:520px){{.shell{{padding:20px}}.status{{font-size:9px}}.content{{padding:38px 0}}.plan{{padding:14px}}footer{{font-size:9px}}}}
</style>
<div class="shell"><header><a class="brand" href="/" aria-label="HabitatAI"><span class="mark">⌂</span><span><strong>HabitatAI</strong><small>Spatial intelligence studio</small></span></a><span class="status"><i></i> Private preview</span></header>
<div class="content"><section class="story"><span class="eyebrow">A more considered way to design</span><h1>Make room<br>for what matters.</h1><p>Explore a space that adapts to your ideas, your dimensions, and the way you live.</p><div class="plan"><svg viewBox="0 0 440 205" fill="none" aria-label="Minimal bedroom floor plan illustration"><path d="M44 28H379V177H44V28Z" stroke="#777777" stroke-width="2"/><path d="M44 132H111M156 132H222M222 132V177M222 28V82M222 114V132" stroke="#151515" stroke-width="8"/><path d="M44 132H110M222 83V112" stroke="#c6c6c6" stroke-width="1.5"/><path d="M110 132A44 44 0 0 1 154 176" stroke="#6c6c6c" stroke-width="1" stroke-dasharray="3 4"/><rect x="265" y="49" width="91" height="75" rx="2" stroke="#a8a8a8" stroke-width="1.5"/><path d="M273 57H348V115H273zM283 66h25v15h-25zM313 66h25v15h-25z" stroke="#6f6f6f"/><rect x="271" y="139" width="67" height="22" rx="1" stroke="#8c8c8c"/><path d="M303 124v15M280 161v7M329 161v7" stroke="#777777"/><circle cx="222" cy="98" r="3" fill="#e2e2e2"/><path d="M218 98h8m-4-4v8" stroke="#e2e2e2" stroke-width=".8"/></svg><div class="plan-meta"><span>ROOM STUDY · 01</span><span>4.0 × 3.5 M</span></div></div></section>
<main class="login"><span class="eyebrow">Your studio is ready</span><h2>Welcome back.</h2><p class="intro">Enter your access code to continue to HabitatAI.</p><form action="/unlock" method="post">
<label for="code">ACCESS CODE</label><input id="code" name="code" type="password" required maxlength="128" autofocus autocomplete="current-password" aria-describedby="access-error">
<div id="access-error">{message}</div><button type="submit">Enter the studio <span aria-hidden="true">↗</span></button></form><div class="footnote"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 6V4.5a4 4 0 0 1 8 0V6m-8 0h8v6H3V6Z" stroke="currentColor" stroke-width="1.2"/><circle cx="7" cy="8.8" r=".8" fill="currentColor"/></svg>Private preview · Your session stays on this device</div></main></div>
<footer><span>HabitatAI</span><span>Spaces shaped around you</span><span>Samsung Innovation Campus</span></footer></div></html>''', status_code=status,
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
