import pathlib,subprocess,json,numpy as np
root=pathlib.Path('.cache/sfx-same-source')
pairs=[('ALERT','tmm-old/alarm01.wav'),('LAUNCH','tmm-old/burst00.wav'),('MISSILEHIT','tmm-old/bom06.wav'),('QPS_DAMAGE','tmm-old/puu46.wav'),('STATUS1','tam-game/status1.wav'),('STATUS2','tam-game/status4.wav'),('MIRACLE','tam-game/pattern03.wav'),('LASER','tmm-old/gun11_r.wav')]
def audio(p):
 raw=subprocess.check_output(['ffmpeg','-v','quiet','-i',str(p),'-ar','32000','-ac','1','-f','f32le','-'])
 x=np.frombuffer(raw,dtype='<f4').astype(float);active=np.flatnonzero(abs(x)>max(abs(x).max()*.003,.00005));return x[max(0,active[0]-64):active[-1]+65]
def score(a,b):
 if len(a)>len(b):a,b=b,a
 n=1<<(len(a)+len(b)-2).bit_length();c=np.fft.irfft(np.fft.rfft(b,n)*np.conj(np.fft.rfft(a,n)),n)[:len(b)-len(a)+1]
 e=np.r_[0,np.cumsum(b*b)];e=e[len(a):]-e[:-len(a)];valid=e>max(e.max()*1e-7,1e-14)
 return float(np.max(abs(c[valid])/np.sqrt(e[valid]*np.dot(a,a))))
rows=[]
for ref,src in pairs:
 a=audio(root/'reference'/'se'/(ref+'.oga'));b=audio(root/'sources'/src)
 best=(score(a,b),1.)
 for ratio in np.linspace(.997,1.003,61):
  z=np.interp(np.arange(0,len(b)-1,ratio),np.arange(len(b)),b);v=score(a,z)
  if v>best[0]:best=(v,float(ratio))
 r={'reference':ref,'source':src,'correlation_32k':score(a,b),'best_correlation':best[0],'speed_ratio':best[1],'reference_trimmed_seconds':len(a)/32000,'source_trimmed_seconds':len(b)/32000};rows.append(r);print(json.dumps(r),flush=True)
(root/'refined-matches.json').write_text(json.dumps(rows,indent=2))
