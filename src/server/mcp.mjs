import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createTilesService } from './tiles-service.mjs';
import { loadPrefs, resolveDataDir, savePrefs } from '../core/cache.mjs';
import { exportShareCardPng } from '../core/export.mjs';
import { formatCompactTokens, VALID_SOURCES } from '../core/utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const APP_URI = 'ui://toki-tiles/app.html';
const sourceSchema = { type:'string', enum:[...VALID_SOURCES] };

const TOOLS = [
  {
    name: 'open_tiles',
    title: 'Token Activity',
    description:
      'Open the toki-tiles multi-AI local token activity heatmap, model pool breakdown, and PNG share card viewer.',
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          description: 'Optional range: "rolling52w" (default), "all", or a 4-digit year like "2026".',
        },
        source: sourceSchema,
        recordedOnly: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['model', 'app'],
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: 'Token Activity' },
          { type: 'aux_pane', title: 'Token Activity', hideFloatingComposer: true },
        ],
      },
    },
  },
  {
    name: 'get_tiles_data',
    title: 'Get Tiles Data',
    description: 'Fetch aggregated multi-AI local token activity data for the toki-tiles UI.',
    inputSchema: {
      type: 'object',
      properties: {
        range: { type: 'string' },
        source: sourceSchema,
        recordedOnly: { type: 'boolean' },
        filter: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'save_preferences',
    title: 'Save Preferences',
    description: 'Persist toki-tiles UI preferences to local storage.',
    inputSchema: {
      type: 'object',
      properties: {
        viewMode: { type: 'string', enum: ['daily', 'weekly', 'total'] },
        range: { type: 'string' },
        source: sourceSchema,
        colorScheme: { type: 'string', enum: ['auto', 'dark', 'light'] },
        themePreset: { type: 'string', enum: ['glacier', 'celadon', 'moss', 'violet', 'sakura'] },
        customBg: { type: 'string' },
        customAccent: { type: 'string' },
        signatureInk: { type: 'object' },
        signatureInks: { type: 'object', additionalProperties: { type: 'object' } },
        savedBg: { type: 'string' },
        metrics: {type:'array',items:{type:'string'},minItems:8,maxItems:8,uniqueItems:true},
        savedAccent: { type: 'string' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'export_share_card',
    title: 'Export Share Card PNG',
    description: 'Save a rendered PNG share card to the user Downloads directory.',
    inputSchema: {
      type: 'object',
      properties: {
        pngBase64: { type: 'string' },
        filename: { type: 'string' },
      },
      required: ['pngBase64'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
];

function readAppHtml() {
  const htmlPath = path.join(PROJECT_ROOT, 'dist', 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`UI bundle missing at ${htmlPath}`);
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

export function startMcpServer({ dataDir = resolveDataDir(), skipCacheWrite = false } = {}) {
  const tiles = createTilesService({ dataDir, skipCacheWrite });
  async function handleToolCall(name, args) {
    const safeArgs = args && typeof args === 'object' ? args : {};

    if (name === 'open_tiles' || name === 'get_tiles_data') {
      const prefs = loadPrefs(dataDir);
      const range = typeof safeArgs.range === 'string' && safeArgs.range ? safeArgs.range : prefs.range;
      const source = typeof safeArgs.source === 'string' && safeArgs.source ? safeArgs.source : prefs.source;

      const data = await tiles.query({
        range,
        source,
        filter: name === 'get_tiles_data' && safeArgs.filter === true,
        recordedOnly: safeArgs.recordedOnly === true,
      });

      const summary =
        `toki-tiles (${data.range}, ${data.source}): ${formatCompactTokens(data.stats.totalTokens)} tokens across ` +
        `${data.stats.activeDays} active days (longest streak: ${data.stats.longestStreak}d; ` +
        `sources: ${data.availableSources.map((s) => `${s.label} ${formatCompactTokens(s.totalTokens)}`).join(', ')}).`;

      return {
        content: [{ type: 'text', text: summary }],
        structuredContent: {
          ...data,
          prefs: { ...prefs, range: data.range, source: data.source },
        },
      };
    }

    if (name === 'save_preferences') {
      const prefs = savePrefs(dataDir, safeArgs);
      return {
        content: [{ type: 'text', text: 'Preferences saved.' }],
        structuredContent: { prefs },
      };
    }

    if (name === 'export_share_card') {
      const saved = exportShareCardPng({
        pngBase64: safeArgs.pngBase64,
        filename: safeArgs.filename,
      });
      return {
        content: [{ type: 'text', text: `Saved PNG to ${saved.savedPath}` }],
        structuredContent: saved,
      };
    }

    return null;
  }

  async function handleRequest(req) {
    const { id, method, params } = req;
    const hasId = id !== undefined && id !== null;

    try {
      switch (method) {
        case 'initialize': {
          const protocolVersion = params?.protocolVersion || '2024-11-05';
          if (hasId) {
            sendResult(id, {
              protocolVersion,
              capabilities: { tools: {}, resources: {} },
              serverInfo: { name: 'toki-tiles', version: '0.1.0' },
            });
          }
          break;
        }
        case 'notifications/initialized':
        case 'notifications/cancelled':
          break;
        case 'ping':
          if (hasId) sendResult(id, {});
          break;
        case 'resources/list':
          if (hasId) {
            sendResult(id, {
              resources: [
                {
                  uri: APP_URI,
                  name: 'toki-tiles UI',
                  description: 'Local multi-AI token activity heatmap and model pool viewer',
                  mimeType: 'text/html;profile=mcp-app',
                },
              ],
            });
          }
          break;
        case 'resources/read': {
          if (!hasId) break;
          const uri = params?.uri;
          if (uri !== APP_URI) {
            sendError(id, -32602, `Unknown resource URI: ${String(uri)}`);
            break;
          }
          sendResult(id, {
            contents: [
              {
                uri: APP_URI,
                mimeType: 'text/html;profile=mcp-app',
                text: readAppHtml(),
                _meta: { ui: { prefersBorder: false } },
              },
            ],
          });
          break;
        }
        case 'tools/list':
          if (hasId) sendResult(id, { tools: TOOLS });
          break;
        case 'tools/call': {
          if (!hasId) break;
          const result = await handleToolCall(params?.name, params?.arguments);
          if (!result) {
            sendError(id, -32601, `Unknown tool: ${String(params?.name)}`);
            break;
          }
          sendResult(id, result);
          break;
        }
        default:
          if (hasId) sendError(id, -32601, `Method not found: ${String(method)}`);
          break;
      }
    } catch (err) {
      console.error(`[toki-tiles] error handling ${method}:`, err);
      if (hasId) {
        if (method === 'tools/call') {
          sendResult(id, { isError: true, content: [{ type: 'text', text: err?.message || String(err) }] });
        } else {
          sendError(id, -32603, err?.message || 'Internal error');
        }
      }
    }
  }

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let req;
    try {
      req = JSON.parse(trimmed);
    } catch {
      return;
    }
    queue = queue.then(() => handleRequest(req));
  });
  // On EOF, let the worker and any buffered JSON-RPC responses drain before
  // Node exits. A forced exit can cut a large heatmap response mid-line.
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startMcpServer();
}
