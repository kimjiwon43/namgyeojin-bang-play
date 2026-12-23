# 폰·패드용 가벼운 에셋: GLB 안의 텍스처와 벽·바닥 그림을 줄여 props-m / tex-m 에 쓴다. 원본은 건드리지 않는다.
import json,struct,sys,os,io,glob
from PIL import Image
root=sys.argv[1]; COLOR,DATA,TEX=768,384,512
def enc(im,mime):
    o=io.BytesIO()
    if mime.endswith('webp'): im.save(o,'WEBP',quality=84,method=6)
    elif mime.endswith('png'): im.save(o,'PNG',optimize=True)
    else: im.convert('RGB').save(o,'JPEG',quality=86)
    return o.getvalue()
def fit(im,s):
    k=s/max(im.size); return im if k>=1 else im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS)
src,dst=root+'/assets/props',root+'/assets/props-m'; os.makedirs(dst,exist_ok=True)
for f in glob.glob(src+'/*.glb'):
    b=open(f,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n]); base=28+n
    color=set()
    def srcOf(t):
        T=j['textures'][t['index']]; return T.get('source',T.get('extensions',{}).get('EXT_texture_webp',{}).get('source'))
    for m in j['materials']:
        t=m.get('pbrMetallicRoughness',{}).get('baseColorTexture')
        if t: color.add(srcOf(t))
    img={i['bufferView']:(k,i['mimeType']) for k,i in enumerate(j['images'])}
    out=bytearray()
    def put(d):
        while len(out)%16: out.append(0)
        o=len(out); out.extend(d); return o
    for vi,v in enumerate(j['bufferViews']):
        x=v.get('extensions',{}).get('EXT_meshopt_compression'); t=x or v
        o=base+t.get('byteOffset',0); d=b[o:o+t['byteLength']]
        if vi in img:
            k,mime=img[vi]; im=Image.open(io.BytesIO(d)); im.load(); d=enc(fit(im,COLOR if k in color else DATA),mime)
        t['byteOffset']=put(d); t['byteLength']=len(d)
    while len(out)%4: out.append(0)
    j['buffers'][0]['byteLength']=len(out)
    js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*(-len(js)%4)
    open(dst+'/'+os.path.basename(f),'wb').write(struct.pack('<III',0x46546c67,2,28+len(js)+len(out))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(out),0x4e4942)+out)
open(dst+'/manifest.json','wb').write(open(src+'/manifest.json','rb').read())
def conv(f,d,s):
    im=Image.open(f); im.load(); mime='image/png' if f.endswith('png') else 'image/jpeg'
    open(d,'wb').write(enc(fit(im,s),mime))
for f in glob.glob(src+'/*.jpg'): conv(f,dst+'/'+os.path.basename(f),TEX)
os.makedirs(root+'/clean-room/tex-m',exist_ok=True)
for f in glob.glob(root+'/clean-room/tex/*'):
    b=os.path.basename(f)
    conv(f,root+'/clean-room/tex-m/'+b,852 if b.startswith('out') or 'horizon' in b else TEX)
