// 원본 파일은 그대로 두고 브라우저에 보낼 축소 파일만 lite/에 만듭니다.
// 실행: node tools/build_light.cjs
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
let esbuild;
try { esbuild = require('esbuild'); }
catch (e) {
  const fallback = process.env.ESBUILD_PATH;
  if (!fallback) throw new Error('esbuild가 필요합니다. esbuild를 설치하거나 ESBUILD_PATH를 지정하세요.');
  esbuild = require(path.resolve(fallback));
}
const files = ['app.js', 'firebase.js', 'ibsched.js', 'barcode.js', 'staff.js', 'staff-xlsx.js'];
fs.mkdirSync(path.join(root, 'lite'), {recursive:true});
for (const f of files) {
  const source = fs.readFileSync(path.join(root,f),'utf8');
  const out = esbuild.transformSync(source, {
    loader:'js', minify:true, charset:'utf8', legalComments:'none',
    target:'es2020', logLevel:'silent'
  }).code;
  fs.writeFileSync(path.join(root,'lite',f),out);
  console.log(f, Buffer.byteLength(source), '->', Buffer.byteLength(out));
}
