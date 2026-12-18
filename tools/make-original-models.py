#!/usr/bin/env python3
"""Build original y-up static glTF2 meshes without a DCC dependency."""
from collections import defaultdict
import json, math, struct
from pathlib import Path
import numpy as np
OUT=Path(__file__).resolve().parents[1]/'public/assets/models'
OUT.mkdir(parents=True,exist_ok=True)
PALETTE={
'seat':(.092,.077,.041,.0,.86),'edge':(.049,.041,.026,.0,.91),'frame':(.115,.12,.099,.78,.62),
'steel':(.29,.31,.29,.74,.57),'wood':(.19,.109,.066,.0,.83),'paint':(.34,.32,.231,.22,.78),
'paint-worn':(.24,.22,.16,.29,.83),'tag':(.58,.54,.39,.01,.95),'rubber':(.046,.044,.035,0,.83),
'glass':(.87,.86,.61,0,.32),'dark':(.029,.031,.026,0,.93),'skin':(.094,.071,.047,0,.83),
'sinew':(.16,.109,.071,0,.76),'eye':(.72,.42,.09,0,.44),'teeth':(.52,.46,.32,0,.7)}
class GLB:
    def __init__(self):self.mesh=defaultdict(list)
    def quad(self, m,a,b,c,d):
        self.tri(m,a,b,c); self.tri(m,a,c,d)
    def tri(self,m,a,b,c):
        a,b,c=np.array(a),np.array(b),np.array(c)
        n=np.cross(b-a,c-a); l=np.linalg.norm(n)
        if l>1e-10:
            for v in (a,b,c):self.mesh[m].append((v,n/l))
    def box(self,m,center,size,r=0,steps=6):
        # A rounded rectangular solid made of a bevel profile around Y.
        x,y,z=center; w,h,d=np.array(size)*.5
        r=min(r,w*.8,d*.8,h*.65)
        if r==0:
            b=[(x-w,z-d),(x+w,z-d),(x+w,z+d),(x-w,z+d)]
        def profile(rad,wx,dz):
            if rad==0:return b
            arr=[]
            for j,(sx,sz) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
                for i in range(steps+1):
                    a=(j+i/steps)*math.pi*.5
                    arr.append((x+sx*(wx-rad)+rad*math.cos(a),z+sz*(dz-rad)+rad*math.sin(a)))
            return arr
        levels=[(y-h,w,d),(y+h,w,d)] if not r else [(y-h,w-r*.28,d-r*.28),(y-h+r*.43,w,d),(y+h-r*.43,w,d),(y+h,w-r*.28,d-r*.28)]
        sides=[[(i,t,j) for i,j in profile(r,wx,dz)] for t,wx,dz in levels]
        for lo,hi in zip(sides,sides[1:]):
            for i,a in enumerate(lo):
                j=(i+1)%len(lo); self.quad(m,a,hi[i],hi[j],lo[j])
        for i,a in enumerate(sides[0]):
            j=(i+1)%len(sides[0]); self.tri(m,(x,y-h,z),a,sides[0][j]); self.tri(m,(x,y+h,z),sides[-1][j],sides[-1][i])
    def tube(self,m,a,b,ra,rb=None,sides=10):
        a,b=np.array(a,dtype=float),np.array(b,dtype=float)
        d=b-a; d=d/np.linalg.norm(d)
        s=np.cross(d,np.array([0,1,0]) if abs(d[1])<.9 else np.array([0,0,1])); s=s/np.linalg.norm(s)
        t=np.cross(d,s)
        if rb is None: rb=ra
        p=[s*math.cos(i*math.tau/sides)+t*math.sin(i*math.tau/sides) for i in range(sides)]
        for i,u in enumerate(p):
            v=p[(i+1)%sides]; self.quad(m,a+ra*u,a+ra*v,b+rb*v,b+rb*u)
            self.tri(m,a,a+ra*v,a+ra*u); self.tri(m,b,b+rb*u,b+rb*v)
    def egg(self,m,center,rad,segments=16,rings=12,warping=0):
        c=np.array(center); R=np.array(rad)
        stack=[]
        for j in range(rings+1):
            phi=math.pi*j/rings
            t=[]
            for k in range(segments):
                theta=math.tau*k/segments
                r=1+warping*math.sin(theta*3+.4)*math.sin(phi*4)
                t.append(c+np.array((r*math.cos(theta)*math.sin(phi),math.cos(phi),r*math.sin(theta)*math.sin(phi)))*R)
            stack.append(t)
        for a,b in zip(stack,stack[1:]):
            for i in range(segments):
                j=(i+1)%segments; self.quad(m,a[i],a[j],b[j],b[i])
    def save(self,name):
        blob=bytearray(); views=[]; ac=[]; mat=[]; prim=[]
        for m,verts in self.mesh.items():
            va=np.asarray(verts,dtype='<f4')
            if not np.isfinite(va).all():raise ValueError(m)
            p,n=va[:,0,:],va[:,1,:]
            acc=[]
            for data in (p,n):
                off=len(blob); buf=data.tobytes(); blob.extend(buf)
                views.append(dict(buffer=0,byteOffset=off,byteLength=len(buf),target=34962))
                out=dict(bufferView=len(views)-1,componentType=5126,count=len(data),type='VEC3')
                if data is p:out |= dict(min=p.min(0).tolist(),max=p.max(0).tolist())
                ac.append(out);acc.append(len(ac)-1)
            r,g,b,metal,rough=PALETTE[m]
            material=dict(name=m,doubleSided=False,pbrMetallicRoughness=dict(baseColorFactor=[r,g,b,1],metallicFactor=metal,roughnessFactor=rough))
            if m in ('glass','eye'): material['emissiveFactor']=[.43,.34,.15] if m=='glass' else [.28,.095,.006]
            mat.append(material);prim.append(dict(attributes=dict(POSITION=acc[0],NORMAL=acc[1]),material=len(mat)-1,mode=4))
        d=dict(asset=dict(version='2.0',generator='Backrooms Infinity authored model pipeline'),scene=0,
               scenes=[dict(nodes=[0])],nodes=[dict(name=name,mesh=0)],
               meshes=[dict(primitives=prim)],materials=mat,accessors=ac,bufferViews=views,buffers=[dict(byteLength=len(blob))])
        script=json.dumps(d,separators=(',',':')).encode();script+=b' '*((-len(script))%4);blob+=b'\0'*((-len(blob))%4)
        (OUT/f'{name}.glb').write_bytes(struct.pack('<III',0x46546C67,2,len(script)+len(blob)+28)+struct.pack('<I4s',len(script),b'JSON')+script+struct.pack('<I4s',len(blob),b'BIN\0')+blob)

