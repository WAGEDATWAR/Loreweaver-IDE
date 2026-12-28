import os, pathlib, subprocess, zipfile, shutil, glob
home = pathlib.Path.home()
app = home/'workspace/loreweaver-ide/app'
sdk = home/'workspace/toolchains/android-sdk'
bt = sdk/'build-tools/35.0.0'
work = pathlib.Path('/tmp/apk-manual'); shutil.rmtree(work, ignore_errors=True); (work/'classes').mkdir(parents=True)
env = dict(os.environ); env['JAVA_HOME']=str(home/'workspace/toolchains/jdk-21.0.13.1+2')
javac = str(home/'workspace/toolchains/jdk-21.0.13.1+2/bin/javac')
# dependency jars: transformed AAR classes + module jars (exclude AGP/build tooling)
jars=[]
for p in glob.glob(str(home/'workspace/toolchains/gradle-home-clean/caches/8.11.1/transforms/*/transformed/*/jars/classes.jar'))+glob.glob(str(home/'workspace/toolchains/gradle-home-clean/caches/8.11.1/transforms/*/transformed/*/jars/libs/*.jar')):
    jars.append(p)
for p in glob.glob(str(home/'workspace/toolchains/gradle-home-clean/caches/modules-2/files-2.1/**/*.jar'), recursive=True):
    rel=p.split('files-2.1/')[-1]
    if rel.startswith(('androidx.','org.jetbrains.kotlin/kotlin-stdlib','org.jetbrains.kotlinx/','org.jetbrains/annotations','org.checkerframework','com.google.code.findbugs','com.google.flatbuffers','com.google.guava/listenablefuture')) and 'databinding' not in rel:
        jars.append(p)

# concurrent-futures jar was never downloaded by Gradle; fetch it
import urllib.request
cf=work/'concurrent-futures-1.1.0.jar'
urllib.request.urlretrieve('https://dl.google.com/dl/android/maven2/androidx/concurrent/concurrent-futures/1.1.0/concurrent-futures-1.1.0.jar', cf)
jars.append(str(cf))
lf=work/'listenablefuture-1.0.jar'
urllib.request.urlretrieve('https://repo.maven.apache.org/maven2/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.jar', lf)
jars.append(str(lf))
# runtime-only AARs Gradle never transformed: extract classes.jar + libs directly
transformed={pathlib.Path(j).parent.parent.name for j in jars}
aar_dir=work/'aar-jars'; aar_dir.mkdir(exist_ok=True)
for aar in glob.glob(str(home/'workspace/toolchains/gradle-home-clean/caches/modules-2/files-2.1/androidx*/**/*.aar'), recursive=True):
    name=pathlib.Path(aar).stem
    if name in transformed: continue
    with zipfile.ZipFile(aar) as z:
        for n in z.namelist():
            if n=='classes.jar' or (n.startswith('libs/') and n.endswith('.jar')):
                out=aar_dir/(name+'-'+pathlib.Path(n).name)
                out.write_bytes(z.read(n)); jars.append(str(out)); print('aar jar', out.name)

# dedupe module jars by group/artifact keeping highest version path
best={}
for j in jars:
    if 'files-2.1/' in j:
        rel=j.split('files-2.1/')[-1]; key='/'.join(rel.split('/')[:2])
        if key not in best or j>best[key]: best[key]=j
    else:
        best[j]=j
jars=sorted(best.values())
print(len(jars),'dependency jars')
rjar = app/'android/app/build/intermediates/compile_and_runtime_not_namespaced_r_class_jar/debug/processDebugResources/R.jar'
android_jar = sdk/'platforms/android-35/android.jar'
cp = ':'.join([str(android_jar), str(rjar)]+jars)
sources=[]
for base in [app/'node_modules/@capacitor/android/capacitor/src/main/java', app/'android/app/src/main/java']:
    sources += [str(p) for p in base.rglob('*.java')]
print(len(sources),'java sources')
subprocess.run([javac,'-source','17','-target','17','-cp',cp,'-d',str(work/'classes')]+sources, check=True, env=env)
# d8
dexdir = work/'dex'; dexdir.mkdir()

# --- Generate correct R classes (AAR stub R fields are zeroed; AGP rewrites them) ---
import re, collections
base = app/'android/app/build/intermediates'
values={}; arrays={}
for line in (base/'runtime_symbol_list/debug/processDebugResources/R.txt').read_text().splitlines():
    m=re.match(r'int (\w+) (\S+) (0x[0-9a-fA-F]+)', line)
    if m: values[(m.group(1),m.group(2))]=m.group(3); continue
    m=re.match(r'int\[\] styleable (\S+) \{([^}]*)\}', line)
    if m: arrays[m.group(1)]=[v.strip() for v in m.group(2).split(',') if v.strip()]
