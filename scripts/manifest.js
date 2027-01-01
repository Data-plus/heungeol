// 배포 전에 실행: 앱 안 업데이트가 읽는 update.json을 만든다
const fs = require('fs'), path = require('path'); const { sha, baseOf } = require('../app/update'); const root = path.join(__dirname, '..');
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const make = () => { const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); return { version: p.version, base: baseOf(p.devDependencies.electron, p.dependencies), notes: p.notes || '', size: Object.fromEntries([...walk('app'), ...walk('extension')].sort().map((f) => [f, fs.statSync(path.join(root, f)).size])), files: Object.fromEntries([...walk('app'), ...walk('extension')].sort().map((f) => [f, sha(fs.readFileSync(path.join(root, f)))])) }; };
if (require.main === module) { const m = make(); fs.writeFileSync(path.join(root, 'update.json'), JSON.stringify(m, null, 1) + '\n'); console.log(m.version, Object.keys(m.files).length + '개 파일'); }
module.exports = { make };
