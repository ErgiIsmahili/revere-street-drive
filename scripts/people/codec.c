// Decoders for EXT_meshopt_compression (vertex and triangle streams) plus a skin-aware mesh simplifier.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
typedef uint8_t u8; typedef uint32_t u32;
static const u8* group(const u8*d,u8*o,int bl){
  if(bl==0){memset(o,0,16);return d;} if(bl==3){memcpy(o,d,16);return d+16;}
  int bits=bl==1?2:4,per=8/bits; const u8*v=d+16/per; u8 s=(1<<bits)-1;
  for(int i=0;i<16;i+=per){u8 b=*d++;for(int k=0;k<per;k++){u8 e=b>>(8-bits);b<<=bits;*o++=e==s?*v++:e;}} return v;}
int dec_vertex(u8*dst,int count,int size,const u8*buf,int len){
  if((buf[0]&0xf0)!=0xa0) return -1; if(buf[0]&15) return -2;
  const u8*d=buf+1; int tail=size<32?32:size; u8 last[256]; memcpy(last,buf+len-size,size);
  int bs=(8192/size)&~15; if(bs>256)bs=256; u8 tmp[256+16];
  for(int off=0;off<count;off+=bs){int n=count-off<bs?count-off:bs,al=(n+15)&~15;
    for(int k=0;k<size;k++){const u8*h=d;d+=(al/16+3)/4;for(int i=0;i<al;i+=16)d=group(d,tmp+i,(h[i/64]>>((i/16%4)*2))&3);
      u8 p=last[k];for(int i=0;i<n;i++){u8 z=tmp[i];p+=(z>>1)^-(z&1);dst[(off+i)*size+k]=p;}}
    memcpy(last,dst+(off+n-1)*size,size);} (void)tail; return 0;}
static u32 rd(const u8**d,u32 last){u32 r=0,s=0;for(;;){u8 b=*(*d)++;r|=(u32)(b&127)<<s;s+=7;if(b<128)break;}return last+((r>>1)^-(int)(r&1));}
int dec_index(u32*o,int count,const u8*buf,int len){
  if((buf[0]&0xf0)!=0xe0) return -1; int fm=(buf[0]&15)>=1?13:15; u32 E[16][2],V[16];memset(E,-1,sizeof E);memset(V,-1,sizeof V);int eo=0,vo=0;u32 next=0,last=0;
  const u8*c=buf+1,*d=c+count/3,*aux=buf+len-16;
  #define PE(x,y) (E[eo][0]=x,E[eo][1]=y,eo=(eo+1)&15)
  #define PV(x,q) (V[vo]=x,vo=(vo+(q))&15)
  for(int i=0;i<count;i+=3){u8 t=*c++;u32 a,b,k;
    if(t<0xf0){int fe=t>>4,fc=t&15;a=E[(eo-1-fe)&15][0];b=E[(eo-1-fe)&15][1];
      if(fc<fm){k=fc==0?next:V[(vo-1-fc)&15];next+=fc==0;PV(k,fc==0);}else{k=last=fc!=15?last+(fc-(fc^3)):rd(&d,last);PV(k,1);} PE(k,b);PE(a,k);}
    else if(t<0xfe){u8 x=aux[t&15];int fb=x>>4,fc=x&15;a=next++;b=fb==0?next:V[(vo-fb)&15];next+=fb==0;k=fc==0?next:V[(vo-fc)&15];next+=fc==0;PV(a,1);PV(b,fb==0);PV(k,fc==0);PE(b,a);PE(k,b);PE(a,k);}
    else{u8 x=*d++;int fa=t==0xfe?0:15,fb=x>>4,fc=x&15;if(!x)next=0;a=fa==0?next++:0;b=fb==0?next++:V[(vo-fb)&15];k=fc==0?next++:V[(vo-fc)&15];
      if(fa==15)last=a=rd(&d,last);if(fb==15)last=b=rd(&d,last);if(fc==15)last=k=rd(&d,last);PV(a,1);PV(b,fb==0||fb==15);PV(k,fc==0||fc==15);PE(b,a);PE(k,b);PE(a,k);}
    o[i]=a;o[i+1]=b;o[i+2]=k;} return 0;}

