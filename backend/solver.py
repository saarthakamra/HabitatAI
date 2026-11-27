import json
import os
from collections import Counter, deque
from math import ceil
from pathlib import Path
from random import Random
from time import monotonic

import numpy as np
from ortools.sat.python import cp_model

PRODUCTS = {
    'bed-oak': ('bed', 'Platform bed', 158, 205, 92, 25000, 100),
    'bed-frame': ('bed', 'Compact bed', 145, 198, 78, 19000, 72),
    'desk-oak': ('desk', 'Oak study desk', 120, 58, 75, 9500, 100),
    'desk-slim': ('desk', 'Writing desk', 95, 50, 74, 7000, 70),
    'wardrobe-oak': ('wardrobe', 'Double wardrobe', 150, 58, 205, 19000, 100),
    'wardrobe-slim': ('wardrobe', 'Slim wardrobe', 90, 53, 195, 10500, 76),
}
PRODUCT_FIELDS = ('category', 'name', 'width', 'depth', 'height', 'price', 'quality')
with Path(__file__).with_name('ikea_india.json').open(encoding='utf-8') as source_file:
    IKEA_CATALOGUE = json.load(source_file)
IKEA_PRODUCTS = {sku: tuple(entry[field] for field in PRODUCT_FIELDS)
                 for sku,entry in IKEA_CATALOGUE.items()}
PRODUCT_GROUPS = {'demo': PRODUCTS.copy(), 'ikea': IKEA_PRODUCTS}
PRODUCTS.update(IKEA_PRODUCTS)
PADDING = 20
GRID = 5


def item_category(instance):
    return instance.split(':', 1)[0]


def instance_ids(categories):
    counts = {}
    for category in categories:
        counts[category] = counts.get(category, 0) + 1
        yield category if counts[category] == 1 else f'{category}:{counts[category]}'


def neighbors(first, second):
    a,b,c,d = box(first)
    e,f,g,h = box(second)
    if PRODUCTS[first['sku']][0] != PRODUCTS[second['sku']][0]:
        vertical_overlap = min(d,h)-max(b,f)
        horizontal_overlap = min(c,g)-max(a,e)
        return ((vertical_overlap >= 10 and (0 <= e-c <= 40 or 0 <= a-g <= 40))
                or (horizontal_overlap >= 10 and (0 <= f-d <= 40 or 0 <= b-h <= 40)))
    if first['rotation'] != second['rotation']:
        return False
    if first['rotation'] in (0,180):
        aligned = b == f if first['rotation'] == 0 else d == h
        return aligned and (0 <= e-c <= 10 or 0 <= a-g <= 10)
    aligned = c == g if first['rotation'] == 90 else a == e
    return aligned and (0 <= f-d <= 10 or 0 <= b-h <= 10)


def box(item):
    _, _, w, d, *_ = PRODUCTS[item['sku']]
    if item['rotation'] % 180:
        w, d = d, w
    return item['x'], item['y'], item['x'] + w, item['y'] + d


