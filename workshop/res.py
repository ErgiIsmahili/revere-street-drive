"""Helper to resolve merge conflicts: res(path, fn(n, ours, theirs) -> text)"""
import re
def res(p, f):
    s=open(p).read(); n=0
    def sub(m):
        nonlocal n; n+=1; return f(n, m.group(1), m.group(2))
    s=re.sub(r'<<<<<<< HEAD\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',sub,s,flags=re.S)
    open(p,'w').write(s); print(p,n)
def readme(*names):
    """ours, plus their lines about these checks before verify:play; other changed lines are printed"""
    def f(n,a,b):
        A=[l for l in a.split('\n') if l]
        new=[l for l in b.split('\n') if any(x in l.split('`: ')[0] for x in names)]
        i=[k for k,l in enumerate(A) if 'verify:play' in l]
        i=i[0] if i else len(A)
        return '\n'.join(A[:i]+new+A[i:])+'\n'
    return f
