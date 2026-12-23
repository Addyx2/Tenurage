# Draws the home at the top of tenurage.com.
#   python home.py out.png [width] [samples]     (needs: pip install bpy numpy, Python 3.13)
# Also writes out.json: where each thing is in the picture, as percentages.
# ROOM=1 draws the living room from inside instead, and ROOM=2 the same with a stain and a cushion gone.
import bpy, os, sys, json, math, random
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 900; S = int(sys.argv[3]) if len(sys.argv) > 3 else 24
random.seed(4); ROOM = int(os.environ.get('ROOM', 0))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)
def mat(name, col, rough=.6, metal=0, coat=0, glow=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(col); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat
    if glow: b.inputs['Emission Color'].default_value = lin(col); b.inputs['Emission Strength'].default_value = glow
    return m
def tex(name, kind, a, b, c, rough=.5, **k):
    """Planks or tiles, laid in metres."""
    m = mat(name, a, rough); nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    co = nt.nodes.new('ShaderNodeNewGeometry'); mp = nt.nodes.new('ShaderNodeMapping'); t = nt.nodes.new('ShaderNodeTexBrick')
    nt.links.new(co.outputs['Position'], mp.inputs['Vector']); nt.links.new(mp.outputs[0], t.inputs['Vector'])
    if k.get('rot'): mp.inputs['Rotation'].default_value = k['rot']
    t.inputs['Color1'].default_value = lin(a); t.inputs['Color2'].default_value = lin(b); t.inputs['Mortar'].default_value = lin(c)
    t.inputs['Scale'].default_value = 1; t.inputs['Brick Width'].default_value = k['w']; t.inputs['Row Height'].default_value = k['h']
    t.inputs['Mortar Size'].default_value = k.get('gap', .004); t.inputs['Mortar Smooth'].default_value = .2; t.offset = k.get('off', .37); t.offset_frequency = 2
    last = t.outputs['Color']
    if kind == 'wood':
        n = nt.nodes.new('ShaderNodeTexNoise'); m2 = nt.nodes.new('ShaderNodeMapping'); m2.inputs['Scale'].default_value = (1.2, 28, 28)
        nt.links.new(co.outputs['Position'], m2.inputs['Vector']); nt.links.new(m2.outputs[0], n.inputs['Vector']); n.inputs['Detail'].default_value = 5
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = .35
        nt.links.new(last, mx.inputs[6]); nt.links.new(n.outputs[0], mx.inputs[7]); last = mx.outputs[2]
        br = nt.nodes.new('ShaderNodeBrightContrast'); br.inputs['Bright'].default_value = .06; nt.links.new(last, br.inputs[0]); last = br.outputs[0]
    nt.links.new(last, bs.inputs['Base Color']); return m
def cloth(name, col, scale=180, amt=.25):
    m = mat(name, col, .95); nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Sheen Weight'].default_value = .3
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = amt; bp.inputs['Distance'].default_value = .01
    c = nt.nodes.new('ShaderNodeNewGeometry'); nt.links.new(c.outputs['Position'], n.inputs['Vector']); nt.links.new(n.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal']); return m

wall = mat('wall', '#f1eee7', .9); cap = mat('cap', '#fbfaf7', .8); skirt = mat('skirt', '#ffffff', .5)
blue = mat('kitchen wall', '#e6ebe6', .9); pinkw = mat('bed wall', '#dfe6ea', .9)
oak = tex('oak', 'wood', '#d6b58c', '#c39d72', '#8f6d4b', .45, w=1.5, h=.16)
tile = tex('tile', 'tile', '#ece9e2', '#e2ded5', '#c2bcb0', .3, w=.45, h=.45, gap=.006, off=0)
btile = tex('btile', 'tile', '#b9cbd0', '#adc1c7', '#e7eeee', .25, w=.22, h=.22, gap=.007, off=0)
splash = tex('splash', 'tile', '#fafaf7', '#f1f1ec', '#cfd2cc', .15, w=.2, h=.1, gap=.006, off=.5, rot=(math.pi/2, 0, 0))
green = mat('cabinet', '#355448', .45); worktop = mat('worktop', '#e9e4da', .3); wood = mat('wood', '#b98a5c', .5); dark = mat('dark wood', '#6b4a33', .5)
white = mat('enamel', '#fbfbfa', .22, coat=.4); steel = mat('steel', '#c9ccce', .28, 1); black = mat('black', '#17181a', .25, coat=.5); brass = mat('brass', '#c79a4b', .3, 1); copper = mat('copper', '#c77f55', .3, 1)
sofa = cloth('sofa', '#3f5f7f'); cush = cloth('cushion', '#e2b65a'); cush2 = cloth('cushion2', '#e9e2d3'); rug = cloth('rug', '#e8dfcd', 90, .6); rugb = cloth('rug edge', '#54708c', 90, .6)
linen = cloth('linen', '#f6f3ec', 60, .15); duvet = cloth('duvet', '#8fa9b8', 60, .2); curtain = cloth('curtain', '#d9b98c', 120, .15); throw = cloth('throw', '#d8a94f')
leaf = mat('leaf', '#4f7a4a', .6); pot = mat('pot', '#d9d4c8', .7); soil = mat('soil', '#4a3a2e', 1); water = mat('screen', '#20262c', .12, coat=1)
base = mat('base', '#ffffff', .8); shade = mat('shade', '#fbf1dc', .9, glow=.5); dial = mat('dial', '#26343c', .3)
gl = bpy.data.materials.new('glass'); gl.use_nodes = True; nt = gl.node_tree; nt.nodes.clear()
o = nt.nodes.new('ShaderNodeOutputMaterial'); mix = nt.nodes.new('ShaderNodeMixShader'); mix.inputs[0].default_value = .16
tr = nt.nodes.new('ShaderNodeBsdfTransparent'); gs = nt.nodes.new('ShaderNodeBsdfGlossy'); gs.inputs['Roughness'].default_value = .02; gs.inputs['Color'].default_value = (.8, .92, 1, 1)
nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(gs.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], o.inputs[0]); glass = gl

def finish(ob, m, bev, seg=3):
    ob.data.materials.append(m)
    if bev:
        b = ob.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = seg; b.limit_method = 'ANGLE'
    for p in ob.data.polygons: p.use_smooth = True
    try:
        w = ob.modifiers.new('n', 'WEIGHTED_NORMAL'); w.keep_sharp = True
    except Exception: pass
    return ob
def box(x0, x1, y0, y1, z0, z1, m, bev=.012, seg=3, rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0+x1)/2, (y0+y1)/2, (z0+z1)/2)); ob = bpy.context.object
    ob.scale = (x1-x0, y1-y0, z1-z0); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); ob.rotation_euler[2] = rot
    return finish(ob, m, min(bev, .49*min(x1-x0, y1-y0, z1-z0)), seg)
