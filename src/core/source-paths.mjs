import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Only local, explicitly named data roots are configurable. Do not accept
// arbitrary adapter options (environment, cache location, home, etc.).
const multiple = {
  codex:'extraCodexDirs', 'claude-code':'extraClaudeDirs',
  'claude-desktop':'claudeDesktopDirs', antigravity:'extraAntigravityDirs',
};
const single = {
  dsh:'dshSessionsDir', grok:'grokSessionsDir', 'gemini-cli':'geminiTmpDir',
  qwen:'qwenProjectsDir', pi:'piSessionsDir', vscode:'vscodeUserDir',
  copilot:'copilotSessionsDir', opencode:'opencodeDb', mimocode:'mimocodeDb',
  kimi:'kimiCodeSessionsDir', 'kimi-legacy':'kimiSessionsDir',
  openclaw:'openclawAgentsDir', zcode:'zcodeDb',
};

export function sourcePaths(dataDir, overrides) {
  const home = overrides.homeDir || os.homedir();
  const options = { kimiSessionsDir:false, kimiCodeSessionsDir:false, openclawAgentsDir:false, zcodeDb:false };
  const warnings = new Set();
  const file = dataDir && path.join(dataDir,'sources.json');
  if (file && fs.existsSync(file)) {
    try {
      const config = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
      if (!config || Array.isArray(config) || typeof config !== 'object') throw Error();
      for (const [name,value] of Object.entries(config)) {
        const many = Object.hasOwn(multiple,name);
        if (!many && !Object.hasOwn(single,name)) { warnings.add('sources:unknown key'); continue; }
        const paths = [];
        for (let location of many && Array.isArray(value) ? value : [value]) {
          if (typeof location === 'string' && /^~[\\/]/.test(location)) location = path.join(home,location.slice(2));
          if (typeof location !== 'string' || !path.isAbsolute(location) || /^[\\/]{2}/.test(location)) {
            warnings.add('sources:expected an absolute local path');
            continue;
          }
          const resolved = path.resolve(location);
          const isDb = ['opencode','mimocode','zcode'].includes(name);
          const stat = fs.statSync(resolved,{throwIfNoEntry:false});
          if (!stat || (isDb ? !stat.isFile() : !stat.isDirectory()) || resolved === path.parse(resolved).root) {
            warnings.add('sources:check '+name+' path');
            continue;
          }
          paths.push(resolved);
        }
        if (paths.length) options[many ? multiple[name] : single[name]] = many ? paths : paths[0];
      }
    } catch { warnings.add('sources:invalid or unreadable sources.json'); }
  }
  return {options:{...options,...overrides},warnings:[...warnings]};
}
