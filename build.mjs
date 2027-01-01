// Packt Host- und Gast-Seite jeweils in eine einzige HTML-Datei.
import { build } from 'esbuild';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
let web = '';
const css = fs.readFileSync('src/style.css', 'utf8');
for (const name of ['host', 'client']) {
  const r = await build({ entryPoints: [`src/${name}.js`], bundle: true, minify: true, write: false, format: 'iife', target: 'es2021' });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = fs.readFileSync(`src/${name}.html`, 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
  const id = createHash('sha256').update(html).digest('hex').slice(0, 10); if (name === 'client') web = id;
  fs.writeFileSync(`app/${name}.html`, html.replaceAll('@@STAND@@', id));
}
fs.mkdirSync('web', { recursive: true });
fs.copyFileSync('app/client.html', 'web/index.html');
fs.copyFileSync('app/icon.png', 'web/icon.png');
fs.writeFileSync('web/version.json', JSON.stringify({ version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version, web }) + '\n');
console.log('fertig');