def cyl(x, y, z0, z1, r, m, r2=None, bev=.004, axis=None, v=48):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=z1-z0, location=(x, y, (z0+z1)/2), vertices=v)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=z1-z0, location=(x, y, (z0+z1)/2), vertices=v)
    ob = bpy.context.object
    if axis == 'y': ob.rotation_euler[0] = math.pi/2
    if axis == 'x': ob.rotation_euler[1] = math.pi/2
    return finish(ob, m, bev, 2)
def soft(x0, x1, y0, y1, z0, z1, m, r=.07, rot=0, tilt=None):
    ob = box(x0, x1, y0, y1, z0, z1, m, r, 6, rot)
    if tilt: ob.rotation_euler = (tilt[0], tilt[1], rot)
    return ob

X, Y, H, LOW, T = 8.6, 7.2, 2.5, 2.5 if ROOM else 1.0, .12
# floors and base
box(-.32, X+.32, -.32, Y+.32, -.34, -.06, base, .05, 5)
box(0, 5.0, 0, 3.9, -.06, 0, oak, 0); box(5.0, X, 0, 3.9, -.06, 0, oak, 0); box(0, 5.4, 3.9, Y, -.06, 0, tile, 0); box(5.4, X, 3.9, Y, -.06, 0, btile, 0)
# a wall along x or y with openings [(from, to, bottom, top)]
def wallrun(axis, at, a, b, h, m, holes=(), t=T):
    pos = a
    def seg(p, q, z0, z1):
        if q-p < .001 or z1-z0 < .001: return
        (box(p, q, at, at+t, z0, z1, m, 0) if axis == 'x' else box(at, at+t, p, q, z0, z1, m, 0))
    for (p, q, z0, z1) in sorted(holes):
        seg(pos, p, 0, h); seg(p, q, 0, min(z0, h)); seg(p, q, z1, h) if z1 < h else None; pos = q
    seg(pos, b, 0, h)