def chair():
    g=GLB()
    g.box('wood',(0,.445,0),(.446,.043,.437),.043)
    g.box('edge',(0,.474,0),(.438,.048,.431),.071)
    g.box('seat',(0,.498,.009),(.405,.027,.384),.081)
    g.box('wood',(0,.782,-.204),(.445,.249,.073),.047)
    g.box('edge',(0,.787,-.169),(.422,.217,.049),.044)
    g.box('seat',(0,.791,-.152),(.389,.181,.036),.032)
    for x in (-1,1):
        for z in (-1,1):
            g.tube('frame',(x*.198,.435,z*.192),(x*.225,.037,z*.209),.014,.011)
            g.egg('rubber',(x*.225,.022,z*.209),(.017,.02,.017),10,6)
        g.tube('frame',(x*.17,.434,-.19),(x*.174,.817,-.24),.012,.011)
        g.tube('steel',(x*.17,.43,.12),(x*.17,.43,-.15),.009)
        for y in (.729,.831):
            g.tube('steel',(x*.174,y,-.248),(x*.174,y,-.252),.008)
    g.save('archive-chair')

def cabinet():
    g=GLB()
    g.box('dark',(0,.545,0),(.59,1.08,.57),.048)
    g.box('paint',(0,.56,-.027),(.564,1.045,.52),.038)
    for y in (.172,.424,.676,.928):
        g.box('paint-worn',(0,y,.263),(.533,.235,.047),.03)
        g.box('paint',(0,y,.289),(.513,.211,.024),.023)
        g.box('steel',(0,y+.056,.308),(.125,.032,.009),.007)
        g.box('tag',(0,y+.056,.315),(.107,.019,.005),.003)
        for x in (-.078,.078):
            g.tube('steel',(x,y-.025,.304),(x,y-.016,.341),.006)
        g.tube('steel',(-.078,y-.016,.341),(.078,y-.016,.341),.008)
    for x in (-.227,.227):
        for z in (-.21,.21):g.box('rubber',(x,.019,z),(.076,.036,.07),.01)
    g.save('filing-cabinet')

