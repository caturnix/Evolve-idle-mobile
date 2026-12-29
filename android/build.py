"""Build a signed, offline APK from the checked-out Evolve web source."""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MODULES = HERE / 'node_modules'
SDK_TOOLS = '35.0.0'
PACKAGE = 'org.local.evolve.beta15'
BACKUP_JAVA = ['BackupBridge.java', 'BackupStore.java']
WEB_FILES = ['wiki-mobile.css', 'wiki-mobile.js', 'navigation.js']
APP_FILES = BACKUP_JAVA + WEB_FILES + ['backups.js', 'AndroidManifest.xml', 'GameActivity.java', 'res/drawable/launcher.xml',
             'build.py', 'package.json', 'package-lock.json', 'device.css', 'device.js', 'README.md']


def run(*args, cwd=ROOT):
    subprocess.run([str(a) for a in args], check=True, cwd=cwd)


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise SystemExit(f'Web source changed. Check the Android integration near {old!r}.')
    return text.replace(old, new)


def localize_html(assets, page, cache):
    html = (ROOT / page).read_text(encoding='utf-8')

    def library(match):
        url, expected = match.groups()
        name = url.rsplit('/', 1)[-1]
        file = cache / name
        if not file.exists():
            data = subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '60', url])
        else:
            data = file.read_bytes()
        if base64.b64encode(hashlib.sha384(data).digest()).decode() != expected:
            raise SystemExit(f'Integrity check failed for {name}. Remove {file} and retry.')
        file.write_bytes(data)
        (assets / 'lib' / name).write_bytes(data)
        return f'<script src="lib/{name}"></script>'

    html = re.sub(r'<script src="(https://unpkg\.com/[^"]+)" integrity="sha384-([^"]+)"[^>]*></script>', library, html)
    html = re.sub(r'<link [^>]*fonts\.googleapis\.com[^>]*>', '', html)
    html = re.sub(r'<script async src="https://www\.googletagmanager\.com.*?</body>', '</body>', html, flags=re.S)
    if re.search(r'<(?:script|link)\b[^>]+(?:src|href)="https?://', html):
        raise SystemExit(f'Check external dependencies in {page}.')
    extra = '<script>function gtag(){}</script><script src="navigation.js"></script>'
    if page == 'index.html':
        extra += '<link rel="stylesheet" href="device.css"><script src="device.js"></script>'
        extra += '<script src="evolve/save-codec.js"></script><script src="backups.js"></script>'
    elif page == 'wiki.html':
        extra += '<meta name="viewport" content="width=device-width, initial-scale=1">'
        extra += '<link rel="stylesheet" href="wiki-mobile.css"><script src="wiki-mobile.js"></script>'
    (assets / page).write_text(replace_once(html, '</head>', extra + '</head>'), encoding='utf-8')


def web(work, assets, cache):
    # Build in a temporary tree. Never package arbitrary files from the working directory.
    source = assets / 'source'
    for rel in ['src/**/*.js', 'src/**/*.less', 'build*.js', 'package*.json', 'index.html', 'wiki.html']:
        for file in ROOT.glob(rel):
            dst = source / file.relative_to(ROOT)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, dst)
    for rel in APP_FILES:
        dst = source / 'android' / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(HERE / rel, dst)
    for pattern in ['LICENSE', 'evolved*.ico', 'font/*', 'strings/*.json', 'lib/*',
                    'evolve/evolve.js']:
        for file in ROOT.glob(pattern):
            if file.is_file() and file.suffix.lower() in ('', '.ico', '.css', '.js', '.json', '.png',
                                                         '.woff', '.woff2', '.eot', '.ttf', '.svg'):
                dst = assets / file.relative_to(ROOT)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(file, dst)
    for name in WEB_FILES + ['device.js', 'device.css', 'backups.js']:
        shutil.copyfile(HERE / name, assets / name)
    for page in ['index.html', 'wiki.html']:
        localize_html(assets, page, cache)

    # Keep the original sources in the APK and adapt a separate copy before bundling.
    shutil.copytree(source / 'src', work / 'src')
    index = work / 'src/index.js'
    js = index.read_text(encoding='utf-8')
    js = replace_once(js, 'saveExportFile(){', 'saveExportFile(){ if (window.DeviceSave) return window.exportDocument();')
    start = js.rindex('<div class="importExport">', 0, js.index('@click="driveSave"'))
    end = js.index('<div class="reset">', start)
    js = js[:start] + '''<div class="importExport">
            <button class="button" id="localImport" type="button">Import save file</button>
            <button class="button" id="aboutAndroid" type="button">About this build</button>
        </div>
        ''' + js[end:]
    index.write_text(js, encoding='utf-8')
    panels = work / 'src/mobilePanels.js'
    # Retain the local pin preferences of Android builds 3 and 4.
    panels.write_text(replace_once(panels.read_text(encoding='utf-8'),
                                  'evolve.mobile.pinned', 'evolve.android.pinned'), encoding='utf-8')
    os.environ['NODE_PATH'] = str(MODULES)
    (work / 'evolve').mkdir()
    (work / 'wiki').mkdir()
    for script in ['buildEvolve.js', 'buildWiki.js', 'buildSaveCodec.js']:
        run('node', source / script, cwd=work)
    for name, src in [('evolve', 'src/evolve.less'), ('wiki', 'src/wiki/wiki.less')]:
        temp = work / 'style.css'
        run('node', MODULES / 'less/bin/lessc', work / src, temp)
        run('node', MODULES / 'csso-cli/bin/csso', '-i', temp, '-o', work / name / (name + '.css'))
        shutil.copytree(work / name, assets / name, dirs_exist_ok=True)


