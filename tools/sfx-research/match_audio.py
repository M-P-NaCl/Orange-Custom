import pathlib,subprocess,numpy as np,json,hashlib,concurrent.futures,time
root=pathlib.Path('.cache/sfx-same-source'); cache=root/'pcm';cache.mkdir(exist_ok=True)
def decode(p):
 key=hashlib.sha256(str(p).encode()).hexdigest(); dest=cache/(key+'.npy')
 if dest.exists():return p,np.load(dest)
 try:
  raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(p),'-ac','1','-ar','8000','-f','f32le','-'],stderr=subprocess.DEVNULL)
  x=np.frombuffer(raw,dtype='<f4').copy()
  if len(x)==0:return p,None
  active=np.flatnonzero(np.abs(x)>max(float(np.max(np.abs(x)))*.003,.00005))
  if len(active):x=x[max(0,active[0]-16):active[-1]+17]
  np.save(dest,x);return p,x
 except Exception:return p,None
refs=list((root/'reference'/'se').glob('*'))
sources=[p for p in (root/'sources').rglob('*') if p.suffix.lower() in ['.wav','.mp3','.ogg'] and 'tmm-old-partial' not in p.parts]
sources += list((root/'onjin').glob('*.mp3')) + list((root/'onjin'/'expanded').glob('*.mp3'))
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 decoded=list(pool.map(decode,refs+sources))
refdata={p.name:x for p,x in decoded[:len(refs)] if x is not None}
srcdata=[(str(p),x) for p,x in decoded[len(refs):] if x is not None and len(x)>=100]
print('decoded',len(refdata),len(srcdata),flush=True)
def score(a,b):
 if len(a)>len(b):a,b=b,a
 n=1<<(len(a)+len(b)-2).bit_length()
 corr=np.fft.irfft(np.fft.rfft(b,n)*np.conj(np.fft.rfft(a,n)),n)[:len(b)-len(a)+1]
 sums=np.r_[0.,np.cumsum(b.astype(float)**2)]
 energy=sums[len(a):]-sums[:-len(a)]
 valid=energy>max(float(np.max(energy))*1e-7,1e-14)
 if not np.any(valid):return 0.
 den=np.sqrt(energy[valid]*float(np.dot(a.astype(float),a.astype(float))))
 return min(1.,float(np.max(np.abs(corr[valid])/den)))
results=[]
for name,a in refdata.items():
 candidates=[]
 for path,b in srcdata:
  ratio=len(b)/len(a)
  if ratio<.45 or ratio>2.2:continue
  v=score(a,b)
  candidates.append((round(v,6),path,round(len(b)/8000,3)))
 top=sorted(candidates,reverse=True)[:3]
 results.append({'reference':name,'reference_seconds_trimmed':round(len(a)/8000,3),'candidates':top})
 if top and top[0][0]>.80: print(name,top[0],flush=True)
(root/'full-matches.json').write_text(json.dumps(results,indent=2))
print('completed',len(results),flush=True)
