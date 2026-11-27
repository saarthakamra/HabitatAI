import asyncio
import base64
import json
import logging
from pathlib import Path
from threading import BoundedSemaphore
from time import monotonic
from typing import Literal

import cv2
import numpy as np
import pymupdf
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from .access import require_access
from .assistant import router as assistant_router
from .solver import PRODUCTS, PRODUCT_GROUPS, catalogue, instance_ids, item_category, minimum_products, solve, solve_decorated, validate
from .vision import recognize

app = FastAPI(title='HabitatAI')
app.include_router(assistant_router)
app.middleware('http')(require_access)
logger = logging.getLogger(__name__)
live_search_slot = BoundedSemaphore(1)
LIVE_SEARCH_SECONDS = 45


@app.get('/healthz')
def health():
    return {'status':'ok'}


Category = Literal['bed', 'desk', 'wardrobe', 'shelf', 'lamp', 'rug', 'chair', 'table']


class Opening(BaseModel):
    kind: Literal['door', 'window']
    wall: Literal['top', 'right', 'bottom', 'left']
    start: int = Field(ge=0)
    size: int = Field(ge=20)


class Room(BaseModel):
    width: int = Field(ge=150, le=850)
    height: int = Field(ge=150, le=850)
    openings: list[Opening] = Field(max_length=2)

    @model_validator(mode='after')
    def check_openings(self):
        if sum(o.kind == 'door' for o in self.openings) != 1:
            raise ValueError('Confirm exactly one entrance door.')
        for opening in self.openings:
            length = self.width if opening.wall in ('top','bottom') else self.height
            perpendicular = self.height if opening.wall in ('top','bottom') else self.width
            if opening.start + opening.size > length or opening.size >= perpendicular:
                raise ValueError('Keep each opening on its wall and within the room.')
        return self


class Item(BaseModel):
    sku: str
    x: int = Field(ge=-2000, le=2000)
    y: int = Field(ge=-2000, le=2000)
    rotation: Literal[0, 90, 180, 270]

    @model_validator(mode='after')
    def check_sku(self):
        if self.sku not in PRODUCTS:
            raise ValueError('Unknown catalogue item.')
        return self


class PlacementRequest(BaseModel):
    room: Room
    items: dict[str, Item]
    adjacent: list[tuple[str,str]] = Field(default_factory=list, max_length=12)
    under: list[tuple[str,str]] = Field(default_factory=list, max_length=12)

    @model_validator(mode='after')
    def check_categories(self):
        if any(PRODUCTS[item.sku][0] != item_category(category) for category,item in self.items.items()):
            raise ValueError('Furniture category and SKU must match.')
        if any(a not in self.items or b not in self.items or item_category(a)!='rug' or item_category(b)=='rug' for a,b in self.under):
            raise ValueError('An under-furniture requirement needs a rug and a piece of furniture.')
        return self


class LayoutRequest(BaseModel):
    room: Room
    budget: int = Field(ge=0, le=1000000)
    source: Literal['demo', 'ikea'] = 'demo'
    decorate: bool = False
    prefer_walking: bool = False
    minimum_walking: float = Field(default=0, ge=0, le=100)
    required: list[Category] = Field(min_length=1, max_length=12)
    locked: dict[str, Item] = Field(default_factory=dict)
    current: dict[str, Item] = Field(default_factory=dict)
    product_choices: dict[str, str] = Field(default_factory=dict, max_length=12)

    adjacent: list[tuple[str,str]] = Field(default_factory=list, max_length=12)
    under: list[tuple[str,str]] = Field(default_factory=list, max_length=12)

    @model_validator(mode='after')
    def check_requirements(self):
        slots = set(instance_ids(self.required))
        if not self.locked.keys() <= slots:
            raise ValueError('Required furniture must include all locked pieces.')
        if any(a == b or a not in slots or b not in slots for a,b in self.adjacent):
            raise ValueError('Each side-by-side constraint must reference two requested pieces.')
        if any(a not in slots or b not in slots or item_category(a)!='rug' or item_category(b)=='rug' for a,b in self.under):
            raise ValueError('An under-furniture requirement needs a rug and a piece of furniture.')
        for slot, sku in self.product_choices.items():
            if slot not in slots or sku not in PRODUCT_GROUPS[self.source] or PRODUCTS[sku][0] != item_category(slot):
                raise ValueError('Each chosen product must match a requested furniture slot and catalogue.')
            if slot in self.locked and self.locked[slot].sku != sku:
                raise ValueError('Unlock a piece before changing its product.')
        for items in (self.locked,self.current):
            if any(item.sku not in PRODUCT_GROUPS[self.source] for item in items.values()):
                raise ValueError('Furniture must belong to the selected catalogue.')
            if any(PRODUCTS[item.sku][0] != item_category(category) for category,item in items.items()):
                raise ValueError('Furniture category and SKU must match.')
        return self


