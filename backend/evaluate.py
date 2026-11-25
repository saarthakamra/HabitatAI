"""Reproducible synthetic holdout and end-to-end solver acceptance checks."""
from statistics import mean
from time import perf_counter
from .vision import bounds, recognize, sketch
from .solver import catalogue, neighbors, solve, validate


def iou(a, b):
    ax,ay,aw,ah = a
    bx,by,bw,bh = b
    intersection = max(0,min(ax+aw,bx+bw)-max(ax,bx))*max(0,min(ay+ah,by+bh)-max(ay,by))
    return intersection/(aw*ah+bw*bh-intersection)


def vision_metrics():
    learned, baseline, corrected = [], [], 0
    for seed in range(300,360):
        gray, true_rect, true_door = sketch(seed)
        try:
            parsed = recognize(gray)
            learned.append(iou([parsed[key] for key in ('x','y','width','height')],true_rect))
            door = next((o for o in parsed['openings'] if o['kind']=='door'),None)
            corrected += door is None or door['wall'] != true_door
        except ValueError:
            learned.append(0)
            corrected += 1
        try:
            baseline.append(iou(bounds(gray,[0,1,0,0]),true_rect))
        except ValueError:
            baseline.append(0)
    print(f'Synthetic holdout (60 plans): room IoU {mean(learned):.3f}, baseline {mean(baseline):.3f}; '
          f'door missing or on wrong wall {corrected}/60.')


def solver_checks():
    plan = recognize(sketch(0,True)[0])
    scale = 400/plan['width']
    room = {'width':400,'height':round(plan['height']*scale),
            'openings':[{**o,'start':round(o['start']*scale),'size':round(o['size']*scale)} for o in plan['openings']]}
    categories = ['bed','desk','wardrobe']
    start = perf_counter()
    initial = solve(room,60000,categories,{}, {})
    initial_elapsed = perf_counter()-start
    assert initial['status'] == 'ok' and len(initial['layouts']) == 2
    before = initial['layouts'][0]
    assert before['total'] == 53500
    locked = {'desk':before['items']['desk']}
    start = perf_counter()
    revised = solve(room,45000,categories,locked,before['items'])
    revised_elapsed = perf_counter()-start
    after = revised['layouts'][0]
    assert after['total'] == 45000 and after['items']['desk'] == locked['desk']
    assert any(change['category']=='wardrobe' and change['saving']==8500 for change in after['changes'])
    assert validate(room,list(after['items'].values()))['valid']
    blocked = {**after['items']['wardrobe'],'x':40,'y':235,'rotation':270}
    assert 'door swing' in validate(room,[blocked])['message']
    assert solve(room,15000,categories,locked,before['items'])['status']=='budget'
    assert solve(room,60000,categories,{}, {},time_limit=0)['status']=='timeout'
    repaired = {**room,'openings':[{**o,'start':o['start']+5} if o['kind']=='door' else o for o in room['openings']]}
    assert solve(repaired,45000,categories,{}, {})['status']=='ok'
    print(f'Sample: initial {initial_elapsed:.2f}s, redesign {revised_elapsed:.2f}s. '
          'Budget, lock, door collision, corrected opening, and timeout checks passed.')


def ikea_layout_checks():
    room = {'width':400, 'height':350, 'openings':[
        {'kind':'door','wall':'bottom','start':35,'size':90},
        {'kind':'window','wall':'top','start':133,'size':90},
    ]}
    products = {sku:item for sku,item in catalogue().items() if item.get('source') == 'IKEA India'}
    assert len(products) >= 31
    assert all(item['url'].startswith('https://www.ikea.com/in/en/p/') for item in products.values())
    cases = [
        (60000, ['bed','desk','wardrobe','wardrobe'], [('wardrobe','wardrobe:2')], {}),
        (45000, ['bed','desk','wardrobe','wardrobe'], [('wardrobe','wardrobe:2')],
         {'desk':'704.939.56','wardrobe:2':'104.372.37'}),
        (60000, ['bed','desk','wardrobe','shelf','chair'], [('chair','desk')], {}),
        (45000, ['bed','wardrobe','lamp','table'], [('lamp','bed')], {}),
    ]
    for budget,categories,adjacency,choices in cases:
        result = solve(room,budget,categories,{}, {},source='ikea',adjacent=adjacency,product_choices=choices)
        assert result['layouts'], (categories,result)
        layout = result['layouts'][0]
        assert layout['total'] <= budget
        items = layout['items']
        assert len(items) == len(categories)
        assert all(items[slot]['sku'] == sku for slot,sku in choices.items())
        assert all(neighbors(items[a],items[b]) for a,b in adjacency)
        assert validate(room,items,adjacency)['valid']
    print(f'IKEA snapshot ({len(products)} articles): side-by-side wardrobe pairs, pinned articles, student and guest layouts passed.')


if __name__ == '__main__':
    vision_metrics()
    solver_checks()
    ikea_layout_checks()
