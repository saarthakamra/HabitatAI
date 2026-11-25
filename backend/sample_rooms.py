"""Draw the dimensioned raster backgrounds for the studio's stress-test rooms."""
from pathlib import Path
import cv2
import numpy as np

ROOMS = (
    ('shoe-box', 255, 340, ('bottom', 20, 75), (85, 95)),
    ('bowling-alley', 790, 290, ('left', 185, 85), (460, 220)),
    ('palatial-suite', 630, 650, ('bottom', 465, 120), (95, 440)),
)


def draw(name, width, height, door, window):
    image = np.full((760, 900), 248, np.uint8)
    x, y = (900-width)//2, (760-height)//2
    cv2.rectangle(image, (x,y), (x+width,y+height), 35, 7)
    start, size = window
    cv2.line(image,(x+start,y),(x+start+size,y),248,11)
    for offset in (-3,3):
        cv2.line(image,(x+start,y+offset),(x+start+size,y+offset),65,1)
    wall, start, size = door
    if wall == 'bottom':
        hinge = x+start,y+height
        end = hinge[0]+size,hinge[1]
        inward = hinge[0],hinge[1]-size
        angles = 270,360
    else:
        hinge = x,y+start
        end = hinge[0],hinge[1]+size
        inward = hinge[0]+size,hinge[1]
        angles = 0,90
    cv2.line(image,hinge,end,248,11)
    cv2.line(image,hinge,inward,65,2)
    cv2.ellipse(image,hinge,(size,size),0,*angles,65,1)
    cv2.line(image,(x,y-24),(x+width,y-24),115,1)
    for edge in (x,x+width):
        cv2.line(image,(edge,y-31),(edge,y-12),115,1)
    for text, line, font in ((f'{width/100:.2f} m',y-34,.57),
                             (name.upper().replace('-',' '),380,.64),
                             (f'{width*height/10000:.1f} sq m',409,.51)):
        (text_width,_),_ = cv2.getTextSize(text,cv2.FONT_HERSHEY_SIMPLEX,font,1)
        cv2.putText(image,text,((900-text_width)//2,line),cv2.FONT_HERSHEY_SIMPLEX,font,95,1,cv2.LINE_AA)
    return image


if __name__ == '__main__':
    directory = Path(__file__).resolve().parents[1] / 'public' / 'rooms'
    directory.mkdir(parents=True,exist_ok=True)
    for spec in ROOMS:
        cv2.imwrite(str(directory / f'{spec[0]}.png'),draw(*spec))
