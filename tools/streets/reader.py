import struct,math,bisect,re
class Streets:
    def __init__(s,path):
        b=open(path,'rb').read(); s.b=b; assert b[:4]==b'STRT'
        (s.lat0,s.lon0,s.cell,s.nlon,nk,ns,nn,nnb,ncs)=struct.unpack_from('<iiIIIIIII',b,4); o=4+36
        s.keys=struct.unpack_from(f'<{nk}I',b,o); o+=4*nk
        s.starts=struct.unpack_from(f'<{nk+1}I',b,o); o+=4*(nk+1)
        s.cellsegs=struct.unpack_from(f'<{ncs}I',b,o); o+=4*ncs
        s.offs=struct.unpack_from(f'<{ns+1}I',b,o); o+=4*(ns+1)
        s.names=b[o:o+nnb].split(b'\0')[:-1]; o+=nnb; s.blob=o
    def seg(s,i):
        b=s.b; o=s.blob+s.offs[i]
        ni,l0,l1,r0,r1,fl,n=struct.unpack_from('<HiiiiBB',b,o); o+=20
        la,lo=struct.unpack_from('<ii',b,o); o+=8; pts=[(la,lo)]
        for _ in range(n-1):
            if fl&2: da,dl=struct.unpack_from('<ii',b,o); o+=8
            else: da,dl=struct.unpack_from('<hh',b,o); o+=4
            la+=da; lo+=dl; pts.append((la,lo))
        return ni,(l0,l1),(r0,r1),fl&1,pts
    def candidates(s,lat,lon):
        la=round(lat*1e6); lo=round(lon*1e6); r=(la-s.lat0)//s.cell; c=(lo-s.lon0)//s.cell; out=set()
        for dr in(-1,0,1):
            for dc in(-1,0,1):
                k=(r+dr)*s.nlon+(c+dc); i=bisect.bisect_left(s.keys,k)
                if i<len(s.keys) and s.keys[i]==k: out.update(s.cellsegs[s.starts[i]:s.starts[i+1]])
        return out
    def estimate(s,lat,lon,maxd=40):
        kx=math.cos(math.radians(lat))*111320; ky=110574; best=None
        for si in s.candidates(lat,lon):
            ni,L,R,hy,pts=s.seg(si)
            P=[((p[1]/1e6-lon)*kx,(p[0]/1e6-lat)*ky) for p in pts]
            tot=sum(math.dist(P[i],P[i+1]) for i in range(len(P)-1))
            if tot<=0: continue
            cum=0
            for i in range(len(P)-1):
                a,bb=P[i],P[i+1]; dx,dy=bb[0]-a[0],bb[1]-a[1]; l2=dx*dx+dy*dy
                if l2==0: continue
                t=max(0,min(1,(-a[0]*dx-a[1]*dy)/l2)); d=math.hypot(a[0]+t*dx,a[1]+t*dy)
                left=dx*(-a[1])-dy*(-a[0])>0
                if best is None or d<best[0]: best=(d,(cum+t*math.sqrt(l2))/tot,left,ni,L,R,hy)
                cum+=math.sqrt(l2)
        if not best or best[0]>maxd: return None
        d,f,left,ni,L,R,hy=best; lo_,hi_=L if left else R
        if lo_<0 or hi_<0:   # that side has no range: try the other side's parity? fall back
            return None
        n=lo_+(hi_-lo_)*f
        if hy:
            a,b=divmod(int(round(n)),100); return (s.names[ni].decode(),f"{a}-{b:02d}",d)
        r=int(round(n)); par=lo_%2
        if r%2!=par: r+= 1 if n>r else -1
        r=max(min(lo_,hi_),min(max(lo_,hi_),r)); return (s.names[ni].decode(),r,d)
