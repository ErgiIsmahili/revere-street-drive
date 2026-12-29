"""The skin of the car: which lines there are, what lies between them, and what its outline is in the photos."""
import json, os
import numpy as np
BEND=dict(**{'hC-lI':0,'lBI-lC':0,'dT-wF':0},belt=.09,beltR=.07,winTop=.14,wsSide=.16,wsTop=.15,cowlO=.08,cowlI=.12,sailUp=.09,sailLo=.06,hoodSide=.05,hoodFront=.12,lampTop=.05,mFlap=.03,flapF=.03,lampOut=.014,tongueLo=.035,tongueUp=.03,lip=.035,vane=.03,vent=.014,arch1=.012,arch2=.02,archR1=.012,archR2=.012,archR3=.02,strip1=.1,strip2=.1,strip3=.1,strip4=.1,strip5=.1,stripR=.08,scoop=.03,panTop=.02,bumLo=.05,tail1=.04,tail2=.05,recLo=.01,recF=.05,sillF=.03,sillR=.01,triRe=.05,mNose=.008,mGlass=.05,mRoof=.03,mHood=.03,channel=.02)
HOLD=dict(**{'hC-lI':0,'lBI-lC':0,'dT-wF':12,'doorF':12},belt=20,beltR=25,mNose=15,mGlass=6,mRoof=6,mHood=0,wsTop=8,hoodFront=12,wsSide=20,winTop=30)
from net import Net,unit,resample,normals
from curves import CAM,SIDE,PT,project,px,CROP
from scipy.spatial import cKDTree
found=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'lines.json'))); L={k:np.array(v) for k,v in found['lines'].items()}; cw=np.array(found['width'])
def warp(P):
    # the photos say less about how wide it is than about anything else; the maker says 2.029 m
    P=np.array(P,float); x=np.abs(P[...,0]); t=np.clip((x-.5)/.45,0,1); d=.036-.016*np.clip((P[...,2]+1.45)/2.9,0,1); P[...,0]+=np.sign(P[...,0])*d*t*t*(3-2*t); return P
L['wsTop']=np.array([(.604,1.204,-.492),(.5,1.222,-.512),(.35,1.236,-.530),(.2,1.243,-.538),(.08,1.245,-.5405),(0,1.245,-.541)])
def calm(q,deg):
    s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q,axis=0),axis=1))]; s=s/s[-1]*2-1; w=np.ones(len(q)); w[[0,-1]]=20; return np.stack([np.polynomial.chebyshev.chebval(s,np.polynomial.chebyshev.chebfit(s,q[:,k],deg,w=w)) for k in range(3)],1)
