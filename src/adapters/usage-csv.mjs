import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { writeTextAtomic } from '../core/cache.mjs';
import path from 'node:path';
import { formatLocalDate, normalizeEpochMs, parseLocalDateKey, recordEventToBuckets } from '../core/utils.mjs';

function* rows(text) {
  const header = text.split(/\r?\n/,1)[0];
  const sep = header.includes('\t') ? '\t' : header.includes(';') ? ';' : ',';
  let quoted = false, row = [], value = '';
  for (let i=0; i<=text.length; i++) {
    const c = text[i] ?? '\n';
    if (c === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === sep || c === '\n')) {
      row.push(value.trim());
      value = '';
      if (c === '\n') { if (row.some(Boolean)) yield row; row = []; }
    } else value += c;
  }
  if (quoted) throw Error('Incomplete CSV');
}

const fields = {
  date:['date','timestamp','time','createdat','starttime','日期','时间','时间戳'],
  model:['model','modelid','modelname','模型','模型名','模型名称'],
  input:['inputtokens','prompttokens','input','输入','输入token','输入tokens','inputtokens(w/ocachewrite)','uncachedinputtokens'],
  output:['outputtokens','completiontokens','output','输出','输出token','输出tokens'],
  read:['cacheread','cachereadtokens','cachereadinputtokens','cachedtokens','cachedinputtokens','inputcachedtokens','缓存读取','缓存命中','缓存token'],
  write:['cachewrite','cachewritetokens','cachecreationinputtokens','inputtokens(w/cachewrite)','缓存写入'],
  total:['totaltokens','total','总token','总tokens','总用量'],
};

function numeric(raw) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)) throw Error('Invalid token count');
  const n = Number(raw.replaceAll(',',''));
  if (!Number.isSafeInteger(n)) throw Error('Invalid token count');
  return n;
}

function parse(text,legacy=false) {
  const lines = rows(text);
  const header = lines.next().value?.map(s=>s.toLowerCase().replace(/[\s_-]/g,'')) || [];
  const index = {};
  for (const [key,names] of Object.entries(fields)) {
    const matches = header.flatMap((name,i)=>names.includes(name) ? [i] : []);
    if (matches.length > 1) throw Error('Ambiguous column');
    if (matches.length) index[key] = matches[0];
  }
  if (!['date','model','input','output'].every(k=>k in index)) throw Error('Missing columns');
  const cursor = header[index.input] === 'inputtokens(w/ocachewrite)' || header[index.write] === 'inputtokens(w/cachewrite)';
  const exclusive = header[index.input] === 'uncachedinputtokens' || header[index.input] === 'inputtokens(w/ocachewrite)';
  const inclusive = header[index.input] === 'prompttokens' ||
    (header[index.input] === 'inputtokens' && ['cachedtokens','cachedinputtokens','inputcachedtokens'].includes(header[index.read]));
  const events = [];
  let invalid = false;
  for (const row of lines) {
    try {
      if (row.length !== header.length) throw Error();
      const date = row[index.date], model = row[index.model];
      const dayOnly = /^\d{4}-\d\d-\d\d$/.test(date);
      if (!legacy && !/^(?:\d{10}|\d{13}|\d{4}-\d\d-\d\d(?:[T ].+)?)$/.test(date)) throw Error();
      if (/^\d{4}-\d\d-\d\d/.test(date) && formatLocalDate(parseLocalDateKey(date.slice(0,10))) !== date.slice(0,10)) throw Error();
      const ms = dayOnly ? +parseLocalDateKey(date) : normalizeEpochMs(date);
      if (!ms || ms < 0 || ms > 8.64e15 || !model || model.length > 256 || /^[=+@-]|[\r\n\0]/.test(model)) throw Error();
      const input = numeric(row[index.input]), out = numeric(row[index.output]);
      const cache = numeric(row[index.read] || '0') + numeric(row[index.write] || '0');
      const base = input + out;
      const total = row[index.total] ? numeric(row[index.total]) : base + (inclusive ? 0 : cache);
      if (exclusive && total !== base + cache) throw Error('Cache missing from total');
      if (!Number.isSafeInteger(total) || (total !== base && total !== base + cache) || total < out + cache) throw Error();
      if (total) events.push([ms,model,total-out-cache,cache,out,dayOnly]);
    } catch { invalid = true; }
  }
  return {events,invalid,cursor};
}