def window(axis, at, a, b, z0, z1, bars=1):
    f = .05
    def bx(p, q, u, v, d0, d1, m): (box(p, q, at+d0, at+d1, u, v, m, .006) if axis == 'x' else box(at+d0, at+d1, p, q, u, v, m, .006))
    bx(a, b, z0, z0+f, 0, T, skirt); bx(a, b, z1-f, z1, 0, T, skirt); bx(a-.002, a+f, z0-.002, z1+.002, -.003, T+.003, skirt); bx(b-f, b+.002, z0-.002, z1+.002, -.003, T+.003, skirt)
    for i in range(1, bars+1): c = a+(b-a)*i/(bars+1); bx(c-f/2, c+f/2, z0, z1, .027, .093, skirt)
    bx(a, b, (z0+z1)/2-.02, (z0+z1)/2+.02, .03, .09, skirt); bx(a, b, z0, z1, .055, .06, glass)
# left wall (x=0) and back wall (y=Y) stand full height; the rest are cut low so you can see in
wallrun('y', -T, -T, 3.9, H, wall, [(1.0, 2.9, .75, 2.15)]); window('y', -T, 1.0, 2.9, .75, 2.15, 2)
wallrun('y', -T, 3.9, Y+T, H, blue, [(4.9, 6.0, 1.05, 2.1)]); window('y', -T, 4.9, 6.0, 1.05, 2.1, 1)
wallrun('x', Y, 0, 5.4, H, blue, [(1.55, 2.95, 1.12, 2.12)]); window('x', Y, 1.55, 2.95, 1.12, 2.12, 1)
wallrun('x', Y, 5.4, X+T, H, pinkw, [(6.75, 7.55, 1.35, 2.15)]); window('x', Y, 6.75, 7.55, 1.35, 2.15, 0)
wallrun('x', 3.84, 0, X, LOW, wall, [(3.7, 4.6, 0, 9), (7.4, 8.2, 0, 9)])
wallrun('y', 4.94, 0, 3.84, LOW, wall, [(2.75, 3.6, 0, 9)]); wallrun('y', 5.34, 3.96, Y, LOW, wall)
wallrun('x', -T, -T, X+T, .16, cap); wallrun('y', X, 0, Y, .16, cap)
for a in ((0, .03, 0, 3.84), (0, .03, 3.96, 4.2)): box(*a, 0, .11, skirt, .005)
box(0, 3.7, 3.81, 3.84, 0, .11, skirt, .005)

