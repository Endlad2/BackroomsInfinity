#!/usr/bin/env python3
"""Build original seamless scans and soundbeds. Requires Python, NumPy, Pillow and ffmpeg."""
import hashlib
import json
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'assets'
N = 1024
Y, X = np.mgrid[0:N, 0:N] / N

def noise(seed, grids, gains):
    rng = np.random.default_rng(seed)
    v = np.zeros((N, N))
    for grid, gain in zip(grids, gains):
        field = rng.random((grid, grid))
        # Tiling Fourier interpolation: deterministic smooth noise, no texture seams.
        ups = np.asarray(Image.fromarray(np.tile(field, (3,3)).astype(np.float32), mode='F')
                         .resize((N*3,N*3), Image.Resampling.BICUBIC))[N:2*N,N:2*N]
        v += (ups - .5) * gain
    return v

def palette(base, shade):
    rgb = np.array(base, dtype=float)[None,None,:] + shade[:,:,None]
    return np.clip(rgb, 0, 255).astype('uint8')

def make_texture(name, rgb, rough, height):
    d = OUT/'textures'
    for suffix, size in [('low',128),('medium',512),('high',1024)]:
        Image.fromarray(rgb).resize((size,size), Image.Resampling.LANCZOS).save(d/f'{name}-{suffix}.jpg',quality=84,optimize=True)
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * .7
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * .7
    vz = np.ones_like(dx)
    lv = np.sqrt(dx*dx+dy*dy+vz)
    xyz = np.stack((dx/lv,dy/lv,vz/lv),-1)
    Image.fromarray(((xyz+1)*127.5).astype('uint8')).save(d/f'{name}-normal.jpg',quality=84,optimize=True)
    Image.fromarray(np.clip(rough,0,255).astype('uint8')).save(d/f'{name}-rough.jpg',quality=75,optimize=True)

fine = noise(247,(2,5,14,44,106,362,768),(16,19,14,10,9,8,7))
micro = np.random.default_rng(77).normal(0,1.8,X.shape)
# Watermarked damask, pronounced seam, scattered stains. Repeats every quarter.
x=X*4*2*np.pi; y=Y*4*2*np.pi
damask=np.sin(x)*np.sin(y)+.65*np.cos(x*2)*np.cos(y*2)
v=np.cos(x*3 + np.cos(y)*2)*np.sin(y*2+np.sin(x))
ink=np.maximum(0,(damask-.52))*np.maximum(.3, v+1)
seam=np.exp(-(np.minimum(X,1-X)*300)**2)
stain=np.minimum(0,noise(88,(3,6,16),(55,50,17))+7)
make_texture('archive_wallpaper',palette((182,164,103),fine+stain-ink*19-seam*16),
             168+fine*3, fine*.045+ink*.13+seam*.25)
weave=np.sin(Y*256*2*np.pi)*np.sin(X*256*2*np.pi)
twill=np.sin((X+Y)*87*2*np.pi)
pile=fine+noise(44,(9,24,90),(27,20,16))
make_texture('mustard_carpet',palette((99,85,58),pile+twill*4+weave*4+micro),
             224+pile*1.1, fine*.035+twill*.11+weave*.12+micro*.07)
aggregate=fine+noise(82,(3,10,33,160),(30,14,16,16))
crack=np.exp(-(np.sin((X*2.+Y*3.+fine*.004)*2*np.pi)*39)**2)*np.maximum(0,fine*.16+.18)
make_texture('damp_concrete',palette((115,119,112),aggregate+micro*2-crack*16),
             174+aggregate*1.8, aggregate*.04-crack*.45+micro*.075)
xg=np.mod(X*8,1); yg=np.mod(Y*8,1)
grid=np.exp(-(np.minimum.reduce([xg,1-xg,yg,1-yg])*44)**2)
variation=(np.sin(np.floor(X*8)*11+np.floor(Y*8)*31)*12)
make_texture('pool_ceramic',palette((155,184,179),fine*.55+variation-grid*47),
             88+fine+grid*105, fine*.023-grid*.52)
pl=np.mod(X*5,1)
plank=np.exp(-(np.minimum(pl,1-pl)*49)**2)
grain=np.sin((X*72.+np.sin(Y*7*2*np.pi)*.09+fine*.017)*2*np.pi)
make_texture('dark_wood',palette((111,80,54),fine+grain*5-plank*24),
             151+fine, fine*.033+grain*.16-plank*.75)
rust=np.maximum(0,noise(222,(3,9,15,28,102),(46,36,28,19,12)) - 4)
scratch=np.exp(-(np.sin((X+Y*.1+fine*.002)*2*np.pi*16)*15)**2)*np.maximum(0,fine*.12)
color=palette((113,117,112),fine+scratch*9).astype(float)
color+=rust[:,:,None]*np.array([.88,-1.1,-1.6])[None,None,:]
make_texture('rusted_metal',np.clip(color,0,255).astype('uint8'),
             99+rust*4+fine, fine*.038+rust*.03+scratch*.11)

def audio():
    rate=24000; sec=16; n=rate*sec; t=np.arange(n)/rate
    rng=np.random.default_rng(954)
    freq=np.fft.rfftfreq(n,1/rate)
    w=rng.normal(size=n)
    sp=np.fft.rfft(w)
    def bed(a,b):
        sel=(1-np.exp(-(freq/a)**3))*np.exp(-(freq/b)**2)
        q=np.fft.irfft(sp*sel)
        return q/max(1e-8,q.std())
    def tone(hz,phase=0): return np.sin(2*np.pi*hz*t+phase)
    slow=bed(.25,2)
    s={
       'fluorescent': [.018*bed(65,4000)+.064*tone(50)+.039*tone(100)+.012*tone(200)+.007*tone(400)+.017*slow,
                       .016*bed(65,3300)+.052*tone(50,.16)+.036*tone(100,.22)+.014*tone(200)+.011*slow],
       'mechanical': [.05*bed(17,100)+.025*bed(30,550)+(.04+.014*slow)*tone(31.5)+.011*tone(63),
                      .043*bed(17,110)+.025*bed(30,550)+(.04+.014*slow)*tone(31.5,.4)+.011*tone(64)],
       'outside': [.038*bed(14,150)*(1+.18*slow)+.016*bed(175,960)+.005*bed(600,1500),
                   .035*bed(16,123)*(1-.18*slow)+.021*bed(240,1100)+.003*bed(600,2700)],
       'drip': [.025*bed(14,105)+.009*bed(301,2500),.023*bed(9,115)+.008*bed(202,2900)],
       'dread': [.034*bed(14,82)+.04*tone(24.75)+.021*tone(37.4)+.018*tone(50.375),
                 .037*bed(14,105)+.05*tone(24.75,.2)+.016*tone(37.375)+.02*tone(51)],
    }
    for i,j in enumerate([1.37, 3.45, 6.37, 6.8, 10.77, 12.52, 14.16]):
        for c in [0,1]:
            dt=np.mod(t-j-c*.018,sec); pitch=760+i*117
            s['drip'][c] += .11*np.exp(-dt*20)*np.sin(2*np.pi*(pitch*dt+80*(1-np.exp(-14*dt))/14))*(1-np.exp(-500*dt))
    for name,q in s.items():
        data=np.asarray(np.clip(np.stack(q,axis=1),-.8,.8)*32767,dtype='<i2').tobytes()
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','s16le','-ar',str(rate),'-ac','2','-i','-',
                        '-c:a','libvorbis','-q:a','2',str(OUT/'audio'/f'{name}.ogg')], input=data, check=True)

audio()