for k,d in dict(winTop=4,wsSide=3,belt=4,beltR=2,sailLo=2,sailUp=4).items(): L[k]=calm(L[k],d)
L={k:warp(v) for k,v in L.items()}; PT={k:warp(v) for k,v in PT.items()}
def wide_(z,y): z,y=np.broadcast_arrays(np.asarray(z,float),np.asarray(y,float)); y=y-.6; return np.stack([np.ones_like(z),z,z**2,z**3,z**4,y,y*y,y*z,y*z*z],-1)@cw
def wide(z,y): w=wide_(z,y); return warp(np.stack([w,0*w,np.broadcast_to(z,w.shape)],-1))[...,0]
def near(P,q): return int(((P-np.array(q))**2).sum(1).argmin())
def skin(h=.024,sil=True,rounds=7):
    n=Net(h); A=lambda name,i=0: L[name][i]; m=lambda *v: np.mean(v,0)
    n.joint(cH=(0,.579,-2.375),hC=m(A('hoodSide'),A('hoodFront')),lI=A('lampTop'),lT=m(A('lampTop',-1),A('lampOut')),lB=m(A('lampOut',-1),A('lampEnd')),lBI=m(A('lampEnd',-1),A('tongueLo')),
        lC=m(A('lip'),A('vane')),cLip=(0,.422,-2.555),tg=m(A('tongueLo',-1),A('tongueUp')),vE=A('vane',-1),vS=A('vent'),lR=A('vent',-1),aF=A('archF'),dT=PT['dfTop']*0+[.850,.815,-.80],wF=m(A('winTop'),A('belt')),
        wB=m(A('wsSide'),A('cowl')),cC=A('cowl',-1)*[0,1,1],wT=m(A('wsSide',-1),A('wsTop')),cT=A('wsTop',-1)*[0,1,1],wRT=A('winTop',-1),wRL=m(A('belt',-1),A('beltR')),sB=m(A('beltR',-1),A('sailLo',-1)),sT=m(A('sailUp'),A('sailLo')),
        tT=m(A('tailUp'),PT['tailT']),tB=m(A('panTop',-1),A('tailLo'),A('scoop',-1)),pI=m(A('panTop'),A('bumLo',-1)),bB=m(A('archR'),A('bumLo')),kT=A('archR',-1),sF=A('archF',-1),
        rT=A('recF'),rB=A('recF',-1),yF=A('recLo'),tR=m(A('triRe'),A('triBo',-1)),tTr=A('triRe',-1),tA=A('triFr'),tF=A('triFr',-1))
    J=n.J
    cw_=L['cowl']; i=near(cw_,A('hoodSide',-1)); n.joint(hE=cw_[i])
    af=L['archF']; k=np.where(af[:,2]>-1.3)[0]; j=k[near(af[k],PT['dfBot'])]; n.joint(dB=af[j])
    ar=L['archR']; k=np.where(ar[:,2]>1.3)[0]; q=k[near(ar[k],A('stripRe'))]; k=np.where(ar[:,2]<1.3)[0]; s=k[near(ar[k],A('strip',-1))]; n.joint(rS=ar[q],aS=ar[s])
    st=L['strip']; iT=near(st,J['rT']); iY=near(st,J['yF']); iA=near(st,J['tA']); iR=near(st,J['tTr'])
    n.joint(rT=st[iT],yF=st[iY],tA=st[iA],tTr=st[iR],stF=st[0])
    tu=L['tailUp']; ix=near(tu,PT['segT']); n.joint(sX=tu[ix],lJ=L['sailUp'][-1]); 
    C=n.curve
    C('hoodFront','hC','cH',L['hoodFront']); C('hoodSide','hC','hE',L['hoodSide'],crease=True); C('cowlO','wB','hE',cw_[:i+1],crease=True); C('cowlI','hE','cC',cw_[i:],crease=True)
    C('hC-lI','hC','lI'); C('lampTop','lI','lT',L['lampTop'],crease=True,h=.02); C('lampOut','lT','lB',L['lampOut'],crease=True,h=.02); C('lampEnd','lB','lBI',L['lampEnd'],crease=True); C('lBI-lC','lBI','lC')
    C('tongueLo','lBI','tg',L['tongueLo'],crease=True,h=.02); C('tongueUp','tg','lI',L['tongueUp'],crease=True,h=.02); C('lip','lC','cLip',L['lip'],crease=True); C('vane','lC','vE',L['vane'],crease=True); C('vE-vS','vE','vS',crease=True)
    C('vent','vS','lR',L['vent'],crease=True); C('lR-aF','lR','aF',crease=True); C('arch1','aF','dB',af[:j+1],crease=True); C('arch2','dB','sF',af[j:],crease=True)
    df=np.vstack([[J['dT']],L['doorF2']]); C('doorF','dB','dT',df[::-1]); C('dT-wF','dT','wF',[J['dT'],[.846,.838,-.92],J['wF']],crease=False); C('foot','wF','wB',crease=True)
    # the middle of the car
    C('mNose','cLip','cH',[J['cLip'],(0,.436,-2.578),(0,.462,-2.584),(0,.49,-2.567),(0,.515,-2.525),(0,.54,-2.475),J['cH']],w=12)
    C('mHood','cH','cC',[(0,.579,-2.375),(0,.645,-2.2),(0,.705,-2.0),(0,.76,-1.8),(0,.82,-1.6),(0,.867,-1.46)],w=0)
    C('mGlass','cC','cT',[J['cC'],(0,.935,-1.28),(0,.991,-1.13),(0,1.075,-.944),(0,1.147,-.79),(0,1.216,-.58),J['cT']],w=6)
    C('wsSide','wB','wT',L['wsSide']); C('wsTop','wT','cT',L['wsTop'])
    C('winTop','wF','wRT',L['winTop'],crease=True); C('belt','wF','wRL',L['belt'],crease=True); C('beltR','wRL','sB',L['beltR'],crease=True); C('pillarB','wRL','wRT',crease=True); C('wRT-sT','wRT','sT',crease=True)
    C('sailLo','sT','sB',L['sailLo'],crease=True); C('sailUp','sT','lJ',L['sailUp'],crease=True); C('lipJ','lJ','sX',crease=True)
    C('tail1','tT','sX',tu[:ix+1],crease=True); C('tail2','sX','mT',tu[ix:],crease=True) if False else None
    n.joint(cU=(0,.958,2.285)); C('tail2','sX','cU',tu[ix:],crease=True); n.joint(cJ=(0,1.0,1.70)); C('flapF','lJ','cJ',[J['lJ'],(.25,.992,1.71),(0,1.0,1.70)],crease=True); C('mFlap','cJ','cU',[(0,1.0,1.70),(0,.985,1.9),(0,.965,2.12),(0,.958,2.285)],w=6)
    C('tailSide','tT','tB',[J['tT'],PT['tailB'],J['tB']],crease=True); 
    C('strip1','stF','rT',st[:iT+1]); C('strip2','rT','yF',st[iT:iY+1],crease=True); C('strip3','yF','tA',st[iY:iA+1],crease=True); C('strip4','tA','tTr',st[iA:iR+1],crease=True); C('strip5','tTr','aS',st[iR:])
    C('stripR','rS','tB',L['stripRe'])
    C('archR1','bB','rS',ar[:q+1],crease=True); C('archR2','rS','aS',ar[q:s+1],crease=True); C('archR3','aS','kT',ar[s:],crease=True)
    C('scoop','pI','tB',L['scoop'],crease=True); C('panTop','pI','tB',L['panTop'],crease=True); C('bumLo','bB','pI',L['bumLo'],crease=True)
    C('recF','rT','rB',L['recF'],crease=True); C('recLo','yF','rB',L['recLo'],crease=True); C('sillF','sF','rB',L['sillF'],crease=True); C('sillR','kT','tR',L['sillR'],crease=True); C('triRe','tR','tTr',L['triRe'],crease=True)
    # the front fender's edge along the channel beside the hood: below the hood's own edge
    hs=n.C['hoodSide'][2]; t=np.linspace(0,1,len(hs)); deep=np.interp(t,[0,.2,.38,.55,.72,.88,1],[0,.004,.030,.055,.045,.015,0]); inn=np.interp(t,[0,.2,.55,.9,1],[0,.004,.022,.01,0])
    out=unit(np.cross(np.gradient(hs,axis=0),[0,1,0])); out*=np.sign(out[:,:1]); fl=hs-np.c_[0*t,deep,0*t]-out*inn[:,None]
    C('channel','hC','hE',fl,crease=True)
    n.patch('paint',['hC-lI','lampTop','lampOut','lampEnd','lBI-lC','vane','vE-vS','vent','lR-aF','arch1','doorF','dT-wF','foot','cowlO','-channel'],(.6,.62,-.5),name='fender')
    n.patch('paint',['channel','-hoodSide'],(.8,.4,-.4),h=.02,name='channel')
    n.patch('paint',['-hoodFront','hC-lI','-tongueUp','-tongueLo','lBI-lC','lip','mNose'],(.25,.62,-.75),h=.02,name='nose')
    n.patch('paint',['hoodFront','mHood','-cowlI','-hoodSide'],(.05,.9,-.42),h=.013,name='hood')
    n.patch('glass',['-cowlI','-cowlO','wsSide','wsTop','-mGlass'],(.1,.85,-.5),name='windshield')
    n.joint(cR=(0,1.20,.95),cS=(0,.985,2.0)); 
    C('mRoof','cT','cJ',[J['cT'],(0,1.281,-.33),(0,1.293,-.1),(0,1.295,.1),(0,1.288,.35),(0,1.262,.6),(0,1.225,.85),(0,1.17,1.1),(0,1.11,1.35),(0,1.045,1.58),J['cJ']],w=6)
    n.patch('roof',['-wsTop','-wsSide','-foot','winTop','wRT-sT','sailUp','flapF','-mRoof'],(.25,.97,0),name='roof')
    n.patch('paint',['lipJ','tail2','-mFlap','-flapF'],(0,1,.05),name='flap')
    n.patch('paint',['-dT-wF','-doorF','arch2','sillF','-recF','strip2','strip3','strip4','strip5','-archR2','stripR','-tailSide','tail1','-lipJ','-sailUp','sailLo','-beltR','-belt'],(.72,.68,.12),name='side')
    n.patch('paint',['strip5','archR3','sillR','triRe'],(1,.05,.05),name='quarter')
    n.patch('paint',['archR1','stripR','-scoop','-bumLo'],(.62,.1,.78),name='corner')
    n.patch('paint',['scoop','-panTop'],(.3,.5,.81),h=.02,name='scoop')
    n.patch('sideglass',['belt','pillarB','-winTop'],(.8,.6,0),name='window')
    n.patch('quarterglass',['beltR','-sailLo','-wRT-sT','-pillarB'],(.8,.6,0),name='rearwindow')
    # where lines alone leave it open
    for x,y,z in ((.10,.462,-2.582),(.20,.460,-2.570),(.30,.458,-2.538),(.38,.462,-2.492),(.46,.470,-2.435)): n.soft.append((np.array([x,y,z]),14.))
    n.bend=BEND; n.weights.update({k:v for k,v in HOLD.items()})
    return n