// --- Edge-collapse simplifier. Works on welded positions; vertices on UV seams move together.
typedef struct{double q[10];}Q;
static void addp(Q*q,double a,double b,double c,double d,double w){double v[4]={a,b,c,d};int k=0;for(int i=0;i<4;i++)for(int j=i;j<4;j++)q->q[k++]+=w*v[i]*v[j];}
static double ev(const Q*q,const float*p){double x=p[0],y=p[1],z=p[2];const double*m=q->q;return m[0]*x*x+2*m[1]*x*y+2*m[2]*x*z+2*m[3]*x+m[4]*y*y+2*m[5]*y*z+2*m[6]*y+m[7]*z*z+2*m[8]*z+m[9];}
typedef struct{double c;int a,b;}Cand; static int cmp(const void*x,const void*y){double d=((Cand*)x)->c-((Cand*)y)->c;return d<0?-1:d>0;}
// pos: per vertex; grp: welded position id; attr: nA floats per vertex (uv, weights) used as extra cost; imp: importance per vertex
int simplify(const float*pos,const int*grp,const float*attr,int nA,const float*imp,int nv,u32*idx,int nt,int target){
  int ng=0;for(int i=0;i<nv;i++)if(grp[i]>=ng)ng=grp[i]+1;
  float*gp=malloc(ng*12);int*head=malloc(ng*4),*nxt=malloc(nv*4),*wedges=calloc(ng,4);memset(head,-1,ng*4);
  for(int i=nv-1;i>=0;i--){memcpy(gp+grp[i]*3,pos+i*3,12);nxt[i]=head[grp[i]];head[grp[i]]=i;wedges[grp[i]]++;}
  Q*q=calloc(ng,sizeof(Q));
  for(int t=0;t<nt;t++){float*a=gp+grp[idx[t*3]]*3,*b=gp+grp[idx[t*3+1]]*3,*c=gp+grp[idx[t*3+2]]*3;double u[3],v[3],n[3];for(int i=0;i<3;i++){u[i]=b[i]-a[i];v[i]=c[i]-a[i];}
    n[0]=u[1]*v[2]-u[2]*v[1];n[1]=u[2]*v[0]-u[0]*v[2];n[2]=u[0]*v[1]-u[1]*v[0];double l=sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]);if(l<1e-14)continue;for(int i=0;i<3;i++)n[i]/=l;double d=-(n[0]*a[0]+n[1]*a[1]+n[2]*a[2]);for(int k=0;k<3;k++)addp(q+grp[idx[t*3+k]],n[0],n[1],n[2],d,l);}
  int*remap=malloc(nv*4);u8*lock=malloc(ng);
  int*st=malloc((ng+1)*4),*adj=malloc(nt*3*4);
  while(nt>target){
    // triangle fans per group
    memset(st,0,(ng+1)*4);for(int i=0;i<nt*3;i++)st[grp[idx[i]]+1]++;for(int i=0;i<ng;i++)st[i+1]+=st[i];int*pp=malloc(ng*4);memcpy(pp,st,ng*4);for(int t=0;t<nt;t++)for(int k=0;k<3;k++)adj[pp[grp[idx[t*3+k]]]++]=t;free(pp);
    Cand*C=malloc(nt*6*sizeof(Cand));int nc=0;
    for(int t=0;t<nt;t++)for(int k=0;k<3;k++)for(int dir=0;dir<2;dir++){int va=idx[t*3+(dir?(k+1)%3:k)],vb=idx[t*3+(dir?k:(k+1)%3)];int a=grp[va],b=grp[vb];if(a==b)continue;
      // every live wedge of a must have a partner wedge of b through an edge (keeps UV seams intact)
      Q s=q[a];for(int i=0;i<10;i++)s.q[i]+=q[b].q[i];double e=fabs(ev(&s,gp+b*3));double len=0;for(int i=0;i<3;i++){double d=gp[a*3+i]-gp[b*3+i];len+=d*d;}
      double ad=0;for(int i=0;i<nA;i++){double d=attr[va*nA+i]-attr[vb*nA+i];ad+=d*d;}
      C[nc].c=(e+1e-4*len*len+ad*len*0.02)*imp[va];C[nc].a=va;C[nc].b=vb;nc++;}
    qsort(C,nc,sizeof(Cand),cmp);for(int i=0;i<nv;i++)remap[i]=i;memset(lock,0,ng);int removed=0,goal=nt-target,did=0;
    for(int i=0;i<nc&&removed<goal&&i<nc/3+64;i++){int va=C[i].a,vb=C[i].b,a=grp[va],b=grp[vb];if(lock[a]||lock[b])continue;
      // pair wedges of a with wedges of b along shared edges
      int wa[32],wb[32],nw=0,ok=1;
      for(int j=st[a];j<st[a+1]&&ok;j++){int t=adj[j];int ia=-1,ib=-1;for(int k=0;k<3;k++){int v=idx[t*3+k];if(grp[v]==a)ia=v;if(grp[v]==b)ib=v;}int f=-1;for(int k=0;k<nw;k++)if(wa[k]==ia)f=k;if(f<0){if(nw==32){ok=0;break;}wa[nw]=ia;wb[nw]=ib;nw++;}else if(ib>=0){if(wb[f]<0)wb[f]=ib;else if(wb[f]!=ib)ok=0;}}
      for(int k=0;k<nw;k++)if(wb[k]<0)ok=0; if(!ok)continue;
      // no flipped or sliver triangles
      int rem=0;for(int j=st[a];j<st[a+1]&&ok;j++){int t=adj[j];int hasb=0;for(int k=0;k<3;k++)if(grp[idx[t*3+k]]==b)hasb=1;if(hasb){rem++;continue;}
        float*P[3],*N[3];for(int k=0;k<3;k++){int g=grp[idx[t*3+k]];P[k]=gp+g*3;N[k]=g==a?gp+b*3:P[k];}double n0[3],n1[3];for(int z=0;z<2;z++){float**p=z?N:P;double*n=z?n1:n0,u[3],v[3];for(int i=0;i<3;i++){u[i]=p[1][i]-p[0][i];v[i]=p[2][i]-p[0][i];}n[0]=u[1]*v[2]-u[2]*v[1];n[1]=u[2]*v[0]-u[0]*v[2];n[2]=u[0]*v[1]-u[1]*v[0];}
        double d=n0[0]*n1[0]+n0[1]*n1[1]+n0[2]*n1[2],l0=sqrt(n0[0]*n0[0]+n0[1]*n0[1]+n0[2]*n0[2]),l1=sqrt(n1[0]*n1[0]+n1[1]*n1[1]+n1[2]*n1[2]);if(d<0.35*l0*l1||l1<1e-13)ok=0;}
      // link condition: a and b share exactly the vertices opposite their common edge
      if(ok){int sh=0,seen[64],ns=0;for(int j=st[a];j<st[a+1];j++)for(int k=0;k<3;k++){int g=grp[idx[adj[j]*3+k]];if(g==a||g==b)continue;int s=0;for(int z=0;z<ns;z++)if(seen[z]==g)s=1;if(!s&&ns<64)seen[ns++]=g;}
        for(int z=0;z<ns;z++){int f=0;for(int j=st[b];j<st[b+1]&&!f;j++)for(int k=0;k<3;k++)if(grp[idx[adj[j]*3+k]]==seen[z])f=1;sh+=f;}if(sh>rem)ok=0;}
      if(!ok||rem==0)continue;
      for(int k=0;k<nw;k++)remap[wa[k]]=wb[k];for(int i2=0;i2<10;i2++)q[b].q[i2]+=q[a].q[i2];
      for(int j=st[a];j<st[a+1];j++)for(int k=0;k<3;k++)lock[grp[idx[adj[j]*3+k]]]=1;for(int j=st[b];j<st[b+1];j++)for(int k=0;k<3;k++)lock[grp[idx[adj[j]*3+k]]]=1;
      removed+=rem;did++;}
    int w=0;for(int t=0;t<nt;t++){u32 a=remap[idx[t*3]],b=remap[idx[t*3+1]],c=remap[idx[t*3+2]];if(grp[a]==grp[b]||grp[b]==grp[c]||grp[a]==grp[c])continue;idx[w*3]=a;idx[w*3+1]=b;idx[w*3+2]=c;w++;}
    free(C);if(!did)break;nt=w;}
  free(gp);free(head);free(nxt);free(wedges);free(q);free(remap);free(lock);free(st);free(adj);return nt;}
