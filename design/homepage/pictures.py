# Turns the drawings from home.py into the files in public/landing, and prints where the pins go.
#   python pictures.py <folder with final.png, room1.png, room2.png and their .json> <public/landing> <folder for asset photos>
import sys, json, os
from PIL import Image
src, out, photos = sys.argv[1:4]; os.makedirs(photos, exist_ok=True)
a = Image.open(f'{src}/final.png'); W, H = a.size; at = json.load(open(f'{src}/final.json'))
x0, y0, x1, y1 = a.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox(); c = a.crop((x0, y0, x1, y1))
h = round(2200*c.height/c.width); c.resize((2200, h), Image.LANCZOS).save(f'{out}/home.webp', quality=86, method=6); print('home 2200 x', h)
for k in ('boiler', 'washing', 'oven', 'curtains', 'bed'): print(k, round((at[k][0]/100*W-x0)/(x1-x0)*100, 1), round((at[k][1]/100*H-y0)/(y1-y0)*100, 1))
for n, name in ((1, 'moved-in'), (2, 'moved-out')): r = Image.open(f'{src}/room{n}.png').convert('RGB'); print(name, r.size); r.save(f'{out}/{name}.webp', quality=84, method=6)
p = json.load(open(f'{src}/room2.json')); print('stain', p['stain'], 'cushion', p['cushion'])
sky = Image.new('RGBA', a.size, '#cfe3f4'); sky.alpha_composite(a); sky = sky.convert('RGB')
def cut(k, r, dx=0, dy=0): x, y = at[k][0]/100*W+dx, at[k][1]/100*H+dy; sky.crop((int(x-r), int(y-r), int(x+r), int(y+r))).resize((400, 400), Image.LANCZOS).save(f'{photos}/{k}.jpg', quality=90)
for k, r in (('boiler', 95), ('washing', 75), ('oven', 80), ('fridge', 150), ('curtains', 190), ('bed', 270)): cut(k, r)
s = Image.new('RGB', (1200, 630), '#cfe3f4'); m = c.resize((820, round(820*c.height/c.width)), Image.LANCZOS); s.paste(m, (190, (630-m.height)//2), m); s.save(f'{out}/share.jpg', quality=88)