def sign(tools, aligned, output, keys):
    keys.mkdir(parents=True, exist_ok=True, mode=0o700)
    store, password = keys / 'local.p12', keys / 'keypass'
    if not store.exists() and not password.exists():
        with password.open('x', encoding='ascii') as f:
            f.write(secrets.token_urlsafe(36) + '\n')
        run('keytool', '-genkeypair', '-keystore', store, '-storepass:file', password,
            '-storetype', 'PKCS12', '-alias', 'local', '-keyalg', 'RSA', '-keysize', '3072',
            '-validity', '10000', '-dname', 'CN=Evolve Personal Build')
        print(f'Back up both signing files in {keys} privately.')
    if not (store.is_file() and password.is_file()):
        raise SystemExit(f'Incomplete signing files in {keys}. Restore the matching pair.')
    signer = ['java', '-jar', tools / 'lib/apksigner.jar']
    signed = aligned.parent / 'signed.apk'
    run(*signer, 'sign', '--ks', store, '--ks-pass', 'file:' + str(password),
        '--v4-signing-enabled', 'false', '--out', signed, aligned)
    run(*signer, 'verify', '--verbose', '--print-certs', signed)
    run(tools / ('zipalign.exe' if os.name == 'nt' else 'zipalign'), '-c', '4', signed)
    with ZipFile(signed) as z:
        if z.testzip() or not {'classes.dex','assets/evolve/main.js','assets/wiki/wiki.js'} <= set(z.namelist()):
            raise SystemExit('APK validation failed.')
    shutil.copyfile(signed, output)
    print(f'{output}\nSHA-256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sdk', default=os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT'))
    parser.add_argument('--key-dir', type=Path, default=Path.home() / '.evolve-android')
    parser.add_argument('--original-id', action='store_true', help='Use the original Beta APK package ID')
    parser.add_argument('--number', type=int, default=9, help='Build number for Beta 58')
    args = parser.parse_args()
    if not args.sdk or not 1 <= args.number <= 99:
        parser.error('Set ANDROID_HOME or pass --sdk, and use a build number from 1 to 99.')
    sdk = Path(args.sdk).expanduser().resolve()
    tools = sdk / 'build-tools' / SDK_TOOLS
    jar = sdk / 'platforms/android-35/android.jar'
    exe = '.exe' if os.name == 'nt' else ''
    aapt = tools / ('aapt2' + exe)
    for cmd in ['node', 'java', 'keytool', 'curl']:
        if not shutil.which(cmd):
            parser.error(f'Missing {cmd} on PATH')
    for file in [jar, aapt, tools / ('zipalign' + exe), tools / 'lib/d8.jar',
                 tools / 'lib/apksigner.jar', tools / 'core-lambda-stubs.jar', MODULES / 'esbuild/package.json']:
        if not file.is_file():
            parser.error(f'Missing {file}. See android/README.md for setup.')
    keys = args.key_dir.expanduser().resolve()
    if keys == ROOT or ROOT in keys.parents:
        parser.error('Choose a signing directory outside the checkout.')
    os.umask(0o077)
    out = HERE / 'out'
    cache = out / 'cache'
    cache.mkdir(parents=True, exist_ok=True)
    suffix = '' if args.original_id else '-Personal'
    apk = out / f'Evolve-1.5.0-Beta58-Build{args.number}{suffix}.apk'
    with tempfile.TemporaryDirectory(prefix='evolve-') as tmp:
        work = Path(tmp)
        assets = work / 'assets'
        web(work, assets, cache)
        classes, dex = work / 'classes', work / 'dex'
        classes.mkdir()
        dex.mkdir()
        activity = work / 'GameActivity.java'
        activity.write_text(replace_once((HERE / activity.name).read_text(encoding='utf-8'),
                                         'Beta 58 · Build 9', f'Beta 58 · Build {args.number}'), encoding='utf-8')
        run('java', '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-encoding', 'UTF-8',
            '-proc:none', '-source', '8', '-target', '8', '-bootclasspath',
            os.pathsep.join(map(str, [jar, tools / 'core-lambda-stubs.jar'])),
            '-d', classes, activity, *(HERE / name for name in BACKUP_JAVA))
        run('java', '-cp', tools / 'lib/d8.jar', 'com.android.tools.r8.D8',
            '--min-api', '26', '--release', '--lib', jar, '--output', dex, *classes.rglob('*.class'))
        manifest = work / 'AndroidManifest.xml'
        text = (HERE / manifest.name).read_text(encoding='utf-8')
        text = replace_once(text, '15005809', str(15005800 + args.number))
        text = replace_once(text, '1.5.0-beta58.9', f'1.5.0-beta58.{args.number}')
        if not args.original_id:
            text = replace_once(text, f'package="{PACKAGE}"', f'package="{PACKAGE}.personal"')
            text = replace_once(text, 'Evolve 1.5 Beta', 'Evolve Personal')
        manifest.write_text(text, encoding='utf-8')
        raw, aligned = work / 'raw.apk', work / 'aligned.apk'
        run(aapt, 'compile', '--dir', HERE / 'res', '-o', work / 'resources.zip')
        run(aapt, 'link', '-I', jar, '--manifest', manifest, '-A', assets, '-o', raw, work / 'resources.zip')
        with ZipFile(raw, 'a', ZIP_DEFLATED) as z:
            for file in dex.glob('*.dex'):
                z.write(file, file.name)
        run(tools / ('zipalign' + exe), '-f', '4', raw, aligned)
        sign(tools, aligned, apk, keys)


if __name__ == '__main__':
    main()
