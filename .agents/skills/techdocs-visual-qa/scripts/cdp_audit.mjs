import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function parseArgs(argv)
{
  const args = {
    baseUrl: 'http://127.0.0.1:4321',
    outDir: process.cwd(),
    jsonOut: '',
    dbPath: resolve(__dirname, '../../../../.local/techdocs.db'),
    prefix: 'ui_v41_',
    cdpPort: 9237
  };

  for (let i = 0; i < argv.length; i++)
  {
    const key = argv[i];
    const next = argv[i + 1];
    if (key === '--base-url' && next)
    {
      args.baseUrl = next.replace(/\/+$/, '');
      i++;
    }
    else if (key === '--out-dir' && next)
    {
      args.outDir = resolve(next);
      i++;
    }
    else if (key === '--json-out' && next)
    {
      args.jsonOut = resolve(next);
      i++;
    }
    else if (key === '--db-path' && next)
    {
      args.dbPath = resolve(next);
      i++;
    }
    else if (key === '--prefix' && next)
    {
      args.prefix = next;
      i++;
    }
    else if (key === '--cdp-port' && next)
    {
      const parsed = Number.parseInt(next, 10);
      if (!Number.isNaN(parsed) && parsed > 0)
      {
        args.cdpPort = parsed;
      }
      i++;
    }
  }

  return args;
}

async function discoverSampleRoutesFromDb(dbPath)
{
  if (!existsSync(dbPath))
  {
    return null;
  }

  try
  {
    const libsqlEntry = resolve(__dirname, '../../../../node_modules/@libsql/client/lib-esm/node.js');
    const mod = await import(existsSync(libsqlEntry) ? pathToFileURL(libsqlEntry).href : '@libsql/client');
    const client = mod.createClient({ url: pathToFileURL(dbPath).href });

    const longTocQuery = await client.execute(`
      SELECT collection_id, slug, title, length(headings_json) AS toc_len
      FROM docs
      WHERE mode = 'article' AND headings_json IS NOT NULL
      ORDER BY CASE WHEN collection_id = 'rust' AND slug LIKE '05_%' THEN 0 ELSE 1 END, toc_len DESC
      LIMIT 1
    `);

    const elddQuery = await client.execute(`
      SELECT collection_id, slug, title
      FROM docs
      WHERE mode = 'article' AND collection_id = 'eldd' AND slug LIKE 'ch12_%'
      LIMIT 1
    `);

    const katexQuery = await client.execute(`
      SELECT collection_id, slug, title
      FROM docs
      WHERE mode = 'article' AND collection_id = 'cpp_slide' AND slug LIKE '13_1_%'
      LIMIT 1
    `);

    const toRoute = (row) => (row ? `/${row.collection_id}/${row.slug}/` : null);

    return {
      rustLong: longTocQuery.rows[0] ? { route: toRoute(longTocQuery.rows[0]) } : null,
      eldd: elddQuery.rows[0] ? { route: toRoute(elddQuery.rows[0]) } : null,
      cppTable: katexQuery.rows[0] ? { route: toRoute(katexQuery.rows[0]) } : null
    };
  }
  catch (err)
  {
    console.warn(`[cdp_audit] DB route discovery skipped: ${err?.message ?? String(err)}`);
    return null;
  }
}

function findBrowserExecutable()
{
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];

  for (const candidate of candidates)
  {
    if (existsSync(candidate))
    {
      return candidate;
    }
  }

  throw new Error('No Chromium executable found.');
}

function delay(ms)
{
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForPageTarget(port, timeoutMs = 15000)
{
  const start = Date.now();
  const listUrl = `http://127.0.0.1:${port}/json/list`;

  while (Date.now() - start < timeoutMs)
  {
    try
    {
      const res = await fetch(listUrl);
      if (res.ok)
      {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page)
        {
          return page;
        }
      }
    }
    catch
    {
      // Browser not ready yet
    }
    await delay(250);
  }

  throw new Error(`Timed out waiting for CDP page target on port ${port}.`);
}

class CdpClient
{
  constructor(wsUrl)
  {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    this.networkFailures = [];
    this.currentLabel = 'init';
  }

