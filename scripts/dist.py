"""윈도우 설치 파일 만들기 (리눅스·맥·윈도우에서 실행 가능)

필요한 것: Node 22+, Python 3, NSIS 3(makensis)
  python scripts/dist.py            →  dist/heungeol-setup.exe
"""
import glob, hashlib, json, os, shutil, subprocess, tempfile, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VER = json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf8'))['version']
npm, npx = ('npm.cmd', 'npx.cmd') if os.name == 'nt' else ('npm', 'npx')


def rm(p):
    shutil.rmtree(p) if os.path.isdir(p) else os.path.exists(p) and os.remove(p)


def prune(nm):
    """윈도우 x64 CPU 실행에 쓰지 않는 파일 덜어내기"""
    ort = os.path.join(nm, 'onnxruntime-node/bin/napi-v6')
    for x in ['darwin', 'linux', 'win32/arm64', 'win32/x64/DirectML.dll', 'win32/x64/dxcompiler.dll', 'win32/x64/dxil.dll']:
        rm(os.path.join(ort, x))
    web = os.path.join(nm, 'onnxruntime-web/dist')
    for f in os.listdir(web):
        if f.endswith(('.wasm', '.map')) or (f.startswith('ort.') and not f.startswith('ort.node')):
            rm(os.path.join(web, f))
    tf = os.path.join(nm, '@huggingface/transformers')
    for f in os.listdir(tf + '/dist'):
        if 'node' not in f:
            rm(f'{tf}/dist/{f}')
    for x in ['onnxruntime-web/lib', '@img/sharp-wasm32', '@sglkc/kuromoji/demo', '@sglkc/kuromoji/example', '@huggingface/transformers/src']:
        rm(os.path.join(nm, x))


def official(exe):
    """실행 파일을 Electron 공식 배포본 그대로 되돌린다.
    이름과 아이콘을 새로 입히면 세상에 하나뿐인 파일이 되어 백신이 처음 보는 프로그램으로 의심한다."""
    ver = json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf8'))['devDependencies']['electron']
    name = f'electron-v{ver}-win32-x64.zip'
    home = os.path.expanduser('~')
    found = [z for d in [os.environ.get('ELECTRON_CACHE'), os.environ.get('electron_config_cache'), f'{home}/.cache/electron', f'{home}/AppData/Local/electron/Cache', f'{home}/Library/Caches/electron'] if d for z in glob.glob(f'{d}/**/{name}', recursive=True)]
    if not found:
        raise SystemExit(f'{name}을 찾지 못했습니다. electron-builder가 내려받은 위치를 ELECTRON_CACHE로 알려 주세요.')
    data = zipfile.ZipFile(found[0]).read('electron.exe')
    with open(exe, 'wb') as f:
        f.write(data)
    print('electron.exe SHA-256', hashlib.sha256(data).hexdigest())


with tempfile.TemporaryDirectory() as tmp:
    for x in ['app', 'extension', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']:
        s = os.path.join(ROOT, x)
        shutil.copytree(s, f'{tmp}/{x}') if os.path.isdir(s) else shutil.copy(s, tmp)
    run = lambda *a: subprocess.run(a, cwd=tmp, check=True)
    run(npm, 'install', '--os=win32', '--cpu=x64', '--ignore-scripts', '--no-audit', '--no-fund')
    prune(f'{tmp}/node_modules')
    run(npx, '-y', 'electron-builder@26.18.0', '--win', 'dir', '--x64')
    official(f'{tmp}/dist/win-unpacked/heungeol.exe')
    shutil.copy(f'{ROOT}/build/icon.ico', f'{tmp}/dist/win-unpacked/heungeol.ico')
    os.makedirs(f'{ROOT}/dist', exist_ok=True)
    subprocess.run(['makensis', '-V2', '-INPUTCHARSET', 'UTF8', f'-DVER={VER}', f'-DSRC={tmp}/dist/win-unpacked', f'-DOUT={ROOT}/dist/heungeol-setup.exe', 'setup.nsi'], cwd=f'{ROOT}/build', check=True)
print('완료: dist/heungeol-setup.exe')