# every package that ships an R stub gets a full-symbol R with real values
all_fields=[(t,n) for (t,n) in values]+[('styleable',n) for n in arrays]
packages={}
for j in jars:
    with zipfile.ZipFile(j) as z:
        for n in z.namelist():
            if n.endswith('/R.class') or n=='R.class':
                pkg=n[:-len('/R.class')].replace('/','.') if '/' in n else ''
                if pkg: packages[pkg]=all_fields
packages['sh.loreweaver.ide']=all_fields
rsrc=work/'rsrc'; rsrc.mkdir(exist_ok=True)
for pkg, fields in packages.items():
    by_type=collections.defaultdict(list)
    for t,n in fields: by_type[t].append(n)
    out=[f'package {pkg};','public final class R {']
    for t,names in sorted(by_type.items()):
        out.append(f'  public static final class {t} {{')
        for n in names:
            if t=='styleable' and n in arrays:
                out.append(f'    public static final int[] {n} = new int[] {{ {", ".join(arrays[n])} }};')
            elif (t,n) in values:
                out.append(f'    public static final int {n} = {values[(t,n)]};')
        out.append('  }')
    out.append('}')
    d=rsrc/pathlib.Path(pkg.replace('.','/')); d.mkdir(parents=True,exist_ok=True)
    (d/'R.java').write_text('\n'.join(out))
print('generated R for', len(packages),'packages')
rclasses=work/'rclasses'; rclasses.mkdir(exist_ok=True)
subprocess.run([javac,'-d',str(rclasses)]+[str(f) for f in rsrc.rglob('R.java')], check=True, env=env)
r_jar=work/'R-generated.jar'
with zipfile.ZipFile(r_jar,'w') as z:
    for f in rclasses.rglob('*.class'): z.write(f, str(f.relative_to(rclasses)))
# strip stub R classes from dependency jars
cleaned=[]
for j in jars:
    cj=work/('clean-'+pathlib.Path(j).parent.parent.name+'-'+pathlib.Path(j).name)
    with zipfile.ZipFile(j) as zin, zipfile.ZipFile(cj,'w') as zout:
        for item in zin.infolist():
            if re.search(r'(^|/)R(\$[^/]*)?\.class$', item.filename): continue
            zout.writestr(item, zin.read(item.filename))
    cleaned.append(str(cj))
jars=cleaned

classes_jar=work/'classes.jar'
with zipfile.ZipFile(classes_jar,'w') as z:
    for f in (work/'classes').rglob('*.class'):
        z.write(f, str(f.relative_to(work/'classes')))
inputs=[str(classes_jar), str(rjar)]+jars
subprocess.run([str(bt/'d8'),'--lib',str(android_jar),'--min-api','26','--output',str(dexdir)]+inputs, check=True, env=env)
print('dex:', [p.name for p in dexdir.iterdir()])
# package: start from linked resources .ap_
ap = app/'android/app/build/intermediates/linked_resources_binary_format/debug/processDebugResources/linked-resources-binary-format-debug.ap_'
unsigned = work/'unsigned.apk'
assets = app/'android/app/src/main/assets'
with zipfile.ZipFile(ap) as zin, zipfile.ZipFile(unsigned,'w',zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        zout.writestr(item, zin.read(item.filename))
    for dex in sorted(dexdir.glob('*.dex')):
        zout.write(dex, dex.name)
    for p in assets.rglob('*'):
        if p.is_file():
            zout.write(p, 'assets/'+str(p.relative_to(assets)))
    # merge META-INF/services from dependency jars
    services={}
    for j in jars:
        try:
            with zipfile.ZipFile(j) as zj:
                for n in zj.namelist():
                    if n.startswith('META-INF/services/'):
                        services.setdefault(n,set()).update(zj.read(n).decode(errors='ignore').splitlines())
        except Exception: pass
    for n,lines in services.items():
        zout.writestr(n, '\n'.join(sorted(l for l in lines if l.strip()))+'\n')
print('unsigned', unsigned.stat().st_size)
# align + sign
aligned = work/'aligned.apk'
subprocess.run([str(bt/'zipalign'),'-f','4',str(unsigned),str(aligned)], check=True, env=env)
ks = home/'workspace/toolchains/debug.keystore'
if not ks.exists():
    subprocess.run([str(home/'workspace/toolchains/jdk-21.0.13.1+2/bin/keytool'),'-genkeypair','-keystore',str(ks),'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US'], check=True, env=env, capture_output=True)
import sys
out = home/'workspace/loreweaver-ide/your_files'/(sys.argv[1] if len(sys.argv)>1 else 'Loreweaver_IDE_debug.apk')
subprocess.run([str(bt/'apksigner'),'sign','--ks',str(ks),'--ks-pass','pass:android','--key-pass','pass:android','--out',str(out),str(aligned)], check=True, env=env)
subprocess.run([str(bt/'apksigner'),'verify','--print-certs',str(out)], check=True, env=env)
print('APK', out, out.stat().st_size)
