// Сборка однофайловой версии moggflow.html.
// 1) Сначала соберите бандл:  multitool-node --skill websites site.cjs bundle index.html moggflow.html
// 2) Затем этот скрипт встраивает 4 видео как data URL — файл становится самодостаточным.
// Для однофайловой версии берётся компактный набор assets/videos-preview (480p, ~200 кбит/с):
// так moggflow.html остаётся лёгким (~1,7 МБ) и открывается во встроенном просмотре.
// Если папки videos-preview нет — берутся обычные assets/videos.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const file = path.join(root, 'moggflow.html');
const previewDir = path.join(root, 'assets', 'videos-preview');
let html = fs.readFileSync(file, 'utf8');
let replaced = 0;

for (const n of [1, 2, 3, 4]) {
  const rel = 'assets/videos/' + n + '.mp4';
  const previewFile = path.join(previewDir, n + '.mp4');
  const srcFile = fs.existsSync(previewFile) ? previewFile : path.join(root, rel);
  const b64 = fs.readFileSync(srcFile).toString('base64');
  const dataUrl = 'data:video/mp4;base64,' + b64;
  for (const quote of ["'", '"']) {
    const key = quote + rel + quote;
    if (html.includes(key)) {
      html = html.split(key).join(quote + dataUrl + quote);
      replaced++;
    }
  }
}

fs.writeFileSync(file, html);
console.log('replaced video refs:', replaced, '| size MB:', (html.length / 1048576).toFixed(2));