SIL=dict(
 S=[('s2',[(100,130),(200,105),(312,90),(450,73),(600,70),(750,72),(900,80),(1000,92),(1100,112),(1200,140),(1352,190)],'top'),('s3',[(130,85),(250,145),(350,185),(420,213)],'top'),
    ('s3',[(500,212),(600,208),(700,210),(800,222),(870,248),(940,285),(985,310)],'fender'),('s3',[(1240,480),(1270,500),(1290,540),(1285,575)],'nose'),
    ('s1',[(1000,312),(900,315),(800,322),(700,335),(600,347),(520,362),(420,378)],'rear'),('s1',[(340,575),(300,625),(258,670)],'corner')],
 F=[('f',[(12,760),(20,680),(27,620),(36,560),(50,520),(75,485),(110,455),(150,420),(185,400),(230,396),(280,400),(325,409)],'fender')],
 A2=[('a2~',[(60,740),(90,640),(130,560),(175,490),(240,430),(320,375),(400,348),(470,341),(540,345)],'fender'),('b2',[(1060,225),(1100,222),(1160,232),(1220,255),(1250,280),(1275,320),(1300,390),(1310,440)],'rear')],
 B2=[('c2~',[(60,680),(100,540),(130,480),(200,410),(280,360),(340,335),(400,328),(460,330)],'fender')],
 A1=[('a1~',[(780,120),(870,128),(960,155),(1060,210),(1150,280),(1210,360),(1250,430)],'fender'),('a1~',[(1300,515),(1330,570),(1355,620),(1360,650)],'nose'),('b1',[(250,205),(180,208),(120,220),(85,240),(60,290),(38,350),(30,420)],'rear')],
 R1=[('q1',[(1345,255),(1400,255),(1440,270),(1465,300),(1480,330)],'fender')],
 R2=[('q2',[(60,265),(90,250),(120,245),(150,250)],'fender'),('r2~',[(1190,480),(1220,530),(1250,585)],'corner')])
