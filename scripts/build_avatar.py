"""Build assets/profile.webp: 5s of the idle loop, then the head turn, looping forever.

Also repairs the head-turn GIF, whose lower corners are opaque black in most frames.
Requires Pillow.

    python3 scripts/build_avatar.py art/avatar/robot-popout-wind-still.gif \
        art/avatar/robot-popout-wind-head-turn.gif assets/profile.webp 250
"""
import sys
from PIL import Image, ImageChops, ImageStat
still_path, turn_path, out = sys.argv[1:4]
def frames(p):
    im=Image.open(p); out=[]
    for i in range(im.n_frames):
        im.seek(i); out.append((im.convert('RGBA'), im.info.get('duration',150)))
    return out
still=frames(still_path); turn=frames(turn_path)
W,H=still[0][0].size
# Union of the idle loop's opaque pixels = the correct silhouette.
union=still[0][0].getchannel('A')
for f,_ in still[1:]: union=ImageChops.lighter(union,f.getchannel('A'))
# Repair head-turn frames: below mid-height, nothing may be opaque outside that silhouette.
bottom=Image.new('L',(W,H),0); bottom.paste(255,(0,H//2,W,H))
outside=ImageChops.multiply(ImageChops.invert(union),bottom)
fixed=[]
for f,d in turn:
    a=ImageChops.subtract(f.getchannel('A'),outside); g=f.copy(); g.putalpha(a); fixed.append((g,d))
leak=max(ImageStat.Stat(ImageChops.multiply(f.getchannel('A'),outside)).sum[0] for f,_ in fixed)
assert leak==0
# Timeline: idle for exactly 5.0s, then the head turn (its last frame equals idle frame 0, so drop it).
seq=[]; t=0; i=0
while t<5000:
    f,d=still[i%len(still)]; d=min(d,5000-t); seq.append((f,d)); t+=d; i+=1
seq+=fixed[:-1]
# Crop to the union of all frames, then scale for 3x screens.
bbox=None
for f,_ in seq:
    b=f.getchannel('A').getbbox(); bbox=b if bbox is None else (min(bbox[0],b[0]),min(bbox[1],b[1]),max(bbox[2],b[2]),max(bbox[3],b[3]))
target=int(sys.argv[4]); sc=target/max(bbox[2]-bbox[0],bbox[3]-bbox[1])
size=(round((bbox[2]-bbox[0])*sc),round((bbox[3]-bbox[1])*sc))
imgs=[f.crop(bbox).convert('RGBa').resize(size,Image.LANCZOS).convert('RGBA') for f,_ in seq]
durs=[d for _,d in seq]
imgs[0].save(out,save_all=True,append_images=imgs[1:],duration=durs,loop=0,quality=88,method=6,alpha_quality=100)
# Report circle size: near-white opaque pixels (the white disc) bbox in source coords.
f0=still[0][0]; px=f0.load(); xs=[];
for y in range(0,H,2):
    for x in range(0,W,2):
        r,g,b,a=px[x,y]
        if a>200 and r>225 and g>225 and b>225: xs.append((x,y))
cx=(min(p[0] for p in xs),max(p[0] for p in xs))
print('frames',len(imgs),'cycle ms',sum(durs),'crop',bbox,'out size',size,'circle width frac of crop width',round((cx[1]-cx[0])/(bbox[2]-bbox[0]),3))
