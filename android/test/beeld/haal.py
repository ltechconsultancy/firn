# Haalt layoutlib (Googles tekenaar van echte Android-schermen) en Paparazzi (Apache 2.0) naar een cachemap, ongeveer 480 MB. Alleen voor beelden op de server,
# gaat niet mee in de app. Gebruik: python3 haal.py <map>
import urllib.request, xml.etree.ElementTree as X, sys, os, re, concurrent.futures as cf
R=['https://dl.google.com/dl/android/maven2/','https://repo1.maven.org/maven2/']; N={'m':'http://maven.apache.org/POM/4.0.0'}
def get(p):
    for r in R:
        try: return urllib.request.urlopen(r+p,timeout=60).read()
        except Exception: pass
P={}
def pom(g,a,v):
    k=(g,a,v)
    if k in P: return P[k]
    b=get(f"{g.replace('.','/')}/{a}/{v}/{a}-{v}.pom")
    if not b: P[k]=None; return None
    t=X.fromstring(b); f=lambda e,n:(e.findtext('m:'+n,None,N) or '').strip()
    props={c.tag.split('}')[1]:(c.text or '').strip() for c in (t.find('m:properties',N) if t.find('m:properties',N) is not None else [])}
    mg={}; pr=t.find('m:parent',N)
    if pr is not None:
        q=pom(f(pr,'groupId'),f(pr,'artifactId'),f(pr,'version'))
        if q: props={**q[1],**props}; mg.update(q[2])
    props.update({'project.version':v,'project.groupId':g,'version':v})
    sub=lambda s:re.sub(r'\$\{([^}]+)\}',lambda m:props.get(m[1],m[0]),re.sub(r'\$\{([^}]+)\}',lambda m:props.get(m[1],m[0]),s))
    for d in t.findall('m:dependencyManagement/m:dependencies/m:dependency',N):
        G,A,V=sub(f(d,'groupId')),sub(f(d,'artifactId')),sub(f(d,'version'))
        if f(d,'scope')=='import':
            q=pom(G,A,V)
            if q: mg={**q[2],**mg}
        else: mg[(G,A)]=V
    D=[]
    for d in t.findall('m:dependencies/m:dependency',N):
        if f(d,'scope') in('test','provided','system') or f(d,'optional')=='true': continue
        G,A=sub(f(d,'groupId')),sub(f(d,'artifactId')); D.append((G,A,sub(f(d,'version')) or mg.get((G,A),''),f(d,'type'),f(d,'classifier')))
    P[k]=(D,props,mg,f(t,'packaging')); return P[k]
def ver(v): return [int(x) if x.isdigit() else -1 for x in re.split(r'[.\-]',v)]
best={}; OUT=sys.argv[1]; os.makedirs(OUT+'/jars',exist_ok=True)
todo=[('app.cash.paparazzi','paparazzi','2.0.0-alpha05','','')]
while todo:
    g,a,v,t,c=todo.pop(0); v=v.strip('[]').split(',')[0]
    if (g,a) in best and ver(best[(g,a)][0])>=ver(v): continue
    q=pom(g,a,v); best[(g,a)]=(v,c)
    if q: todo+=q[0]
def dl(i):
    (g,a),(v,c)=i; s=f'-{c}' if c else ''
    if 'layoutlib-runtime'==a: s='-linux'
    b=get(f"{g.replace('.','/')}/{a}/{v}/{a}-{v}{s}.jar")
    if b: open(f'{OUT}/jars/{a}-{v}.jar','wb').write(b); return a,v,len(b)
    b=get(f"{g.replace('.','/')}/{a}/{v}/{a}-{v}.aar"); 
    if b:
        import zipfile,io; z=zipfile.ZipFile(io.BytesIO(b)); 
        if 'classes.jar' in z.namelist(): open(f'{OUT}/jars/{a}-{v}.jar','wb').write(z.read('classes.jar'))
    return a,v,len(b or b'')
with cf.ThreadPoolExecutor(6) as e:
    tot=0
    for a,v,n in e.map(dl,best.items()): tot+=n; print(a,v,n)
print(len(best),tot//1000000,'MB')

import zipfile, io
V=best[('com.android.tools.layoutlib','layoutlib')][0]
for a,s,d in(('layoutlib-runtime','-linux','rt'),('layoutlib-resources','','res')):
    zipfile.ZipFile(io.BytesIO(get(f'com/android/tools/layoutlib/{a}/{V}/{a}-{V}{s}.jar'))).extractall(f'{OUT}/{d}')