# ---- living room
box(.95, 3.75, 1.0, 3.0, .001, .02, rugb, .008); box(1.05, 3.65, 1.1, 2.9, .003, .026, rug, .008)
for i in range(5): box(1.3+i*.5, 1.34+i*.5, 1.12, 2.88, .02, .028, rugb, .002)
# sofa against the partition, facing the front
sx, sy = 1.15, 2.75
box(sx, sx+2.3, sy, sy+.95, .12, .32, sofa, .05, 5)
for i in range(2): soft(sx+.2+i*.95, sx+1.15+i*.95, sy-.02, sy+.72, .3, .5, sofa, .07)
for i in range(2): soft(sx+.2+i*.95, sx+1.15+i*.95, sy+.62, sy+.92, .42, .92, sofa, .1)
soft(sx-.02, sx+.22, sy-.02, sy+.97, .1, .66, sofa, .08); soft(sx+2.08, sx+2.32, sy-.02, sy+.97, .1, .66, sofa, .08)
if ROOM != 2: soft(sx+.3, sx+.74, sy+.42, sy+.58, .5, .92, cush, .07, .15, (-.25, 0))
soft(sx+1.6, sx+2.0, sy+.42, sy+.58, .5, .88, cush2, .07, -.2, (-.25, 0))
for a in (sx+.1, sx+2.2):
    for b in (sy+.1, sy+.85): cyl(a, b, 0, .13, .025, dark)
# coffee table
cyl(2.35, 1.85, .34, .38, .48, wood, bev=.01); cyl(2.35, 1.85, .02, .34, .05, dark); cyl(2.35, 1.85, .02, .04, .26, dark)
box(2.1, 2.4, 1.75, 1.95, .38, .41, cush2, .004, rot=.3); box(2.12, 2.36, 1.77, 1.93, .41, .435, sofa, .004, rot=.15); cyl(2.62, 1.98, .38, .47, .04, white)
if ROOM == 2:
    wine = mat('wine', '#7a2f3c', .8)
    for dx, dy, r in ((0, 0, .17), (.13, .07, .11), (-.12, .09, .09), (.05, -.14, .08), (.27, .02, .035), (-.2, -.1, .03)):
        cyl(3.12+dx, 1.62+dy, .0262, .0275+r*.004, r, wine, bev=0).scale = (1, .8, 1)
# television on a low unit by the front
box(.12, .5, .35, .95, 0, .01, wood)
box(3.0, 4.75, .1, .5, .1, .5, wood, .012); [box(3.02+i*.58, 3.57+i*.58, .085, .1, .13, .47, wood, .004) for i in range(3)]
for a in (3.1, 4.65): cyl(a, .3, 0, .1, .02, black)
box(3.2, 4.55, .22, .26, .56, 1.3, water, .01); box(3.7, 4.05, .16, .36, .5, .52, black, .004); box(3.84, 3.91, .23, .25, .5, .6, black, .002)
# bookcase on the left wall
bx0, by0 = .03, 3.05
box(bx0, bx0+.32, by0, by0+.03, 0, 1.9, wood, .004); box(bx0, bx0+.32, by0+.72, by0+.75, 0, 1.9, wood, .004); box(bx0, bx0+.02, by0, by0+.75, 0, 1.9, wood, .002)
cols = ['#3f5f7f', '#e2b65a', '#e9e2d3', '#355448', '#8fa9b8', '#a9735a', '#f3efe6', '#59636b']
bm = [mat('bk%d' % i, c, .8) for i, c in enumerate(cols)]
for s in range(5):
    z = .05+s*.37; box(bx0, bx0+.32, by0, by0+.75, z, z+.025, wood, .003); y = by0+.05
    while y < by0+.62:
        w = random.uniform(.025, .055); h = random.uniform(.2, .3); box(bx0+.05, bx0+.05+random.uniform(.17, .22), y, y+w, z+.025, z+.025+h, random.choice(bm), .003); y += w+.003
box(bx0, bx0+.32, by0, by0+.75, 1.88, 1.9, wood, .003)
# armchair, lamp, plant
def curtains(y0, y1, z0, z1):
    n = 60; vs = []; fs = []
    for i in range(n+1):
        y = y0+(y1-y0)*i/n; x = .11+.035*math.sin(i/n*math.pi*2*5)
        vs += [(x, y, z0), (x, y, z1)]
        if i: a = 2*i; fs.append((a-2, a, a+1, a-1))
    me = bpy.data.meshes.new('c'); me.from_pydata(vs, [], fs); ob = bpy.data.objects.new('c', me); sc.collection.objects.link(ob); me.materials.append(curtain)
    ob.modifiers.new('s', 'SOLIDIFY').thickness = .008
    for p in me.polygons: p.use_smooth = True