  async connect()
  {
    await new Promise((resolveOpen, rejectOpen) =>
    {
      const onOpen = () =>
      {
        this.ws.removeEventListener('error', onError);
        resolveOpen();
      };
      const onError = (err) =>
      {
        this.ws.removeEventListener('open', onOpen);
        rejectOpen(new Error(`CDP WebSocket error: ${err?.message ?? 'connection failed'}`));
      };
      this.ws.addEventListener('open', onOpen, { once: true });
      this.ws.addEventListener('error', onError, { once: true });
    });

    this.ws.addEventListener('message', (event) =>
    {
      let msg;
      try
      {
        msg = JSON.parse(String(event.data));
      }
      catch
      {
        return;
      }

      if (msg.id && this.pending.has(msg.id))
      {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error)
        {
          entry.reject(new Error(`${entry.method}: ${msg.error.message}`));
        }
        else
        {
          entry.resolve(msg.result);
        }
        return;
      }

      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error')
      {
        const text = (msg.params?.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ').trim();
        this.consoleErrors.push({ step: this.currentLabel, text: text.slice(0, 300) });
      }
      else if (msg.method === 'Runtime.exceptionThrown')
      {
        const desc = msg.params?.exceptionDetails?.exception?.description ?? msg.params?.exceptionDetails?.text ?? 'Unknown exception';
        this.exceptions.push({ step: this.currentLabel, text: String(desc).slice(0, 300) });
      }
      else if (msg.method === 'Network.responseReceived' && msg.params?.response?.status >= 400)
      {
        this.networkFailures.push({ step: this.currentLabel, status: msg.params.response.status, url: msg.params.response.url });
      }
    });
  }

  send(method, params = {})
  {
    const id = this.nextId++;
    return new Promise((resolveSend, rejectSend) =>
    {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression)
  {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails)
    {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'Eval failed');
    }
    return res.result?.value;
  }

  async setViewport(width, height, deviceScaleFactor, mobile)
  {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(mobile) });
  }

  async navigate(url, waitMs = 600)
  {
    let loadResolve;
    const loadPromise = new Promise((r) => { loadResolve = r; });
    const listener = (event) =>
    {
      try
      {
        const msg = JSON.parse(String(event.data));
        if (msg.method === 'Page.loadEventFired')
        {
          this.ws.removeEventListener('message', listener);
          loadResolve();
        }
      }
      catch
      {
        // ignore
      }
    };
    this.ws.addEventListener('message', listener);
    const nav = await this.send('Page.navigate', { url });
    if (nav.errorText)
    {
      this.ws.removeEventListener('message', listener);
      throw new Error(`Navigation failed for ${url}: ${nav.errorText}`);
    }
    await Promise.race([loadPromise, delay(8000)]);
    this.ws.removeEventListener('message', listener);
    await delay(waitMs);
  }

  async screenshot(filePath)
  {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(filePath, Buffer.from(res.data, 'base64'));
    return filePath;
  }

  async close()
  {
    try
    {
      this.ws.close();
    }
    catch
    {
      // ignore
    }
  }
}

