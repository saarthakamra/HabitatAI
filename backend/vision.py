"""CPU floor-plan recognition for single, axis-aligned rectangular rooms."""
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent
CHECKPOINT = ROOT / 'opening-model.npz'


def sketch(seed, sample=False):
    rng = np.random.default_rng(seed)
    x, y = (100, 85) if sample else tuple(rng.integers(48, 95, 2))
    w, h = (480, 420) if sample else (int(rng.integers(330, 490)), int(rng.integers(270, 410)))
    image = np.full((590, 680), 248, np.uint8)
    ink = 32 if sample else int(rng.integers(5, 95))
    stroke = 8 if sample else int(rng.integers(5, 13))
    opening = 108 if sample else int(rng.integers(53, 90))
    start = 42 if sample else int(rng.integers(25, 105))
    window = w//3
    cv2.rectangle(image, (x,y), (x+w,y+h), ink, stroke)
    cv2.line(image,(x+window,y),(x+window+opening,y),248,stroke+4)
    for offset in (-3, 3):
        cv2.line(image,(x+window,y+offset),(x+window+opening,y+offset),ink,1)
    a, b = x+start, x+start+opening
    cv2.line(image,(a,y+h),(b,y+h),248,stroke+4)
    cv2.line(image,(a,y+h),(a,y+h-opening),ink,2)
    cv2.ellipse(image,(a,y+h),(opening,opening),0,270,360,ink,1)
    if not sample and seed % 3:
        annotation_y = y-23
        cv2.line(image,(x,annotation_y),(x+w,annotation_y),ink,int(rng.integers(1,3)))
    if sample:
        cv2.line(image,(x,54),(x+w,54),135,1)
        for pos in (x,x+w):
            cv2.line(image,(pos,48),(pos,68),135,1)
        cv2.putText(image,'4.00 m',(300,43),cv2.FONT_HERSHEY_SIMPLEX,.54,75,1,cv2.LINE_AA)
        cv2.putText(image,'BEDROOM',(271,285),cv2.FONT_HERSHEY_SIMPLEX,.68,100,1,cv2.LINE_AA)
        cv2.putText(image,'14.0 sq m',(290,314),cv2.FONT_HERSHEY_SIMPLEX,.49,120,1,cv2.LINE_AA)
    else:
        image = np.clip(image.astype(np.int16)+rng.normal(0, 3, image.shape),0,255).astype(np.uint8)
        transform = seed % 4
        if transform:
            image = np.rot90(image, transform).copy()
            if transform == 1:
                x,y,w,h = y,679-x-w,h,w
            elif transform == 2:
                x,y = 679-x-w,589-y-h
            else:
                x,y,w,h = 589-y-h,x,h,w
        wall = ['bottom','right','top','left'][transform]
        return image, (x,y,w,h), wall
    return image, (x,y,w,h), 'bottom'


def wall_bands(gray):
    ink = (gray < 155).astype(np.uint8)
    for projection in (ink.sum(axis=0), ink.sum(axis=1)):
        peak = max(1, projection.max())
        indexes = np.flatnonzero(projection >= peak*0.60)
        groups = np.split(indexes, np.flatnonzero(np.diff(indexes)>1)+1)
        yield [(round((g[0]+g[-1])/2),
                [1., projection[g].max()/peak, min(len(g),20)/20,
                 projection[g].sum()/peak/20]) for g in groups if len(g)]


def bounds(gray, weights):
    axes = []
    for bands in wall_bands(gray):
        strongest = sorted(bands, key=lambda band: np.dot(band[1],weights), reverse=True)[:2]
        axes.append(sorted(center for center,_ in strongest))
    if any(len(a) != 2 or a[1]-a[0] < 60 for a in axes):
        raise ValueError('Choose a clear, straight-on drawing of one rectangular room.')
    (left,right),(top,bottom) = axes
    return left,top,right-left,bottom-top


def proposals(gray, rect):
    x,y,w,h = rect
    padded = cv2.copyMakeBorder(gray, 16,16,16,16, cv2.BORDER_CONSTANT,value=255)
    for wall, strip in (
        ('top',padded[y+10:y+32,x+16:x+w+16]),
        ('bottom',padded[y+h:y+h+22,x+16:x+w+16][::-1]),
        ('left',padded[y+16:y+h+16,x+10:x+32].T),
        ('right',padded[y+16:y+h+16,x+w:x+w+22].T[::-1]),
    ):
        density = (strip[:13]<155).mean(axis=0)
        empty = (density < 0.36).astype(np.uint8)
        empty = cv2.morphologyEx(empty[None,:],cv2.MORPH_CLOSE,np.ones((1,7),np.uint8))[0]
        edges = np.diff(np.r_[0,empty,0].astype(int))
        for start,end in zip(np.flatnonzero(edges==1), np.flatnonzero(edges==-1)):
            if end-start < len(empty)*0.075 or end-start > len(empty)*0.43 or start < 5 or end > len(empty)-5:
                continue
            patch = strip[:,start:end]
            features = cv2.resize((patch < 155).astype(np.float32),(8,8),interpolation=cv2.INTER_AREA).flatten()
            yield wall,int(start),int(end-start),features


def train():
    features, labels, bands, is_wall = [], [], [], []
    for seed in range(180):
        image, rect, door = sketch(seed)
        x,y,w,h = rect
        for axis, targets in zip(wall_bands(image),((x,x+w),(y,y+h))):
            for center,feature in axis:
                bands.append(feature)
                is_wall.append(float(min(abs(center-target) for target in targets)<=3))
        for wall, _, _, feature in proposals(image,rect):
            features.append(feature)
            labels.append(1 if wall == door else 2)
    data = np.array(bands)
    weights = np.linalg.solve(data.T@data + np.eye(data.shape[1])*.08, data.T@np.array(is_wall))
    np.savez_compressed(CHECKPOINT, features=np.array(features,np.float32), labels=np.array(labels), weights=weights)


def recognize(gray):
    with np.load(CHECKPOINT) as model:
        features, labels, weights = model['features'], model['labels'], model['weights']
    rect = bounds(gray, weights)
    x,y,w,h = rect
    openings = []
    for wall,start,size,feature in proposals(gray,rect):
        distances = ((features-feature)**2).sum(axis=1)
        closest = np.argsort(distances)[:5]
        prediction = np.bincount(labels[closest]).argmax()
        openings.append({'wall': wall, 'start': start, 'size': size,
                         'kind': 'door' if prediction == 1 else 'window',
                         'distance': float(distances[closest].mean())})
    seen = set()
    unique = []
    for opening in sorted(openings,key=lambda item: item.pop('distance')):
        if opening['kind'] not in seen:
            seen.add(opening['kind'])
            unique.append(opening)
    return {'x': x, 'y': y, 'width': w, 'height': h, 'openings': unique}


if __name__ == '__main__':
    train()
    cv2.imwrite(str(ROOT.parent/'public'/'sample.png'), sketch(0,True)[0])