def locker():
    g=GLB()
    g.box('dark',(0,.89,0),(.56,1.77,.5),.022)
    g.box('paint',(0,.911,-.04),(.544,1.73,.456),.027)
    g.box('paint-worn',(0,.909,.234),(.52,1.673,.034),.015)
    g.box('paint',(0,.905,.254),(.489,1.62,.022),.013)
    for y in (1.509,1.474,1.439,1.404,.326,.291,.256):
        g.box('dark',(0,y,.269),(.305,.017,.007),.004)
        g.box('paint-worn',(0,y+.008,.274),(.316,.009,.009),.003)
    for y in (.286,1.5):g.tube('steel',(-.254,y-.043,.259),(-.254,y+.043,.259),.012)
    g.box('steel',(.173,.916,.274),(.052,.126,.024),.01)
    g.box('dark',(.173,.944,.289),(.03,.045,.009),.002)
    g.egg('tag',(.173,.895,.293),(.008,.01,.004),10,7)
    g.save('steel-locker')

def fixture():
    g=GLB()
    g.box('paint',(0,.091,0),(.383,.059,1.297),.035)
    g.box('steel',(0,.056,0),(.365,.035,1.226),.019)
    for z in (-.595,.595):g.box('edge',(0,.043,z),(.35,.07,.058),.009)
    for x in (-.116,0,.116):
        for z in (-.56,.56):g.box('rubber',(x,.037,z),(.054,.048,.076),.009)
        g.tube('glass',(x,.023,-.54),(x,.023,.54),.019,sides=20)
    g.save('ceiling-ballast')

def walker():
    g=GLB()
    g.egg('skin',(0,1.43,.03),(.202,.32,.123),warping=.11)
    g.egg('skin',(0,.925,0),(.147,.216,.11),warping=.19)
    g.tube('sinew',(0,.87,-.044),(0,1.69,-.036),.073,.089,12)
    g.tube('sinew',(0,1.59,0),(.061,1.88,.047),.071,.047,12)
    g.egg('dark',(.066,1.975,.093),(.119,.177,.125),warping=.19)
    g.egg('skin',(.059,2.035,.084),(.123,.153,.127),warping=.079)
    g.egg('dark',(.069,1.953,.195),(.075,.066,.036),warping=.2)
    for i in range(9):
        x=.026+i*.011
        g.tube('teeth',(x,1.984,.212),(x+.003,1.965,.217),.0056,.0017,sides=6)
    for side in (-1,1):
        sx=side*.067+.063
        g.egg('dark',(sx,2.035,.204),(.044,.026,.026),12,8)
        g.egg('eye',(sx,2.034,.226),(.011,.005,.006),10,5)
        for j in range(6):
            y=1.27+j*.064; wx=.101+.022*math.sin(j*.37+.2)
            a=(side*.028,y+.022,.121);b=(side*wx,y+.039,.117);c=(side*(wx+.048),y+.1,.051)
            g.tube('sinew',a,b,.012,.0095,8);g.tube('sinew',b,c,.0095,.005,8)
        shoulder=(side*.20,1.56,0)
        elbow=(side*.324,1.14,-.066+side*.033)
        wrist=(side*.39,.726,.098+side*.062)
        g.egg('skin',shoulder,(.072,.09,.078))
        g.tube('skin',shoulder,elbow,.067,.041); g.egg('sinew',elbow,(.052,.064,.045))
        g.tube('skin',elbow,wrist,.042,.026)
        g.egg('sinew',wrist,(.041,.084,.025))
        for k in range(5):
            x=wrist[0]+(k-2)*.012
            a=(x,wrist[1]-.047,wrist[2]); b=(x+side*.015,wrist[1]-.128-((k%2)*.026),wrist[2]+.025); c=(b[0]+side*.023,b[1]-.058,b[2]+.019)
            g.tube('skin',a,b,.008,.006,7);g.tube('sinew',b,c,.006,.0032,7)
        hip=(side*.093,.883,0); knee=(side*.124,.516,side*.084+.04); heel=(side*.15,.073,side*.066)
        g.tube('skin',hip,knee,.082,.041);g.egg('sinew',knee,(.054,.07,.056))
        g.tube('skin',knee,heel,.051,.035)
        g.egg('dark',(heel[0],.053,heel[2]+.064),(.054,.041,.111))
    g.save('the-threadwalker')

for builder in (chair,cabinet,locker,fixture,walker):builder()
