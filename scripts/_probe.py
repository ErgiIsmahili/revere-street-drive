import sys; sys.path.insert(0,'scripts')
from play_common import *
from playwright.sync_api import sync_playwright
JS="""async () => { const c=document.createElement('canvas'); const gl=c.getContext('webgl2'); const e=gl.getExtension('KHR_parallel_shader_compile'); const out={ext:!!e,renderer:gl.getParameter(gl.RENDERER)};
 if(!e) return out; const mk=(i)=>{const p=gl.createProgram();const s=(t,src)=>{const h=gl.createShader(t);gl.shaderSource(h,src);gl.compileShader(h);gl.attachShader(p,h)};
 s(gl.VERTEX_SHADER,'#version 300 es\\nin vec3 a;void main(){gl_Position=vec4(a,1.);}');s(gl.FRAGMENT_SHADER,'#version 300 es\\nprecision highp float;out vec4 o;void main(){float q=0.;for(int i=0;i<'+(20+i)+';i++)q+=sin(q+float(i));o=vec4(q);}');gl.linkProgram(p);return p};
 const t=performance.now();const ps=[];for(let i=0;i<20;i++)ps.push(mk(i));out.made=performance.now()-t;const done=[];while(performance.now()-t<6000&&done.length<20){for(const p of ps)if(!done.includes(p)&&gl.getProgramParameter(p,e.COMPLETION_STATUS_KHR))done.push(p);await new Promise(r=>setTimeout(r,10))}
 out.done=done.length;out.ms=performance.now()-t;const t2=performance.now();for(const p of ps)gl.getProgramParameter(p,gl.LINK_STATUS);out.link=performance.now()-t2;out.after=ps.filter(p=>gl.getProgramParameter(p,e.COMPLETION_STATUS_KHR)).length;return out }"""
with sync_playwright() as p:
    for safari in (True, False):
        b = launch(p, safari=safari); page = b.new_context(**IPHONE).new_page(); page.goto(serve(ROOT) + 'README.md'); print('safari' if safari else 'chrome', page.evaluate(JS)); b.close()
    b = launch(p, safari=True); page = b.new_context(**IPHONE).new_page(); page.set_default_timeout(200000)
    page.add_init_script("""(()=>{const P=WebGL2RenderingContext.prototype;const g=P.getProgramParameter,l=P.linkProgram;const L=window.__log={links:0,asks:0,yes:new Set(),first:0,last:0};P.linkProgram=function(p){L.links++;L.first||=performance.now();return l.call(this,p)};P.getProgramParameter=function(p,n){const r=g.call(this,p,n);if(n===0x91B1){L.asks++;if(r){L.yes.add(p);L.last=performance.now()}}return r}})()""")
    page.goto(serve(ROOT / 'dist') + '?bench=1&quality=low&phone=1')
    for i in range(60):
        page.wait_for_timeout(1000); r = page.evaluate("()=>[Math.round(performance.now()),__log.links,__log.asks,__log.yes.size,Math.round(__log.first),Math.round(__log.last),!!(window.__revereBench&&__revereBench.ready)]"); print(r, flush=True)
        if r[-1]: break
    b.close()