def overlap(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def opening_box(room, door, depth):
    width, height = room['width'], room['height']
    a, b = door['start'], door['start'] + door['size']
    return {
        'top': (a, 0, b, depth), 'bottom': (a, height-depth, b, height),
        'left': (0, a, depth, b), 'right': (width-depth, a, width, b)
    }[door['wall']]


def blocked(room, item):
    x, y, right, bottom = box(item)
    kind = PRODUCTS[item['sku']][0]
    if x < 0 or y < 0 or right > room['width'] or bottom > room['height']:
        return 'This placement crosses the room boundary.'
    if kind == 'rug':
        return None
    for opening in room['openings']:
        if opening['kind'] == 'door' and overlap(box(item), opening_box(room, opening, opening['size'])):
            return 'This placement blocks the door swing.'
        if opening['kind'] == 'window' and PRODUCTS[item['sku']][4] >= 150:
            if overlap(box(item), opening_box(room, opening, 20)):
                return 'This placement would block the window.'
    return None


def access_points(item):
    x, y, right, bottom = box(item)
    # Small lamps and tables have a usable midpoint even when the edge inset spans their footprint.
    across = range(int(x+15), int(right-10), GRID) or ((x+right)//2,)
    along = range(int(y+15), int(bottom-10), GRID) or ((y+bottom)//2,)
    return {
        0: [(p, bottom+PADDING+GRID) for p in across],
        90: [(x-PADDING-GRID, p) for p in along],
        180: [(p, y-PADDING-GRID) for p in across],
        270: [(right+PADDING+GRID, p) for p in along],
    }


def desk_seat(desk, chair):
    if chair['rotation'] != (desk['rotation']+180)%360:
        return False
    side, forward = relative_to(desk, center(box(chair)))
    chair_side, toward_desk = relative_to(chair, center(box(desk)))
    width, desk_depth = PRODUCTS[desk['sku']][2:4]
    reach = (desk_depth + PRODUCTS[chair['sku']][3])/2 + 40
    return abs(side) <= width/2 and 0 < forward <= reach and abs(chair_side) <= width/2 and toward_desk > 0


def routes(room, items):
    entries = items.items() if isinstance(items, dict) else ((None, item) for item in items)
    width, height = room['width'], room['height']
    door = next(o for o in room['openings'] if o['kind'] == 'door')
    x1, y1, x2, y2 = opening_box(room, door, PADDING + GRID)
    start = (int((x1+x2)/2)//GRID, int((y1+y2)/2)//GRID)
    cols, rows = ceil(width/GRID), ceil(height/GRID)
    mask = np.zeros((rows, cols), np.uint8)
    for item in (items.values() if isinstance(items, dict) else items):
        if PRODUCTS[item['sku']][0] == 'rug':
            continue
        x, y, right, bottom = box(item)
        mask[max(0, (y-PADDING)//GRID):ceil((bottom+PADDING)/GRID),
             max(0, (x-PADDING)//GRID):ceil((right+PADDING)/GRID)] = 1
    for wall, index in [('top', (slice(0, 4), slice(None))), ('bottom', (slice(-4, None), slice(None))),
                        ('left', (slice(None), slice(0, 4))), ('right', (slice(None), slice(-4, None)))]:
        if wall != door['wall']:
            mask[index] = 1
    if mask[start[1], start[0]]:
        return None, 'Furniture leaves too little walking clearance at the entrance.'
    previous = {start: None}
    queue = deque([start])
    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
            if 0 <= nx < cols and 0 <= ny < rows and not mask[ny, nx] and (nx, ny) not in previous:
                previous[(nx, ny)] = (x, y)
                queue.append((nx, ny))
    paths = {}
    for slot,item in entries:
        if PRODUCTS[item['sku']][0] == 'rug':
            continue
        x, y, right, bottom = box(item)
        mid_x, mid_y = (x+right)//2, (y+bottom)//2
        tests = access_points(item)
        category = PRODUCTS[item['sku']][0]
        targets = tests[item['rotation']]
        if category in ('bed', 'chair', 'table', 'lamp'):
            targets = sum(tests.values(), [])
        if category == 'desk':
            for chair in (items.values() if isinstance(items, dict) else items):
                if PRODUCTS[chair['sku']][0] == 'chair' and desk_seat(item, chair):
                    # A seated work area can be reached from either side of its chair.
                    points = access_points(chair)
                    targets += points[(chair['rotation']+90)%360] + points[(chair['rotation']+270)%360]
        target = next(((int(a)//GRID, int(b)//GRID) for a, b in
                       sorted(targets, key=lambda p: abs(p[0]-mid_x)+abs(p[1]-mid_y))
                       if (int(a)//GRID, int(b)//GRID) in previous), None)
        if target is None:
            return None, f"No clear walking route to {PRODUCTS[item['sku']][1]}."
        path = []
        while target is not None:
            path.append([target[0]*GRID+GRID/2, target[1]*GRID+GRID/2])
            target = previous[target]
        paths[slot or category] = path[::-1]
    return paths, round(len(previous)*GRID**2/10000, 2)


def rug_under(rug, furniture):
    a,b,c,d = box(rug)
    e,f,g,h = box(furniture)
    return min(c,g)-max(a,e)>=30 and min(d,h)-max(b,f)>=30


def validate(room, items, adjacent=(), under=()):
    placements = list(items.values()) if isinstance(items, dict) else items
    for index, item in enumerate(placements):
        reason = blocked(room, item)
        if reason:
            return {'valid': False, 'message': reason}
        if any(overlap(box(item), box(other)) and (PRODUCTS[item['sku']][0] == 'rug') == (PRODUCTS[other['sku']][0] == 'rug') for other in placements[:index]):
            return {'valid': False, 'message': 'This placement overlaps another item.'}
    for first,second in adjacent:
        if first not in items or second not in items or not neighbors(items[first],items[second]):
            return {'valid': False, 'message': 'This placement breaks a side-by-side requirement.'}
    for rug,furniture in under:
        if rug not in items or furniture not in items or not rug_under(items[rug],items[furniture]):
            return {'valid': False, 'message': 'This placement moves the rug out from under its furniture.'}
    paths, detail = routes(room, items)
    if paths is None:
        return {'valid': False, 'message': detail}
    return {'valid': True, 'routes': paths, 'walking_area': detail}


def catalogue():
    result = {sku: dict(zip(PRODUCT_FIELDS, data))
              for sku, data in PRODUCTS.items()}
    for sku, entry in IKEA_CATALOGUE.items():
        result[sku].update(source='IKEA India', url=entry['url'], imageUrl=entry.get('imageUrl'))
    return result


def minimum_products(slots, products, locked, product_choices):
    cheapest = {}
    for sku, data in products.items():
        category = data[0]
        if category not in cheapest or data[5] < products[cheapest[category]][5]:
            cheapest[category] = sku
    fixed = {**product_choices, **{slot: item['sku'] for slot, item in locked.items()}}
    return {
        slot: fixed.get(slot) or cheapest[item_category(slot)]
        for slot in slots if slot in fixed or item_category(slot) in cheapest
    }


def candidates(room, sku, previous, step=10):
    category, _, w, d, *_ = PRODUCTS[sku]
    for angle in (0, 90, 180, 270):
        iw, ih = (d, w) if angle % 180 else (w, d)
        max_x, max_y = int(room['width']-iw), int(room['height']-ih)
        if max_x < 0 or max_y < 0:
            continue
        points = {(x, y) for x in {0, max_x} for y in range(0, max_y+1, step)}
        points |= {(x, y) for x in range(0, max_x+1, step) for y in {0, max_y}}
        if category == 'rug':
            points.update((round(max_x*i/4),round(max_y*j/4)) for i in range(1,4) for j in range(1,4))
        if previous:
            points.add((previous['x'], previous['y']))
        for x, y in sorted(points):
            item = {'sku': sku, 'x': x, 'y': y, 'rotation': angle}
            if not blocked(room, item):
                yield item


def changes(before, after):
    if not before:
        return []
    result = [{'category': category, 'text': f"Removed {PRODUCTS[item['sku']][1]}",
               'saving': PRODUCTS[item['sku']][5]} for category,item in before.items() if category not in after]
    for category, item in after.items():
        old = before.get(category)
        if old == item:
            continue
        new_name, price = PRODUCTS[item['sku']][1], PRODUCTS[item['sku']][5]
        if not old:
            result.append({'category': category, 'text': f'Added {new_name}', 'saving': -price})
        elif old['sku'] != item['sku']:
            result.append({'category': category, 'text': f"Swapped {PRODUCTS[old['sku']][1]} for {new_name}",
                           'saving': PRODUCTS[old['sku']][5]-price})
        else:
            result.append({'category': category, 'text': f'Moved {new_name.lower()}', 'saving': 0})
    return result


def back_gap(room, bounds, rotation):
    x, y, right, bottom = bounds
    return {0: y, 90: room['width']-right, 180: room['height']-bottom, 270: x}[rotation]


def center(bounds):
    x, y, right, bottom = bounds
    return (x+right)/2, (y+bottom)/2


def corner_gap(room, bounds):
    x, y, right, bottom = bounds
    return min(x, room['width']-right) + min(y, room['height']-bottom)


def relative_to(item, point):
    """Return sideways and forward distances in the furniture's own coordinates."""
    x, y = center(box(item))
    dx, dy = point[0]-x, point[1]-y
    return {0: (dx,dy), 90: (dy,-dx), 180: (-dx,-dy), 270: (-dy,dx)}[item['rotation']]


def placement_score(room, slot, item, items):
    kind = item_category(slot)
    bounds = box(item)
    point = center(bounds)
    if kind in ('bed', 'wardrobe', 'desk', 'shelf'):
        return 180 - 4 * back_gap(room, bounds, item['rotation'])
    bed, desk = items.get('bed'), items.get('desk')
    if kind == 'chair' and desk and slot == 'chair':
        side, forward = relative_to(desk, point)
        chair_side, toward_desk = relative_to(item, center(box(desk)))
        spaced = (PRODUCTS[desk['sku']][3]+PRODUCTS[item['sku']][3])/2 + 12
        return 270 - 3*abs(side) - 2*abs(forward-spaced) - 3*abs(chair_side) - 5*max(0,-toward_desk)
    if kind in ('lamp', 'table'):
        bedside = 0
        if bed:
            side, forward = relative_to(bed, point)
            width, depth = PRODUCTS[bed['sku']][2:4]
            # Put bedside pieces to either side of the pillow end.
            bedside = 210 - 2*abs(abs(side)-(width/2+20)) - 2*abs(forward+depth*.32)
        if kind == 'table':
            return bedside
        seat = items.get('chair:2')
        seat_score = 0
        if seat:
            seat_side, seat_forward = relative_to(seat, point)
            seat_score = 260 - 2*abs(abs(seat_side)-55) - 2*abs(seat_forward)
        return 260 - 6*min(120, corner_gap(room, bounds)) + max(0, bedside, seat_score)/3
    if kind == 'chair':
        wall_gap = back_gap(room, bounds, item['rotation'])
        score = 135 - 2*abs(wall_gap-20)
        if desk:
            desk_side, desk_forward = relative_to(desk, point)
            score -= 2*max(0, 170-abs(desk_side)-abs(desk_forward))
        return score
    return 0


def companion_options(room, sku, items):
    """Offer spots beside furniture as well as the wall grid."""
    kind, _, width, depth, *_ = PRODUCTS[sku]
    if kind not in ('chair', 'lamp', 'table'):
        return
    for slot in ('bed', 'desk', 'chair:2'):
        if slot not in items:
            continue
        x, y, right, bottom = box(items[slot])
        for rotation in (0, 90, 180, 270):
            w, d = (depth, width) if rotation % 180 else (width, depth)
            for gap in (10, 25):
                positions = [(u, v) for u in (x-w-gap, right+gap)
                             for v in (y, (y+bottom-d)//2, bottom-d)]
                positions += [(u, v) for u in (x, (x+right-w)//2, right-w)
                              for v in (y-d-gap, bottom+gap)]
                for u, v in positions:
                    item = {'sku':sku, 'x':u, 'y':v, 'rotation':rotation}
                    if not blocked(room, item):
                        yield item, box(item), w*d, PRODUCTS[sku][5]


def quick_layout(room, selected, minimum_by_slot, budget, locked, adjacent, under,
                 minimum_walking, deadline, rejections):
    """Try several compact placements before optimizing a large first layout."""
    rng = Random(42)
    options = {}
    for slot, (_, candidates) in selected.items():
        if slot in locked:
            continue
        options[slot] = []
        for item in candidates:
            bounds = box(item)
            x, y, right, bottom = bounds
            options[slot].append((item, bounds, (right-x)*(bottom-y), PRODUCTS[item['sku']][5]))
    companions = {'chair':1, 'table':2, 'lamp':3, 'rug':4}
    order = sorted(options, key=lambda slot: (
        companions.get(item_category(slot),0), -min(entry[2] for entry in options[slot])))
    reserved = sum(minimum_by_slot[slot] for slot in order)
    locked_cost = sum(PRODUCTS[item['sku']][5] for item in locked.values())

    best, best_score = None, float('-inf')
    verified_count = 0
    for attempt in range(160):
        if monotonic() >= deadline:
            break
        items = dict(locked)
        footprints = [(box(item), item_category(slot) == 'rug') for slot, item in locked.items()]
        remaining = budget - locked_cost - reserved
        for slot in order:
            is_rug = item_category(slot) == 'rug'
            price_limit = remaining + minimum_by_slot[slot]
            candidates = [entry for entry in options[slot] if entry[3] <= price_limit]
            if not candidates:
                break
            # Vary the inventory so a compact but expensive SKU cannot dominate the search.
            if attempt % 3 == 1:
                smallest = min(entry[2] for entry in candidates)
                candidates = [entry for entry in candidates if entry[2] <= smallest * 1.15]
            elif attempt % 3 == 2:
                cheapest = min(entry[3] for entry in candidates)
                candidates = [entry for entry in candidates if entry[3] == cheapest]
            if item_category(slot) in ('chair', 'lamp', 'table'):
                skus = dict.fromkeys(entry[0]['sku'] for entry in candidates)
                candidates.extend(entry for sku in skus for entry in companion_options(room, sku, items))
            variation = (40, 100, 185)[attempt % 3]
            ranked = sorted(candidates, key=lambda entry: (
                placement_score(room, slot, entry[0], items)+rng.uniform(0, variation)), reverse=True)
            for item, bounds, _, price in ranked:
                if any(is_rug == rug and overlap(bounds, other) for other, rug in footprints):
                    continue
                items[slot] = item
                if any(a in items and b in items and not neighbors(items[a], items[b]) for a, b in adjacent) or (
                    any(a in items and b in items and not rug_under(items[a], items[b]) for a, b in under)):
                    del items[slot]
                    continue
                footprints.append((bounds, is_rug))
                remaining = price_limit - price
                break
            else:
                break
        else:
            checked = validate(room, items, adjacent, under)
            if checked['valid'] and checked['walking_area'] >= minimum_walking:
                score = sum(placement_score(room, slot, item, items) for slot,item in items.items())
                if score > best_score:
                    best, best_score = layout_result(items, checked, {}, adjacent, under), score
                verified_count += 1
                if verified_count >= 12:
                    break
            else:
                record_rejection(rejections, checked, minimum_walking)
    return best


def layout_result(items, checked, current, adjacent, under):
    return {'items': items, 'total': sum(PRODUCTS[item['sku']][5] for item in items.values()),
            'routes': checked['routes'], 'walking_area': checked['walking_area'],
            'changes': changes(current, items), 'adjacent': adjacent, 'under': under}


def record_rejection(rejections, checked, minimum_walking):
    reason = checked.get('message') if not checked['valid'] else (
        f"Reachable floor area was below the required {minimum_walking:g} m².")
    rejections[reason] += 1


def solve(room, budget, required, locked, current, time_limit=None, source='demo', prefer_walking=False,
          minimum_walking=0, adjacent=(), product_choices=None, under=(), progress=None):
    product_choices = product_choices or {}
    slots = list(instance_ids(required))
    products = PRODUCT_GROUPS[source]
    hosted = bool(os.getenv("RENDER"))
    time_limit = (15 if hosted else 3.5) if time_limit is None else time_limit
    started = monotonic()
    deadline = started + time_limit
    rejections = Counter()

    def failure(status, reason):
        return {'status': status, 'layouts': [], 'diagnostic': {
            'summary': reason, 'seconds': round(monotonic() - started, 1),
            'rejected': sum(rejections.values()),
            'reasons': [{'message': message, 'count': count} for message, count in rejections.most_common(3)],
        }}

    missing = next((category for category in required if not any(
        data[0] == category for data in products.values())), None)
    if missing:
        return failure('infeasible', f'The selected catalogue has no {missing} options.')
    fixed = {**product_choices, **{slot:item['sku'] for slot,item in locked.items()}}
    minimum_by_slot = {slot: PRODUCTS[sku][5] for slot, sku in
                       minimum_products(slots, products, locked, product_choices).items()}
    minimum = sum(minimum_by_slot.values())
    if minimum > budget:
        return {'status': 'budget', 'minimum': minimum, 'layouts': []}
    floor_area = room['width'] * room['height'] / 10000
    if minimum_walking > floor_area:
        return failure('infeasible', f'The request needs {minimum_walking:g} m² of walking space, '
                       f'but the entire room is only {floor_area:g} m².')
    if monotonic() >= deadline:
        return failure('timeout', 'The search stopped before it could prepare placement options.')
    if progress:
        progress('options')
    model = cp_model.CpModel()
    selected, costs, scores, x_intervals, y_intervals = {}, [], [], [], []
    door = next(o for o in room['openings'] if o['kind'] == 'door')
    a,b,c,d = opening_box(room, door, door['size'])
    door_center = ((a+c)/2, (b+d)/2)
    geometry_vars = {}
    rug_x, rug_y = [], []
    for category in slots:
        kind = item_category(category)
        max_price = budget - minimum + minimum_by_slot[category]
        if category in locked:
            options = [locked[category]]
        else:
            skus = [sku for sku, data in products.items() if data[0] == kind and data[5] <= max_price
                    and (category not in fixed or sku == fixed[category])]
            options = [item for sku in skus
                       for item in candidates(room, sku, current.get(category), 20 if hosted else 10)]
            if current and kind in ('chair', 'lamp', 'table'):
                seen = {(item['sku'], item['x'], item['y'], item['rotation']) for item in options}
                for sku in skus:
                    for item, _, _, _ in companion_options(room, sku, current):
                        key = (sku, item['x'], item['y'], item['rotation'])
                        if key not in seen:
                            options.append(item)
                            seen.add(key)
        if category in locked:
            reason = blocked(room, locked[category])
            if reason:
                return failure('infeasible', f"{PRODUCTS[locked[category]['sku']][1]} is locked. {reason}")
        if not options:
            label = PRODUCTS[fixed[category]][1] if category in fixed else kind
            return failure('infeasible', f"No allowed placement was found for {label} within the cap. "
                           "Check its size, the door and window positions, or the selected product.")
        rows = []
        for index,item in enumerate(options):
            x, y, right, bottom = box(item)
            price, quality = PRODUCTS[item['sku']][5:]
            rotation = item['rotation']
            backed = back_gap(room, (x, y, right, bottom), rotation)
            distance = abs((x+right)/2-door_center[0])+abs((y+bottom)/2-door_center[1])
            wall_weight = 45 if kind in ('bed', 'wardrobe', 'desk', 'shelf') else 4
            score = quality*80 - min(400, backed)*wall_weight + (distance/8 if kind == 'bed' else 0)
            if kind == 'lamp' or (current and kind in ('chair', 'table')):
                score += int(placement_score(room, category, item, current) * 5)
            if category in current:
                old = current[category]
                score -= (abs(old['x']-x)+abs(old['y']-y))*3
                score += 550 if old['sku'] == item['sku'] else 0
                score += 125 if old['rotation'] == rotation else 0
            rows.append((index,x,y,right-x,bottom-y,price,int(score),rotation))
        variables = [model.new_int_var_from_domain(cp_model.Domain.from_values(sorted(set(column))),
                     f'{category}_{label}') for column,label in zip(zip(*rows),('choice','x','y','w','h','price','score','rotation'))]
        choice,x,y,w,h,price,score,rotation = variables
        geometry_vars[category] = x,y,w,h,rotation
        model.add_allowed_assignments(variables, rows)
        selected[category] = (choice,options)
        costs.append(price)
        scores.append(score)
        x_group, y_group = (rug_x,rug_y) if kind == 'rug' else (x_intervals,y_intervals)
        for origin,size,axis,intervals in ((x,w,'x',x_group),(y,h,'y',y_group)):
            end = model.new_int_var(0,room['width' if axis == 'x' else 'height'],f'{category}_{axis}_end')
            intervals.append(model.new_interval_var(origin,size,end,f'{category}_{axis}_interval'))
    for first,second in adjacent:
        x,y,w,h,rotation = geometry_vars[first]
        u,v,p,q,other_rotation = geometry_vars[second]
        cases = []
        if item_category(first) != item_category(second):
            for gap, overlaps in (
                (u-x-w, (y+h-v, v+q-y)), (x-u-p, (y+h-v, v+q-y)),
                (v-y-h, (x+w-u, u+p-x)), (y-v-q, (x+w-u, u+p-x)),
            ):
                case = model.new_bool_var(f'beside_{first}_{second}_{len(cases)}')
                model.add(gap >= 0).only_enforce_if(case)
                model.add(gap <= 40).only_enforce_if(case)
                for projection in overlaps:
                    model.add(projection >= 10).only_enforce_if(case)
                cases.append(case)
            model.add_bool_or(cases)
            continue
        model.add(rotation == other_rotation)
        for angle,back,left,right in (
            (0,y-v,u-x-w,x-u-p), (180,y+h-v-q,u-x-w,x-u-p),
            (90,x+w-u-p,v-y-h,y-v-q), (270,x-u,v-y-h,y-v-q),
        ):
            for gap in (left,right):
                case = model.new_bool_var(f'adjacent_{first}_{second}_{len(cases)}')
                model.add(rotation == angle).only_enforce_if(case)
                model.add(back == 0).only_enforce_if(case)
                model.add(gap >= 0).only_enforce_if(case)
                model.add(gap <= 10).only_enforce_if(case)
                cases.append(case)
        model.add_exactly_one(cases)
    for rug,furniture in under:
        x,y,w,h,_ = geometry_vars[rug]
        u,v,p,q,_ = geometry_vars[furniture]
        for overlap in (x+w-u,u+p-x,y+h-v,v+q-y):
            model.add(overlap>=30)
        for length in (w,h,p,q):
            model.add(length>=30)
    model.add_no_overlap_2d(x_intervals, y_intervals)
    if rug_x:
        model.add_no_overlap_2d(rug_x, rug_y)
    model.add(sum(costs) <= budget)
    if progress:
        progress('search')
    needs_companions = any(kind in required for kind in ('chair', 'lamp', 'table'))
    if (len(slots) >= 6 or needs_companions) and len(locked) < len(slots) and not current:
        quick_deadline = min(monotonic() + (4 if hosted else 1), deadline)
        first_layout = quick_layout(room, selected, minimum_by_slot, budget, locked, adjacent,
                                    under, minimum_walking, quick_deadline, rejections)
        if first_layout and not prefer_walking:
            return {'status': 'ok', 'layouts': [first_layout]}
    else:
        first_layout = None
    model.maximize(sum(scores))
    layouts = [first_layout] if first_layout else []
    search_slice = min(4, time_limit*.8) if progress else time_limit*.8
    while monotonic() < deadline:
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = max(0.01, min(0.85 if layouts else search_slice, deadline-monotonic()))
        solver.parameters.stop_after_first_solution = False
        solver.parameters.num_search_workers = 2 if hosted else 4
        status = solver.solve(model)
        if status == cp_model.UNKNOWN:
            if not layouts and deadline-monotonic() > .08:
                search_slice *= 2
                continue
            break
        if status == cp_model.MODEL_INVALID:
            return failure('error', 'The placement model could not run for this request.')
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            if layouts:
                return {'status': 'ok', 'layouts': layouts}
            reason = ('The available combinations were exhausted after clearance checks.'
                      if rejections else 'No combination of the generated placements met the requested constraints.')
            return failure('infeasible', reason)
        choice_vars = [choice for choice,_ in selected.values()]
        chosen = [solver.value(choice) for choice in choice_vars]
        items = {category:options[index] for (category,(_,options)),index in zip(selected.items(),chosen)}
        verified = validate(room, items, adjacent, under)
        model.add_forbidden_assignments(choice_vars,[chosen])
        if not verified['valid'] or verified['walking_area'] < minimum_walking:
            record_rejection(rejections, verified, minimum_walking)
            continue
        if not any(layout['items'] == items for layout in layouts):
            layouts.append(layout_result(items, verified, current, adjacent, under))
        if prefer_walking:
            layouts.sort(key=lambda layout: layout['walking_area'], reverse=True)
            layouts = layouts[:2]
            if len(required) == len(locked):
                return {'status': 'ok', 'layouts': layouts}
        elif current or len(layouts) == 2 or len(required) == len(locked):
            return {'status': 'ok', 'layouts': layouts}
        # Require a visible difference in placement or catalogue selection.
        near = []
        for category,(var,options) in selected.items():
            first = items[category]
            similar = [i for i,it in enumerate(options) if it['sku'] == first['sku'] and it['rotation'] == first['rotation']
                       and abs(it['x']-first['x'])+abs(it['y']-first['y']) < 45]
            same = model.new_bool_var(f'{category}_similar')
            model.add_linear_expression_in_domain(var,cp_model.Domain.from_values(similar)).only_enforce_if(same)
            model.add_linear_expression_in_domain(var,cp_model.Domain.from_values(similar).complement()).only_enforce_if(~same)
            near.append(same)
        model.add(sum(near) <= len(required)-1)
    if layouts:
        return {'status': 'ok', 'layouts': layouts}
    reason = ('The search timed out. Candidate layouts failed the checks listed below.'
              if rejections else 'The search timed out before finding a complete placement it could check.')
    return failure('timeout', reason)


def solve_decorated(room, budget, required, locked, current, source='demo', prefer_walking=False,
                    minimum_walking=0, adjacent=(), product_choices=None, under=(),
                    time_limit=None, progress=None):
    """Keep a feasible base when adding décor, then fit optional pieces in the remaining space."""
    choices = product_choices or {}
    if set(current) == set(instance_ids(required)) and all(current.get(slot) == item for slot,item in locked.items()) \
            and all(current.get(slot,{}).get('sku') == sku for slot,sku in choices.items()):
        total = sum(PRODUCTS[item['sku']][5] for item in current.values())
        check = validate(room,current,adjacent,under)
        if check['valid'] and total <= budget and check['walking_area'] >= minimum_walking:
            result = {'status':'ok','layouts':[{'items':current,'adjacent':adjacent,'under':under}]}
        else:
            result = None
    else:
        result = None
    if result is None:
        result = solve(room,budget,required,locked,current,source=source,prefer_walking=prefer_walking,
                       minimum_walking=minimum_walking,adjacent=adjacent,product_choices=choices,
                       under=under,time_limit=time_limit,progress=progress)
    if not result['layouts']:
        return result
    if progress:
        progress('decor')
    layout = result['layouts'][0]
    items = layout['items'].copy()
    total = sum(PRODUCTS[item['sku']][5] for item in items.values())
    present = {item_category(slot) for slot in items}
    added = 0
    check = validate(room,items,adjacent,under)
    deadline = monotonic()+.55
    for category in ('rug','lamp','table','shelf'):
        if category in present or len(items)>=12 or monotonic()>=deadline:
            continue
        options = sorted(((sku,data) for sku,data in PRODUCT_GROUPS[source].items()
                          if data[0]==category and data[5]+total<=budget),key=lambda pair:pair[1][5])
        for sku,data in options:
            positions = list(candidates(room,sku,None))
            if category=='rug' and 'bed' in items:
                positions.sort(key=lambda item:not rug_under(item,items['bed']))
            elif category in ('lamp', 'table'):
                positions.extend(item for item, _, _, _ in companion_options(room, sku, items))
                positions.sort(key=lambda item:placement_score(room,category,item,items), reverse=True)
            elif len(positions)>40:
                positions=positions[::ceil(len(positions)/40)]
            for item in positions:
                if monotonic()>=deadline:
                    break
                trial = {**items,category:item}
                verified = validate(room,trial,adjacent,under)
                if verified['valid'] and verified['walking_area']>=minimum_walking:
                    items,check=trial,verified
                    total+=data[5]
                    added+=1
                    break
            if category in items or monotonic()>=deadline:
                break
    return {'status':'ok','layouts':[{**layout,'items':items,'total':total,'routes':check['routes'],
            'walking_area':check['walking_area'],'changes':changes(current,items),'decorAdded':added}]}
