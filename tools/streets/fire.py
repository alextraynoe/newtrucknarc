import json,glob,math,re
LAT=40.74; KX=math.cos(math.radians(LAT))*111320; KY=110574
def P(p): return (p[0]*KX,p[1]*KY)
segs=[]
for f in sorted(glob.glob('pages/p_*.json')):
    for r in json.load(open(f)):
        g=r.get('the_geom'); nm=(r.get('full_street_name') or '')
        if not g or r.get('boroughcode')!='1' or str(r.get('rw_type'))!='1': continue
        pts=[p for l in g['coordinates'] for p in l]; segs.append((re.sub(r'\s+',' ',nm.upper()),pts))
print('manhattan street segments',len(segs))
AV={'5':['5 AVE'],'6':['AVE OF THE AMERICAS','6 AVE'],'7':['7 AVE'],'M':['MADISON AVE'],'P':['PARK AVE'],'V':['VANDERBILT AVE'],'L':['LEXINGTON AVE']}
def dist_seg(a,b,p):
    dx,dy=b[0]-a[0],b[1]-a[1];l2=dx*dx+dy*dy; t=0 if l2==0 else max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2))
    return math.hypot(a[0]+t*dx-p[0],a[1]+t*dy-p[1]),(a[0]+t*dx,a[1]+t*dy)
def cross(street,av):
    # intersection node: an endpoint of a street segment that lies within 12 m of an avenue segment
    best=None
    for nm,pts in segs:
        if nm!=street: continue
        for e in (pts[0],pts[-1]):
            pe=P(e)
            for nm2,pts2 in segs:
                if nm2 not in AV[av]: continue
                Q=[P(q) for q in pts2]
                for i in range(len(Q)-1):
                    d,_=dist_seg(Q[i],Q[i+1],pe)
                    if d<12 and (best is None or d<best[0]): best=(d,pe)
    return best[1] if best else None
BL=[("W 24 ST",'5','6',212,121,20862),("W 33 ST",'5','6',160,96,16810),("W 22 ST",'5','6',137,75,14674),("W 23 ST",'5','6',123,76,12119),
    ("E 45 ST",'V','L',86,61,8476),("W 36 ST",'5','6',79,54,7766),("W 19 ST",'5','6',74,59,7404),("W 40 ST",'5','6',63,43,5841),("W 24 ST",'6','7',61,43,5193),("W 58 ST",'5','6',56,32,6170)]
out=[]
for rank,(st,a,b,n,days,est) in enumerate(BL,1):
    pa,pb=cross(st,a),cross(st,b)
    if not pa or not pb: print('NO CROSS',st,a,b,pa,pb); continue
    dx,dy=pb[0]-pa[0],pb[1]-pa[1]; L2=dx*dx+dy*dy; sel=[]
    for nm,pts in segs:
        if nm!=st: continue
        mid=[P(p) for p in pts]; m=((sum(x for x,_ in mid)/len(mid)),(sum(y for _,y in mid)/len(mid)))
        t=((m[0]-pa[0])*dx+(m[1]-pa[1])*dy)/L2
        off=abs((m[0]-pa[0])*dy-(m[1]-pa[1])*dx)/math.sqrt(L2)
        if -0.02<=t<=1.02 and off<40: sel.append(pts)
    print(rank,st,a,b,'segments',len(sel),'length m',round(math.sqrt(L2)))
    out.append({'rank':rank,'street':st,'from':a,'to':b,'filings':n,'days':days,'est':est,'lines':[[[round(p[1],6),round(p[0],6)] for p in s] for s in sel]})
json.dump(out,open('fire_blocks.json','w'))