curtains(.62, 1.05, .04, 2.26); curtains(2.86, 3.03, .04, 2.26)
r = cyl(.11, 1.82, .55, 3.05-.05, .014, brass); r.rotation_euler[0] = math.pi/2; r.location = (.11, 1.82, 2.29)
def plant(x, y, z, s, n=16):
    cyl(x, y, z, z+.28*s, .11*s, pot, .15*s, .01); cyl(x, y, z+.26*s, z+.275*s, .135*s, soil)
    for i in range(n):
        a = i*2.4; l = random.uniform(.35, .6)*s; t = random.uniform(.25, 1.0); bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1)
        ob = bpy.context.object; ob.scale = (.055*s, .008*s, l/2); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        for v in ob.data.vertices: v.co.z += l/2
        ob.rotation_euler = (0, t, a); ob.location = (x, y, z+.26*s); finish(ob, leaf, 0)
plant(.42, .45, 0, 1.5, 22)
cyl(4.45, 3.35, 0, .03, .16, brass); cyl(4.45, 3.35, .03, 1.5, .012, brass); cyl(4.45, 3.35, 1.35, 1.68, .22, shade, .14, 0)

# ---- kitchen: units along the back wall, boiler above
ky = Y-.62
def unit(x0, x1, m=green):
    box(x0, x1, ky, Y, .1, .88, m, .004); box(x0+.008, x1-.008, ky-.02, ky, .12, .87, m, .006); box((x0+x1)/2-.08, (x0+x1)/2+.08, ky-.045, ky-.02, .78, .795, brass, .004)
box(.02, 4.2, ky+.05, Y, 0, .1, black, 0)
for a, b in ((.02, .62), (1.24, 1.84), (1.84, 2.44), (2.44, 3.04), (3.64, 4.2)): unit(a, b)
box(0, 4.22, ky-.03, Y, .88, .92, worktop, .006); box(0, 4.22, Y-.012, Y, .92, 1.12, splash, 0); box(2.95, 4.22, Y-.012, Y, 1.12, 1.5, splash, 0)
# washing machine
wm = (.64, 1.22); box(wm[0], wm[1], ky-.01, Y, .02, .87, white, .015); c = (wm[0]+wm[1])/2
cyl(c, ky-.02, .0, .04, .2, steel, axis='y').location = (c, ky-.02, .43); cyl(c, ky-.045, 0, .03, .155, dial, axis='y', bev=.01).location = (c, ky-.04, .43)
box(wm[0]+.03, wm[1]-.03, ky-.02, ky-.01, .74, .84, white, .003); box(wm[0]+.33, wm[0]+.5, ky-.026, ky-.02, .765, .815, dial, .002); cyl(c-.04, 0, 0, .02, .025, steel, axis='y').location = (c-.02, ky-.03, .79)
# oven and hob, hood
ox = (3.04, 3.64); box(ox[0]+.005, ox[1]-.005, ky-.02, Y, .12, .87, steel, .004); box(ox[0]+.04, ox[1]-.04, ky-.032, ky-.02, .2, .66, black, .006); cyl(0, 0, 0, .48, .012, steel, axis='x').location = ((ox[0]+ox[1])/2, ky-.06, .7)
for i in range(4): cyl(0, 0, 0, .02, .018, black, axis='y').location = (ox[0]+.12+i*.12, ky-.03, .79)
box(ox[0]+.02, ox[1]-.02, ky+.05, Y-.08, .92, .93, black, .004)
for a in (.17, .43):
    for b in (.18, .42): cyl(ox[0]+a, ky+b, .93, .934, .085, dial)