export function importUsageCsv(dataDir,text,{preview=false,legacy=false}={}) {
  if (typeof text !== 'string') throw Error('Invalid export');
  const {events,invalid,cursor} = parse(text,legacy);
  if (invalid || !events.length) throw Error('Invalid export');
  const source = legacy || cursor ? 'cursor' : 'csv';
  const lines = ['Date,Model,Uncached Input Tokens,Cache Read,Output Tokens'];
  let total = 0;
  for (const [ms,model,input,cache,out,dayOnly] of events) {
    total += input + cache + out;
    lines.push([dayOnly ? formatLocalDate(new Date(ms)) : new Date(ms).toISOString(),
      '"' + model.replaceAll('"','""') + '"',input,cache,out].join(','));
  }
  if (!Number.isSafeInteger(total)) throw Error('Invalid total');
  const content = lines.join('\n') + '\n';
  const name = createHash('sha256').update(content).digest('hex') + '.csv';
  const file = path.join(dataDir,'imports',source,name);
  const duplicate = fs.existsSync(file);
  if (duplicate && fs.readFileSync(file,'utf8') !== content) throw Error('Existing export modified');
  if (!preview && !duplicate) writeTextAtomic(file,content);
  return {source,rows:events.length,total,duplicate};
}

export function collectUsageCsv({cache,recentCutoffMs,overrides={}}) {
  const seen = new Set(), maxCopies = new Map(), warnings = new Set(), entries = [], detected = [];
  let cacheDirty = false;
  // Old Cursor files take precedence if re-imported with a generic header.
  for (const source of ['cursor','csv']) {
    const root = (source === 'cursor' ? overrides.cursorImportDir : overrides.csvImportDir) ??
      (overrides.dataDir && path.join(overrides.dataDir,'imports',source));
    if (!root || !fs.existsSync(root)) continue;
    const entry = {key:source+':export',source,noSessions:true,daily:{},hourly:{},recentEvents:[]};
    let files;
    try { files = fs.readdirSync(root,{withFileTypes:true}); }
    catch { warnings.add(source+':directory'); continue; }
    for (const item of files) {
      if (!item.isFile() || !/\.csv$/i.test(item.name)) continue;
      if (!detected.includes(source)) detected.push(source);
      const file = path.join(root,item.name), key = 'usage-csv:' + file;
      seen.add(key);
      try {
        const {size,mtimeMs,ctimeMs} = fs.statSync(file);
        let rec = cache.files[key];
        if (!rec || rec.size !== size || rec.mtimeMs !== mtimeMs || rec.ctimeMs !== ctimeMs) {
          rec = cache.files[key] = {...parse(fs.readFileSync(file,'utf8'),source==='cursor'),size,mtimeMs,ctimeMs};
          cacheDirty = true;
        }
        if (rec.invalid) warnings.add(source+':rows');
        const local = new Map();
        for (const ev of rec.events) {
          const id = JSON.stringify(ev), count = (local.get(id)||0)+1;
          local.set(id,count);
          if (count <= (maxCopies.get(id)||0)) continue;
          maxCopies.set(id,count);
          const [ms,model,input,cached,out,dayOnly] = ev;
          recordEventToBuckets(entry.daily,entry.recentEvents,dayOnly ? Infinity : recentCutoffMs,
            ms,model,input,cached,out,dayOnly ? null : entry.hourly);
        }
      } catch { warnings.add(source+':csv'); }
    }
    if (Object.keys(entry.daily).length) entries.push(entry);
  }
  for (const key of Object.keys(cache.files)) {
    if ((key.startsWith('usage-csv:') || key.startsWith('cursor:csv:')) && !seen.has(key)) {
      delete cache.files[key]; cacheDirty = true;
    }
  }
  return {entries,detected,cacheDirty,warnings:[...warnings]};
}
