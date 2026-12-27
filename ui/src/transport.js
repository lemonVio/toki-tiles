import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

export function createTransport({ onData, onHostContext }) {
  const isIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  let mode = isIframe ? 'mcp' : 'http';
  let mcpApp = null;

  function detectBrowserTheme() {
    const prefersDark =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : true;
    return { theme: prefersDark ? 'dark' : 'light' };
  }

  async function init() {
    if (mode === 'mcp') {
      mcpApp = new App({ name: 'toki-tiles', version: '0.1.0' }, {});
      mcpApp.ontoolinput = () => onData(null);
      mcpApp.ontoolresult = (result) => {
        if (result?.structuredContent) onData(result.structuredContent);
      };
      mcpApp.onhostcontextchanged = (ctx) => {
        onHostContext(ctx || {});
      };

      try {
        await mcpApp.connect();
        const ctx = mcpApp.getHostContext() || {};
        onHostContext(ctx);
        return;
      } catch {
        mode = 'http';
      }
    }

    onHostContext(detectBrowserTheme());
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => onHostContext(detectBrowserTheme());
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', listener);
      else if (typeof mq.addListener === 'function') mq.addListener(listener);
    }

    if (typeof window.EventSource === 'function') {
      const es = new window.EventSource('/api/events');
      const closeEs = () => {
        try {
          es.close();
        } catch {
          // ignore
        }
      };
      window.addEventListener('beforeunload', closeEs);
      window.addEventListener('pagehide', closeEs);
    }
  }

  function applyTheme(hostContext) {
    const scheme = hostContext?.theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.colorScheme = scheme;
    if (mode === 'mcp' && hostContext?.theme) {
      applyDocumentTheme(hostContext.theme);
    }
    if (mode === 'mcp' && hostContext?.styles?.variables) {
      applyHostStyleVariables(hostContext.styles.variables);
    }
  }

  async function fetchData({ range, source, filter, recordedOnly }) {
    if (mode === 'mcp' && mcpApp) {
      const res = await mcpApp.callServerTool({
        name: 'get_tiles_data',
        arguments: { range, source, recordedOnly, filter },
      });
      return res?.structuredContent || null;
    }

    const params = new URLSearchParams();
    if (filter) params.set('filter', '1');
    if (recordedOnly) params.set('recorded', '1');
    if (range) params.set('range', range);
    if (source) params.set('source', source);
    const resp = await fetch(`/api/data?${params.toString()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  async function savePrefs(patch) {
    if (mode === 'mcp' && mcpApp) {
      await mcpApp.callServerTool({
        name: 'save_preferences',
        arguments: patch,
      });
      return;
    }

    await fetch('/api/prefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  }

  async function exportPng({ pngBase64, filename }) {
    if (mode === 'mcp' && mcpApp) {
      const res = await mcpApp.callServerTool({
        name: 'export_share_card',
        arguments: { pngBase64, filename },
      });
      return res?.structuredContent || null;
    }

    const resp = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pngBase64, filename }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  return {
    get mode() {
      return mode;
    },
    init,
    applyTheme,
    fetchData,
    savePrefs,
    exportPng,
  };
}