async function runAudit()
{
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.outDir, { recursive: true });
  if (args.jsonOut)
  {
    mkdirSync(dirname(args.jsonOut), { recursive: true });
  }

  const probeSource = readFileSync(join(__dirname, 'dom_probe.js'), 'utf8').trim();
  const dbSamples = await discoverSampleRoutesFromDb(args.dbPath);
  const browserPath = findBrowserExecutable();
  const userDataDir = mkdtempSync(join(tmpdir(), 'techdocs-cdp-'));

  const browserProc = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${args.cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  let client = null;
  const report = {
    baseUrl: args.baseUrl,
    timestamp: new Date().toISOString(),
    removedUiCheck: {},
    probes: [],
    interactive: {},
    tabletCheck: null,
    consoleErrors: [],
    exceptions: [],
    networkFailures: [],
    screenshots: []
  };

  try
  {
    const target = await waitForPageTarget(args.cdpPort, 15000);
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Network.enable');

    const runProbe = async (label, route, viewportName, expectedTheme, shotFile) =>
    {
      client.currentLabel = label;
      const metrics = await client.eval(`(${probeSource})()`);
      const shotPath = shotFile ? join(args.outDir, `${args.prefix}${shotFile}`) : null;
      if (shotPath)
      {
        await client.screenshot(shotPath);
        report.screenshots.push(shotPath);
      }
      report.probes.push({ label, route, viewport: viewportName, expectedTheme, screenshot: shotPath, metrics });
      return metrics;
    };

    const rustRoute = dbSamples?.rustLong?.route ?? '/rust/05_collections_error_handling/';
    const elddRoute = dbSamples?.eldd?.route ?? '/eldd/ch12_video_drivers/';
    const cppRoute = dbSamples?.cppTable?.route ?? '/cpp_slide/13_1_c_data_structure_algorithm_in_c_vi/';

    // 1. Home page check (confirm no search UI)
    await client.setViewport(1440, 900, 1, false);
    await client.navigate(`${args.baseUrl}/`, 500);
    report.removedUiCheck.home = await client.eval(`({
      searchModalCount: document.querySelectorAll('#search-modal').length,
      searchOpenBtnCount: document.querySelectorAll('#btn-search-open').length,
      hubSearchBtnCount: document.querySelectorAll('#btn-hub-search').length,
      themePillsCount: document.querySelectorAll('.theme-pills').length,
      themeTriggerVisible: Boolean(document.querySelector('#btn-theme-trigger')?.getBoundingClientRect().width > 0)
    })`);
    const homeShot = join(args.outDir, `${args.prefix}1440_home.png`);
    await client.screenshot(homeShot);
    report.screenshots.push(homeShot);

    // 2. Wide Desktop 1920x1080 — Rust 05 (Native TOC + Unified Theme Popover)
    await client.setViewport(1920, 1080, 1, false);
    await client.navigate(`${args.baseUrl}${rustRoute}`, 700);
    report.removedUiCheck.article = await client.eval(`({
      searchModalCount: document.querySelectorAll('#search-modal').length,
      searchOpenBtnCount: document.querySelectorAll('#btn-search-open').length,
      tocFilterCount: document.querySelectorAll('#toc-filter-input').length,
      themePillsCount: document.querySelectorAll('.theme-pills').length,
      nativeTocVisible: Boolean(document.querySelector('.toc-right')?.getBoundingClientRect().width > 0),
      tabletTocBtnVisible: Boolean(document.querySelector('#btn-desktop-toc')?.getBoundingClientRect().width > 0)
    })`);
    await runProbe('wide-1920-paper', rustRoute, '1920x1080', 'paper', '1920_paper.png');

    // Open Theme Popover on Desktop 1920x1080
    await client.eval(`document.querySelector('#btn-theme-trigger')?.click()`);
    await delay(250);
    report.interactive.desktopThemePopoverOpen = await client.eval(`document.querySelector('#theme-popover')?.classList.contains('open') ?? false`);
    const popShot = join(args.outDir, `${args.prefix}1920_theme_popover.png`);
    await client.screenshot(popShot);
    report.screenshots.push(popShot);

    // Select Charcoal via popover click
    await client.eval(`document.querySelector('.theme-popover-item[data-theme-set="charcoal"]')?.click()`);
    await delay(250);
    await runProbe('wide-1920-charcoal', rustRoute, '1920x1080', 'charcoal', '1920_charcoal.png');

    // Switch back to Paper
    await client.eval(`document.querySelector('#btn-theme-trigger')?.click(); document.querySelector('.theme-popover-item[data-theme-set="paper"]')?.click();`);
    await delay(200);

    // 3. Desktop 1440x900 — ELDD ch12 (native TOC with thin scrollbar)
    await client.setViewport(1440, 900, 1, false);
    await client.navigate(`${args.baseUrl}${elddRoute}`, 700);
    await runProbe('desktop-1440-eldd', elddRoute, '1440x900', 'paper', '1440_eldd.png');

    // 3b. Laptop 1280x800 — Rust 05 (check 13" laptop 3-column fit)
    await client.setViewport(1280, 800, 1, false);
    await client.navigate(`${args.baseUrl}${rustRoute}`, 600);
    await runProbe('laptop-1280-paper', rustRoute, '1280x800', 'paper', '1280_paper.png');

    // 4. Tablet 960x800 — verify tablet-only #btn-desktop-toc opens sheet (no filter input)
    await client.setViewport(960, 800, 1, false);
    await client.navigate(`${args.baseUrl}${rustRoute}`, 600);
    report.tabletCheck = await client.eval(`({
      tocRightDisplay: getComputedStyle(document.querySelector('.toc-right')).display,
      tabletTocBtnVisible: Boolean(document.querySelector('#btn-desktop-toc')?.getBoundingClientRect().width > 0),
      tocFilterCount: document.querySelectorAll('#toc-filter-input').length
    })`);
    await client.eval(`document.querySelector('#btn-desktop-toc')?.click()`);
    await delay(300);
    const tabShot = join(args.outDir, `${args.prefix}960_toc_drawer.png`);
    await client.screenshot(tabShot);
    report.screenshots.push(tabShot);
    await client.eval(`document.querySelector('#btn-toc-close')?.click()`);
    await delay(200);

    // 5. Mobile 360x800 — TOC Bottom Sheet (no filter) + C++ Table
    await client.setViewport(360, 800, 2, true);
    await delay(250);
    report.interactive.mobileTabletTocHidden = await client.eval(`!(document.querySelector('#btn-desktop-toc')?.getBoundingClientRect().width > 0)`);
    await client.eval(`document.querySelector('#btn-mob-toc')?.click()`);
    await delay(300);
    const mobTocShot = join(args.outDir, `${args.prefix}360_toc_sheet.png`);
    await client.screenshot(mobTocShot);
    report.screenshots.push(mobTocShot);
    await client.eval(`document.querySelector('#btn-toc-close')?.click()`);
    await delay(200);

    await client.navigate(`${args.baseUrl}${cppRoute}`, 600);
    await client.eval(`document.querySelector('.prose table')?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await delay(250);
    await runProbe('mobile-360-cpp-table', cppRoute, '360x800', 'paper', '360_cpp_table.png');

    // Mobile 360x800 — Rust roadmap (4-col & 5-col tables)
    const rustRoadmapRoute = '/rust/00_rust_master_roadmap/';
    await client.navigate(`${args.baseUrl}${rustRoadmapRoute}`, 600);
    await client.eval(`document.querySelectorAll('.prose table')[0]?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await delay(250);
    await runProbe('mobile-360-rust-roadmap-t0', rustRoadmapRoute, '360x800', 'paper', '360_rust_roadmap_t0.png');

    await client.eval(`document.querySelectorAll('.prose table')[1]?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await delay(250);
    await runProbe('mobile-360-rust-roadmap-table', rustRoadmapRoute, '360x800', 'paper', '360_rust_roadmap_table.png');

    // Mobile 360x800 — Rust core syntax (4-col table)
    const rustCoreRoute = '/rust/01_core_syntax_cargo_memory_model/';
    await client.navigate(`${args.baseUrl}${rustCoreRoute}`, 600);
    await client.eval(`document.querySelectorAll('.prose table')[1]?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await delay(250);
    await runProbe('mobile-360-rust-core-table', rustCoreRoute, '360x800', 'paper', '360_rust_core_table.png');

    report.consoleErrors = client.consoleErrors;
    report.exceptions = client.exceptions;
    report.networkFailures = client.networkFailures;

    if (args.jsonOut)
    {
      writeFileSync(args.jsonOut, JSON.stringify(report, null, 2), 'utf8');
    }

    console.log(JSON.stringify({
      ok: true,
      removedUiCheck: report.removedUiCheck,
      tabletCheck: report.tabletCheck,
      interactive: report.interactive,
      probeCount: report.probes.length,
      screenshotCount: report.screenshots.length,
      consoleErrors: report.consoleErrors.length,
      exceptions: report.exceptions.length,
      networkFailures: report.networkFailures.length,
      jsonOut: args.jsonOut || null
    }, null, 2));
  }
  finally
  {
    if (client)
    {
      await client.close();
    }
    try
    {
      browserProc.kill();
    }
    catch
    {
      // already exited
    }
    await delay(300);
    try
    {
      rmSync(userDataDir, { recursive: true, force: true });
    }
    catch
    {
      // best-effort
    }
  }
}

runAudit().catch((err) =>
{
  console.error(err?.stack ?? String(err));
  process.exit(1);
});