cyl(ox[0]+.17, ky+.42, .934, 1.05, .1, steel); cyl(ox[0]+.17, ky+.42, 1.05, 1.06, .1, steel)
# sink and tap under the window
box(1.95, 2.55, ky+.1, ky+.5, .905, .925, steel, .02); box(1.99, 2.51, ky+.14, ky+.46, .922, .927, dial, .02); cyl(2.25, Y-.1, .92, 1.2, .012, steel); cyl(0, 0, 0, .16, .011, steel, axis='y').location = (2.25, Y-.18, 1.2)
cyl(1.62, ky+.3, .92, 1.1, .035, cush); cyl(1.75, ky+.36, .92, 1.06, .04, white)
# boiler
bz = (1.32, 2.12); b0 = (.5, .94); box(b0[0], b0[1], Y-.34, Y, bz[0], bz[1], white, .025, 5); box(b0[0]+.04, b0[1]-.04, Y-.348, Y-.33, bz[0]+.07, bz[0]+.2, dial, .006)
cyl(0, 0, 0, .02, .022, steel, axis='y').location = (b0[0]+.32, Y-.355, bz[0]+.135)
for i in range(4): cyl(b0[0]+.08+i*.09, Y-.1, .92, bz[0], .011, copper)
cyl(b0[0]+.22, Y-.17, bz[1], H+.12, .05, white)
# open shelf and fridge freezer
box(3.75, 4.2, Y-.25, Y, 1.62, 1.65, wood, .004); [cyl(3.82+i*.1, Y-.12, 1.65, 1.74+.03*(i % 2), .036, random.choice([white, pot, bm[0]])) for i in range(4)]
fx = (4.3, 4.95); box(*fx, Y-.68, Y-.02, .03, 1.86, white, .03, 5); box(fx[0]+.002, fx[1]-.002, Y-.69, Y-.675, .72, .73, dial, 0)
for z in ((.42, .68), (.78, 1.1)): box(fx[0]+.05, fx[0]+.07, Y-.72, Y-.695, *z, steel, .006)
# table and chairs
tx, ty = 2.35, 4.95; box(tx-.75, tx+.75, ty-.42, ty+.42, .71, .75, wood, .015)
for a in (-.65, .65):
    for b in (-.33, .33): cyl(tx+a, ty+b, 0, .71, .02, wood, .03)
def chair(x, y, rot):
    obs = []
    def add(ob): obs.append(ob)
    add(box(-.21, .21, -.2, .2, .43, .46, cush2, .02)); add(box(-.21, .21, .18, .21, .62, .86, wood, .02))
    for a in (-.18, .18):
        add(cyl(a, -.17, 0, .43, .016, wood)); add(cyl(a, .19, 0, .84, .016, wood))
    e = bpy.data.objects.new('e', None); sc.collection.objects.link(e)
    for ob in obs: ob.parent = e
    e.location = (x, y, 0); e.rotation_euler[2] = rot
chair(tx-.35, ty+.62, .1); chair(tx+.38, ty+.62, -.05); chair(tx-.38, ty-.62, math.pi); chair(tx+.4, ty-.66, math.pi+.2)
cyl(tx, ty, .75, .79, .15, pot, .19); [ (lambda ob: ob)(finish((bpy.ops.mesh.primitive_uv_sphere_add(radius=.045, location=(tx+dx, ty+dy, .82)), bpy.context.object)[1], cush, 0)) for dx, dy in ((-.05, 0), (.05, .03), (0, -.06))]

