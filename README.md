# HabitatAI

**[Open the live HabitatAI studio ↗](https://habitatai-irzt.onrender.com)**

HabitatAI turns a single bedroom blueprint into a dimensioned 2D plan and an interactive 3D room. The layout solver keeps furniture inside the room and under budget, preserves locked placements, and checks that the entrance and furniture access routes remain usable.

## Run locally

Use Node 22.12+ and Python 3.11–3.13.

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open [the local studio](http://127.0.0.1:8000/). With dependencies installed, the built studio, sample plan, fonts, and model work offline. For frontend development, run `npm run dev` in a separate terminal and keep the API running on port 8000.

## 90-second demo

1. Select **Analyze sample plan**. Point out the detected outline and openings. The sample starts with two marked points and a known 400 cm span. Select **Confirm & furnish** to reveal the 3D room.
2. Show the ₹53,500 estimate with the ₹60,000 cap. Lock **Oak study desk** from its furniture row. Select **₹45,000**, then **Redesign room**.
3. Point out the slim wardrobe, the ₹8,500 saving, and the unchanged desk. Select **Check clearances** to show the door swing and access paths on the blueprint.
4. Drag the wardrobe into the shaded door swing. The app rejects the move and leaves a red outline of the rejected placement. **Undo redesign** restores the earlier layout and budget.

**Use pre-confirmed sample** supplies the reference geometry directly if the parser needs to be bypassed during the demo. Live optimization still runs.

## Model and verification

The included CPU checkpoint was trained on 180 procedurally drawn plans. A learned linear model ranks wall bands and a 5-nearest-neighbor classifier identifies door and window candidates. It targets clean, axis-aligned drawings of a single rectangular room. Geometry remains editable and scale is always user-confirmed. Real architectural drawings can require corrections. Prices are illustrative catalogue estimates.

```sh
.venv/bin/python -m backend.vision     # rebuild model and sample blueprint
.venv/bin/python -m backend.evaluate   # held-out synthetic plans and solver checks
```

On a 60-plan synthetic holdout, room-mask IoU was 1.000 versus 0.333 for the peak-projection OpenCV baseline. Zero doors were missing or assigned to the wrong wall. This tests the drawing generator's supported styles and measures door presence and wall assignment. Position accuracy and real-drawing generalization remain unmeasured. The sample solver measured 0.92 seconds for the initial layouts and 0.17 seconds for the locked-desk redesign on the development machine.

## Extra rooms and photo mapping

Use **Example room** to load the Shoe Box, Bowling Alley, or Palatial Suite. These examples have known geometry and run through the live layout solver.

Choose **Map a room photo** to turn a wide-angle room photo into a top-down blueprint. Mark the four wall–floor corners in order, enter the measured width and depth, and mark both door jambs at floor level. A perspective transform projects the jambs onto the plan. If the door is out of frame, enter its measurements manually. The photo stays in the browser. The resulting blueprint can be edited and furnished like an uploaded floor plan.

## Request a redesign in plain language

Furnish the sample bedroom with **IKEA India**, then enter “Keep the MICKE desk, stay under 35 hazaar, and give me more walking space” in **Tell us what you need**. Preview the interpretation, edit any field, and choose **Apply & redesign**. The interpreter runs locally and supports budget caps, adding or omitting existing furniture categories, locking placements, and a walking-space preference. It uses phrase rules and product aliases. The solver ranks the valid candidates it finds by estimated reachable walking area when that preference is enabled.

### Use Gemini instead of offline phrase matching

From the project directory, run `bash start-gemini.sh` and enter your API key at the hidden Terminal prompt. Open [the Gemini-enabled studio](http://127.0.0.1:8001/). The key stays in the server process environment. You can set `GEMINI_MODEL` to override the default Gemini 3.1 Flash-Lite model.

The Gemini mode sends submitted text, the previous request, draft settings, and relevant furniture names and totals to Google. Room photos and floor plans stay local. If the API is unavailable, **Preview offline** uses the local phrase matcher. The solver still validates all proposed changes before accepting a layout.

Furniture quantities are editable in the request preview. Try “I need two wardrobes next to each other.” The two pieces can be selected and locked independently, and the solver checks that they stay aligned and separated by at most 10 cm. Dragging a piece also checks its side-by-side requirement. The IKEA snapshot includes BILLY and KALLAX shelving, LAUTERS lighting, and STOENSE rugs. Rugs can sit beneath furniture and do not reduce modeled walking area.

Recognized quantity requests can be previewed locally. Gemini usage and reusable proposals are stored locally in `.habitatai/gemini.sqlite3` across restarts. Clear proposals without removing usage history by letting them expire after 30 minutes. The app stores structured cached proposals without free-text notes, plus usage totals and hashed identifiers. The local defaults are eight calls per rolling minute, 80 per rolling day, and 120,000 accounted tokens per rolling day. These can be tuned with `HABITAT_GEMINI_RPM`, `HABITAT_GEMINI_RPD`, and `HABITAT_GEMINI_TPD`. The provider quota still applies, including usage from other apps. If Gemini returns a rate-limit response, HabitatAI cools down and offers offline preview.

Select a room purpose to start with a bedroom, student bedroom, home office, or guest room mix. The IKEA list supports search by product, category, or article number. You can ask for a relationship across categories, for example “Make it a guest room and put a lamp beside the bed.” The solver enforces a gap of up to 40 cm for different furniture types, with overlapping projections along the shared edge. Matched pairs of the same category keep the tighter side-by-side alignment rule.

Use **Use in layout** in the IKEA browser to require the selected article while letting HabitatAI choose its position. **Add another** adds an additional copy. Product choices can be made before loading a floor plan and cleared separately from placement locks. In plain language, use a unique product name or its article number, such as “Use TORALD” or “Use 704.939.56.”

The IKEA product snapshot lives in `backend/ikea_india.json`. Each record pairs a product link with the full installed dimensions in centimeters and a reference price in rupees. `quality` is HabitatAI’s ranking preference for interchangeable products. Add a record under its IKEA article number and restart the backend to load it.

## Deploy from a private GitHub repository

The Docker build bundles the React frontend and FastAPI solver into one service. Render can deploy it from a private GitHub repository. In the Render dashboard, create a Blueprint, connect the repository, and apply `render.yaml`. The default configuration uses the free plan. The deployed URL is public even though the source repository is private.

Render prompts for `HABITAT_ACCESS_CODE` and `GEMINI_API_KEY` when creating the Blueprint. Enter the submission code and Gemini key there. The code unlocks the studio for 24 hours through an HTTP-only cookie. Share the submission URL and code separately. The free service stores Gemini usage and cache data under `/tmp`, which can reset on a restart. For persistence, use a paid persistent disk and point `HABITAT_GEMINI_DB` at a writable path on it.

### Public studio and Gemini limit alerts

On Render the studio opens publicly once `RESEND_API_KEY`,
`HABITAT_ALERT_FROM` (a sender authorized by Resend), and `HABITAT_ALERT_TO`
(the alert inbox) are configured. Set `HABITAT_PUBLIC_STUDIO=0` to restore
the access-code page, or set it to `1` to enable public mode locally with
email configured. Render requests use the client address supplied by Cloudflare
when available.

Public Gemini usage is limited to 10 calls per browser session in a rolling
24-hour window and two per IP per minute, subject to the app-wide caps.
Offline request previews remain available. The first blocked request triggers
an email. Further blocks are counted by reason and can be included in the next
alert when a block occurs after the one-hour cooldown.
