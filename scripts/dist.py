"""윈도우 설치 파일 만들기 (리눅스·맥·윈도우에서 실행 가능)

필요한 것: Node 22+, Python 3, NSIS 3(makensis)
  python scripts/dist.py            →  dist/heungeol-setup.exe
"""
import json, os, shutil, subprocess, tempfile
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


with tempfile.TemporaryDirectory() as tmp:
    for x in ['app', 'extension', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']:
        s = os.path.join(ROOT, x)
        shutil.copytree(s, f'{tmp}/{x}') if os.path.isdir(s) else shutil.copy(s, tmp)
    run = lambda *a: subprocess.run(a, cwd=tmp, check=True)
    run(npm, 'install', '--os=win32', '--cpu=x64', '--ignore-scripts', '--no-audit', '--no-fund')
    prune(f'{tmp}/node_modules')
    run(npx, '-y', 'electron-builder@26.18.0', '--win', 'dir', '--x64')
    os.makedirs(f'{ROOT}/dist', exist_ok=True)
    subprocess.run(['makensis', '-V2', '-INPUTCHARSET', 'UTF8', f'-DVER={VER}', f'-DSRC={tmp}/dist/win-unpacked', f'-DOUT={ROOT}/dist/heungeol-setup.exe', 'setup.nsi'], cwd=f'{ROOT}/build', check=True)
print('완료: dist/heungeol-setup.exe')