WHERE=dict(top=('roof','windshield'),fender=('fender',),nose=('nose',),rear=('side',),corner=('corner','side'))
def silhouettes(net,weight=9.):
    """what the skin's outline should be in the photos"""
    masks={}
    for k,v in WHERE.items():
        ids=np.unique(net.F[np.isin(net.pid,[i for i,p in enumerate(net.patches) if p['name'] in v])]); masks[k]=ids[net.V[ids,0]<.13] if k=='top' else ids
    def f(X,FF,n):
        rows=[]; N=normals(X,FF)
        for photo,ls in SIL.items():
            c=CAM[photo]; from scipy.spatial.transform import Rotation as Ro; R=Ro.from_rotvec(c[:3]).as_matrix(); foc=np.exp(c[6])
            for crop,pts,where in ls:
                nearside=-1 if crop.endswith('~') else 1; ph,P=px(crop.rstrip('~'),pts); ids=masks[where]; s=SIDE[photo]*nearside; Y=X[ids]*[s,1,1]; q=Y@R.T+c[3:6]; U=np.c_[foc*q[:,0]/q[:,2]+c[7],foc*q[:,1]/q[:,2]+c[8]]
                P=resample(np.c_[P,0*P[:,0]],9)[:,:2]; t=np.gradient(P,axis=0); m=unit(np.c_[t[:,1],-t[:,0]]); mid=U.mean(0)
                if ((P-mid)*m).sum(1).mean()<0: m=-m
                for p,o in zip(P,m):
                    a=(U-p)@o; along=np.abs((U-p)@np.array([-o[1],o[0]])); k=along<9
                    if not k.any(): continue
                    j=np.where(k)[0][a[k].argmax()]; 
                    if abs(a[j])>60: continue
                    # how the picture moves with this corner, along o
                    z=q[j,2]; g=foc/z*(o[0]*(R[0]-q[j,0]/z*R[2])+o[1]*(R[1]-q[j,1]/z*R[2])); g=g*[s,1,1]; gn=np.linalg.norm(g); m3=g/gn; rows.append((ids[j],m3,X[ids[j]]@m3-a[j]/gn,weight))
        f.err=[]; return rows
    return f
