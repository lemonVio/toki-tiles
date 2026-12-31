// Exercise the tarball outside the checkout, with no user session directories.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'toki-pack-'));
const npm = (args, cwd) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
  {cwd, encoding:'utf8', stdio:['ignore','pipe','inherit']});
try {
  const [pkg] = JSON.parse(npm(['pack','--json','--pack-destination',tmp], process.cwd()));
  const files = pkg.files.map(file => file.path);
  for (const name of ['dist/app.html','dist/THIRD_PARTY_NOTICES.txt','LICENSE','plugin.json',
    'docs/images/dashboard-light.png','docs/images/dashboard-dark.png']) {
    assert.ok(files.includes(name), 'Missing ' + name);
  }
  const windowsFiles = files.filter(name => name.startsWith('dist/windows/'));
  const expected = fs.existsSync('dist/windows/Toki Tiles.exe') ? [
    'Toki Tiles.exe', 'Toki Tiles.exe.config', 'NOTICE.txt', 'LICENSE.txt',
    ...['Core', 'WinForms', 'Wpf'].map(lib => 'Microsoft.Web.WebView2.' + lib + '.dll'),
    ...['arm64', 'x64', 'x86'].map(arch => 'runtimes/win-' + arch + '/native/WebView2Loader.dll'),
  ] : [];
  assert.deepEqual(windowsFiles.sort(), expected.map(file => 'dist/windows/' + file).sort());
  for (const name of files) {
    assert.doesNotMatch(name, /(^|\/)(\.env|\.toki-webview|prefs\.json|signature-user\.json|signature.*\.(svg|png)|toki-cache.*|previews|imports|.*\.(sqlite|jsonl|log))($|\/)/i);
  }
  fs.writeFileSync(path.join(tmp,'package.json'), '{"private":true}');
  npm(['install','--offline','--ignore-scripts','--no-audit','--no-fund','./'+pkg.filename], tmp);
  const root = path.join(tmp, 'node_modules', pkg.name);
  const cli = path.join(root, 'bin/toki-tiles.mjs');
  const version = execFileSync(process.execPath, [cli,'--version'], {cwd:tmp,encoding:'utf8'});
  assert.equal(version.trim(),pkg.version);
  const notices = fs.readFileSync(path.join(root,'dist/THIRD_PARTY_NOTICES.txt'),'utf8');
  assert.ok(notices.includes('@modelcontextprotocol/ext-apps '));
  const { startWebServer } = await import(pathToFileURL(path.join(root, 'src/server/web.mjs')));
  const server = await startWebServer({dataDir:tmp, overrides:{homeDir:tmp}});
  try {
    const page = await fetch(server.url);
    assert.equal(page.status,200);
    assert.match(await page.text(), /id="chart-inner"/);
    const data = await fetch(new URL('/api/data',server.url));
    assert.equal(data.status,200);
    assert.equal((await data.json()).stats.totalTokens,0);
  } finally {
    await server.close();
  }
  console.log('Verified offline install, CLI and empty dashboard:',pkg.filename,files.length,'files');
} finally {
  fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
}
