// Behind "Play Limbfall.cmd": packs the game if that is needed, serves it on this PC only and opens the browser. NO_BROWSER=1 leaves the browser closed, for tests.
import { build, preview } from 'vite';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 5317, page = 'dist/index.html'; // always the same address, because the browser keeps the settings per address
const show = url => { console.log(`\n  Limbfall is at ${url}`); if (!process.env.NO_BROWSER) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', windowsHide: true }); };
const newest = dir => readdirSync(dir, { recursive: true }).reduce((t, f) => Math.max(t, statSync(`${dir}/${f}`).mtimeMs), 0);
const running = async port => { try { return (await (await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1500) })).text()).includes('<title>Limbfall</title>'); } catch { return false; } };

if (await running(PORT)) { show(`http://localhost:${PORT}/`); console.log('  It was already running, so this only opens it again.\n  This window closes by itself.'); setTimeout(() => process.exit(0), 3000); }
else {
  if (!existsSync(page) || Math.max(newest('src'), statSync('index.html').mtimeMs) > statSync(page).mtimeMs) {
    console.log('\n  Getting the game ready. This takes a few seconds and happens only after a change.');
    try { await build({ logLevel: 'error' }); } catch (e) { if (!existsSync(page)) throw e; console.log('  The newest version could not be packed, so you get the last one that worked.'); }
  }
  const server = await preview({ logLevel: 'error', preview: { port: PORT, host: 'localhost' } }); // the next free port if another program has this one
  show(server.resolvedUrls.local[0]);
  console.log('\n  Keep this window open while you play.\n  Close it when you are done.\n');
}