@app.get('/api/catalogue')
def get_catalogue():
    return catalogue()


@app.post('/api/parse')
@app.post('/parse')
def parse(file: UploadFile = File(...)):
    data = file.file.read(12_000_001)
    if not data or len(data) > 12_000_000:
        raise HTTPException(400, 'Choose a file smaller than 12 MB.')
    try:
        if data.startswith(b'%PDF'):
            with pymupdf.open(stream=data, filetype='pdf') as pdf:
                if len(pdf) != 1:
                    raise ValueError('Upload a one-page PDF.')
                page = pdf[0]
                scale = min(2, 1300/max(page.rect.width,page.rect.height))
                pix = page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),colorspace=pymupdf.csGRAY)
                gray = np.frombuffer(pix.samples,np.uint8).reshape(pix.height,pix.width)
        else:
            if not data.startswith((b'\x89PNG',b'\xff\xd8')):
                raise ValueError('Choose a PNG, JPG, or one-page PDF.')
            gray = cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_GRAYSCALE)
            if gray is None or min(gray.shape) < 80:
                raise ValueError('Choose a clear PNG, JPG, or one-page PDF.')
        if max(gray.shape) > 1300:
            scale = 1300/max(gray.shape)
            gray = cv2.resize(gray,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        try:
            geometry = recognize(gray)
            detected = True
        except ValueError:
            height,width = gray.shape
            geometry = {'x':round(width*.15),'y':round(height*.15),'width':round(width*.7),
                        'height':round(height*.7),'openings':[]}
            detected = False
        encoded = base64.b64encode(cv2.imencode('.png',gray)[1]).decode()
        return {'geometry':geometry, 'width':gray.shape[1], 'height':gray.shape[0],
                'image':f'data:image/png;base64,{encoded}', 'detected':detected}
    except (ValueError, RuntimeError, cv2.error) as exc:
        raise HTTPException(400,str(exc)) from exc


@app.post('/api/layouts')
@app.post('/layouts')
def layouts(request: LayoutRequest):
    return build_layouts(request)


def build_layouts(request, **search_options):
    data = request.model_dump()
    decorate = data.pop('decorate')
    result = (solve_decorated if decorate else solve)(**data, **search_options)
    if not result['layouts']:
        slots = list(instance_ids(data['required']))
        lowest = minimum_products(slots, PRODUCT_GROUPS[data['source']],
                                  data['locked'], data['product_choices'])
        if len(lowest) == len(slots):
            result['minimum'] = sum(PRODUCTS[sku][5] for sku in lowest.values())
            result['minimumItems'] = [
                {'slot': slot, 'sku': sku, 'price': PRODUCTS[sku][5],
                 'locked': slot in data['locked'], 'selected': slot in data['product_choices']}
                for slot, sku in lowest.items()
            ]
    return result


@app.post('/api/layouts/progress')
async def layout_progress(request: LayoutRequest):
    async def events():
        if not live_search_slot.acquire(blocking=False):
            yield json.dumps({'error': 'Another layout search is running. Try again in a moment.'}) + '\n'
            return

        loop = asyncio.get_running_loop()
        updates = asyncio.Queue()
        started = monotonic()

        def report(stage):
            loop.call_soon_threadsafe(updates.put_nowait, {'stage': stage})

        def run():
            try:
                result = build_layouts(request, time_limit=LIVE_SEARCH_SECONDS, progress=report)
                report('report')
                loop.call_soon_threadsafe(updates.put_nowait, {'result': result})
            except Exception:
                logger.exception('Live layout search failed')
                loop.call_soon_threadsafe(updates.put_nowait, {'error': 'The layout search failed. Please try again.'})
            finally:
                live_search_slot.release()

        loop.run_in_executor(None, run)
        stage = 'budget'
        yield json.dumps({'stage': stage, 'elapsed': 0, 'searchLimit': LIVE_SEARCH_SECONDS}) + '\n'
        while True:
            try:
                update = await asyncio.wait_for(updates.get(), timeout=1)
            except asyncio.TimeoutError:
                update = {}
            if 'result' in update or 'error' in update:
                yield json.dumps(update) + '\n'
                return
            stage = update.get('stage', stage)
            yield json.dumps({'stage': stage, 'elapsed': int(monotonic()-started),
                              'searchLimit': LIVE_SEARCH_SECONDS}) + '\n'

    return StreamingResponse(events(), media_type='application/x-ndjson',
                             headers={'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no'})


@app.post('/api/validate-placement')
@app.post('/validate-placement')
def validate_placement(request: PlacementRequest):
    return validate(request.room.model_dump(),{slot:item.model_dump() for slot,item in request.items.items()},request.adjacent,request.under)


dist = Path(__file__).resolve().parents[1]/'dist'
if dist.is_dir():
    app.mount('/', StaticFiles(directory=dist, html=True), name='studio')
