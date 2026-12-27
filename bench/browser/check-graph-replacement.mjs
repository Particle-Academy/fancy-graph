// Finite loopback-only browser check; uses an existing Playwright, never installs one.
// PLAYWRIGHT_MODULE=<package path> GRAPH_SWAP_RESULTS=<directory> node bench/browser/check-graph-replacement.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.env.GRAPH_SWAP_RESULTS ?? resolve(here, "../results/graph-replacement"));
await mkdir(output, { recursive: true });
const bundle = await build({ entryPoints: [resolve(here, "graph-replacement.tsx")], bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
const html = '<!doctype html><html><head><link rel="icon" href="data:,"><style>body{margin:0;background:#111}#root{width:640px;height:400px}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>';
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/fixture.js" ? "text/javascript" : "text/html");
  res.end(req.url === "/fixture.js" ? bundle.outputFiles[0].contents : html);
});
let browser;
const diagnostics = [];
const results = { checks: [], diagnostics, cases: [] };
let phase = "start";
const check = (name, condition) => { assert.ok(condition, name); results.checks.push(name); };
try {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  browser = await chromium.launch({ headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  results.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on("console", (m) => { if (["warning", "error"].includes(m.type())) diagnostics.push({ phase, type: m.type(), text: m.text() }); });
  page.on("pageerror", (e) => diagnostics.push({ phase, type: "pageerror", text: e.message }));
  const graph = (ids, color, group, size) => ({ nodes: ids.map((id) => ({ id, color, group, size })), links: [] });
  for (const mode of ["2d", "3d"]) {
    phase = `${mode}:mount`;
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => !!window.graphReplacement);
    await page.evaluate(([m, d]) => window.graphReplacement.mount(m, d), [mode, graph(["a", "b"], "#ff0000", "old", 8)]);
    await page.waitForFunction(() => window.graphReplacement.ready());
    await page.evaluate(() => window.graphReplacement.pinCamera());
    const initial = await page.evaluate(() => window.graphReplacement.read());
    check(`${mode}: initial red pixel`, initial.nodes[0].center[0] > initial.nodes[0].center[1] + 50);
    for (const [name, next, channel] of [
      ["grow", graph(["a", "b", "c"], "#00ff00", "grown", 18), 1],
      ["same-count", graph(["x", "y", "z"], "#0000ff", "replaced", 25), 2],
    ]) {
      phase = `${mode}:${name}`;
      await page.evaluate((d) => window.graphReplacement.update(d), next);
      const actual = await page.evaluate(() => window.graphReplacement.read());
      results.cases.push({ mode, name, ...actual });
      check(`${phase}: current ids`, JSON.stringify(actual.nodes.map((n) => n.id)) === JSON.stringify(next.nodes.map((n) => n.id)));
      for (const n of actual.nodes) {
        check(`${phase}:${n.id}: center color`, n.center[channel] > Math.max(...n.center.slice(0, 3).filter((_, i) => i !== channel)) + 50);
        check(`${phase}:${n.id}: radius interior color`, n.inside[channel] > Math.max(...n.inside.slice(0, 3).filter((_, i) => i !== channel)) + 30);
        check(`${phase}:${n.id}: outside radius`, n.outside.slice(0, 3).every((c) => Math.abs(c - 17) <= 2));
      }
      check(`${phase}: larger radius`, actual.nodes[0].radius > initial.nodes[0].radius * 1.5);
      await page.screenshot({ path: resolve(output, `${mode}-${name}.png`) });
    }
    phase = `${mode}:unchanged`;
    const before = await page.evaluate(() => window.graphReplacement.read());
    await page.evaluate(() => window.graphReplacement.unchanged());
    const after = await page.evaluate(() => window.graphReplacement.read());
    check(`${phase}: layout count`, after.layouts === before.layouts);
    check(`${phase}: camera`, JSON.stringify(after.camera) === JSON.stringify(before.camera));
    check(`${phase}: positions`, JSON.stringify(after.nodes) === JSON.stringify(before.nodes));
    await page.evaluate(() => window.graphReplacement.destroy());
  }
  // Reading real WebGL pixels synchronously can produce this Chromium
  // performance diagnostic. Keep every occurrence in the receipt and stdout;
  // errors and all other warnings still fail the check.
  check("no errors or unexpected warnings", diagnostics.every((m) => m.type === "warning" && /^\[\.WebGL-.*\]GL Driver Message .*GPU stall due to ReadPixels/.test(m.text)));
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((done, reject) => server.close((e) => e ? reject(e) : done()));
  results.teardown = { browserClosed: !browser?.isConnected(), serverClosed: !server.listening };
  await writeFile(resolve(output, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
}
console.log(JSON.stringify({ browser: results.browser, checks: results.checks.length, diagnostics, teardown: results.teardown }));