# ---- bathroom
box(7.75, 8.52, 5.3, 7.12, 0, .56, white, .06, 6); box(7.85, 8.42, 5.4, 7.02, .5, .565, mat('water', '#cfe3e8', .08, coat=1), .05, 5)
cyl(8.13, 7.08, .56, .8, .015, steel); 
box(5.75, 6.45, Y-.46, Y, .45, .8, wood, .01); box(5.72, 6.48, Y-.48, Y, .8, .86, white, .02); cyl(6.1, Y-.24, .86, .95, .14, white, .19); cyl(6.1, Y-.06, .86, 1.1, .012, brass)
m0 = cyl(0, 0, 0, .02, .32, mat('mirror', '#dfe8ec', .03, 1), axis='y'); m0.location = (6.1, Y-.015, 1.6)
box(6.82, 7.18, Y-.2, Y, .38, .8, white, .03); cyl(7.0, Y-.42, 0, .4, .13, white, .18, .02); w = cyl(7.0, Y-.42, .4, .44, .2, white, bev=.015); w.scale[1] = 1.2
box(5.9, 6.8, 5.6, 6.2, .001, .02, linen, .01)
# ---- bedroom
bxx = (5.75, 7.35); box(bxx[0], bxx[1], 1.65, 3.72, .14, .34, wood, .02); box(bxx[0]-.05, bxx[1]+.05, 3.7, 3.8, .1, 1.15, wood, .03)
soft(bxx[0]+.03, bxx[1]-.03, 1.68, 3.7, .32, .56, linen, .08); soft(bxx[0]-.02, bxx[1]+.02, 1.62, 3.05, .4, .64, duvet, .08); soft(bxx[0]-.03, bxx[1]+.03, 1.72, 2.2, .42, .66, throw, .08)
for i in range(2): soft(bxx[0]+.08+i*.75, bxx[0]+.74+i*.75, 3.2, 3.62, .54, .74, linen, .09, 0, (.25, 0))
for x in (5.28, 7.45): box(x, x+.38, 3.38, 3.76, .1, .48, wood, .012)
cyl(7.64, 3.57, .48, .66, .06, pot); cyl(7.64, 3.57, .66, .86, .13, shade, .09, 0)
box(8.02, 8.55, .3, 1.9, .04, 1.0, wood, .012); [box(8.0, 8.02, .33+i*.52, .81+i*.52, .1+j*.3, .37+j*.3, wood, .006) for i in range(3) for j in range(3)]
box(5.4, 7.7, .9, 1.9, .001, .02, rug, .01); plant(8.3, .6, 1.0, .7)

# ---- light
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 5; sun.angle = math.radians(2.2); sun.color = (1, .93, .82); so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
so.rotation_euler = Vector((.80, .36, -.72)).to_track_quat('-Z', 'Y').to_euler()
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = lin('#dfeaf6'); wd.node_tree.nodes['Background'].inputs[1].default_value = .7
ar = bpy.data.lights.new('fill', 'AREA'); ar.energy = 420; ar.size = 7; ar.color = (1, .97, .93); ao = bpy.data.objects.new('fill', ar); sc.collection.objects.link(ao); ao.location = (12, -7, 9); ao.rotation_euler = (Vector((4.2, 3.5, 0))-ao.location).to_track_quat('-Z', 'Y').to_euler()

# ---- camera
cam = bpy.data.cameras.new('cam'); cam.lens = 85; cam.shift_y = 0 if ROOM else -.0145; co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
aim = Vector((4.3, 3.6, .55)); d = Vector((.62, -.80, .86)).normalized(); co.location = aim+d*32.5; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
if ROOM:
    cam.lens = 23; co.location = (4.72, .62, 1.62); co.rotation_euler = (Vector((2.12, 2.25, .42))-co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; sc.cycles.samples = S; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.use_adaptive_sampling = True
sc.render.resolution_x = W; sc.render.resolution_y = int(W*.72); sc.render.film_transparent = not ROOM; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .35
sc.render.filepath = out; bpy.ops.render.render(write_still=True)
pts = {'boiler': (.72, Y-.35, 1.75), 'washing': (.93, ky-.04, .5), 'oven': (3.34, ky-.05, .5), 'fridge': (4.62, Y-.7, 1.35), 'carpet': (3.2, 1.45, .03), 'curtains': (.13, .8, 1.5), 'bed': (6.55, 2.6, .66), 'sofa': (2.3, 3.0, .5), 'stain': (3.14, 1.64, .03), 'cushion': (1.67, 3.2, .7)}
res = {}
for k, v in pts.items(): c = world_to_camera_view(sc, co, Vector(v)); res[k] = [round(c.x*100, 2), round((1-c.y)*100, 2)]
json.dump(res, open(out.rsplit('.', 1)[0]+'.json', 'w')); print(res)
