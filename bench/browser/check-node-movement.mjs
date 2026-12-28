// Existing Playwright only. A finite loopback server and one headless browser;
// both are closed even when a control fails. No browser installation.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { relative } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.env.NODE_MOVE_RESULTS ?? resolve(here, "../results/node-movement"));
await mkdir(output, { recursive: true });
const baseline = process.env.GRAPH_BASELINE_REF;
const plugins = baseline ? [{ name: "baseline-control", setup(builder) {
  builder.onLoad({ filter: /[/\\]src[/\\](?:react[/\\]GraphView\.tsx|render2d[/\\]engine\.ts)$/ }, ({ path }) => ({ loader: "tsx", contents: execFileSync("git", ["show", `${baseline}:${relative(resolve(here, "../.."), path).replaceAll("\\", "/")}`], { cwd: resolve(here, "../.."), encoding: "utf8" }) }));
} }] : [];
const bundle = await build({ entryPoints: [resolve(here, "node-movement.tsx")], bundle: true, write: false, plugins, format: "iife", platform: "browser", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/fixture.js" ? "text/javascript" : "text/html");
  res.end(req.url === "/fixture.js" ? bundle.outputFiles[0].contents : '<!doctype html><html><head><link rel="icon" href="data:,"><style>body{margin:0}#root{width:640px;height:400px}</style></head><body><div id="root"></div><button id="outside">Outside graph</button><script src="/fixture.js"></script></body></html>');
});
let browser;
const result = { checks: [], diagnostics: [], samples: [] };
let phase = "load";
const check = (name, okay) => { assert.ok(okay, name); result.checks.push(`${phase}: ${name}`); };
const near = (a, b) => Math.abs(a - b) < 0.001;
try {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  browser = await chromium.launch({ headless: true });
  result.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, hasTouch: true });
  page.on("console", (m) => { if (["warning", "error"].includes(m.type())) result.diagnostics.push({ phase, type: m.type(), text: m.text() }); });
  page.on("pageerror", (e) => result.diagnostics.push({ phase, type: "pageerror", text: e.message }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.nodeMovement);
  const read = () => page.evaluate(() => window.nodeMovement.read());
  const reset = (movable = true, extra = {}) => page.evaluate(([m, e]) => window.nodeMovement.reset(m, e), [movable, extra]);
  const moveActivity = (state) => state.activity.filter((event) => event.type === "move");
  const start = async () => { const s = await read(); await page.mouse.move(s.screen.x, s.screen.y); await page.mouse.down(); return s; };
  phase = "mouse"; await reset();
  let before = await start();
  await page.mouse.move(before.screen.x + 60, before.screen.y + 30, { steps: 4 });
  let current = await read();
  check("live graph units", near(current.position[0], -40) && near(current.position[1], 20));
  check("no callback during drag", current.moves.length === 0);
  check("no activity during drag", moveActivity(current).length === 0);
  check("camera unchanged", JSON.stringify(current.camera) === JSON.stringify(before.camera));
  check("real red pixel at moved position", current.pixel[0] > 240 && current.pixel[1] < 10);
  await page.mouse.up(); current = await read();
  check("one completion callback", current.moves.length === 1 && current.moves[0].id === "a" && current.moves[0].meta.source === "user");
  check("one completion activity", moveActivity(current).length === 1 && moveActivity(current)[0].id === "a" && moveActivity(current)[0].source === "user");
  result.samples.push({ phase, ...current });
  await page.screenshot({ path: resolve(output, "mouse-moved.png") });

  phase = "pointer Escape"; before = await start();
  await page.mouse.move(before.screen.x + 45, before.screen.y + 15);
  await page.keyboard.press("Escape"); await page.mouse.up(); current = await read();
  check("prior pin restored", JSON.stringify(current.position) === JSON.stringify(before.position));
  check("cancel has no callback", current.moves.length === before.moves.length);
  check("cancel has no activity", moveActivity(current).length === moveActivity(before).length);

  phase = "capture loss"; before = await start();
  await page.mouse.move(before.screen.x + 45, before.screen.y + 15);
  // Mouse has pointer id 1 in Chromium; release the real active capture.
  await page.evaluate(() => document.querySelector("canvas").releasePointerCapture(1));
  await page.mouse.up(); current = await read();
  check("lost capture cancels", JSON.stringify(current.position) === JSON.stringify(before.position) && current.moves.length === before.moves.length);

  phase = "drag margin"; await reset(); before = await start();
  await page.mouse.move(900, 700); await page.mouse.up(); current = await read();
  check("default right margin", near(current.screen.x + current.screen.radius, 616));
  check("default bottom margin", near(current.screen.y + current.screen.radius, 376));
  await reset(true, { nodeMoveMargin: 40 }); before = await start();
  await page.mouse.move(1, 1); await page.mouse.up(); current = await read();
  check("configured left margin", near(current.screen.x - current.screen.radius, 40));
  check("configured top margin", near(current.screen.y - current.screen.radius, 40));

  phase = "click and pan"; await reset(); current = await read();
  await page.mouse.move(current.screen.x, current.screen.y); await page.mouse.down(); await page.mouse.move(current.screen.x + 1, current.screen.y + 1); await page.mouse.up(); current = await read();
  check("small press still selects", current.state.selected === "a" && current.moves.length === 0);
  before = current; await page.mouse.move(10, 10); await page.mouse.down(); await page.mouse.move(40, 25); await page.mouse.up(); current = await read();
  check("background still pans", near(current.camera.x, before.camera.x - 20) && near(current.camera.y, before.camera.y - 10));
  await reset(false); before = await start(); await page.mouse.move(before.screen.x + 60, before.screen.y); await page.mouse.up(); current = await read();
  check("off by default behavior", JSON.stringify(current.position) === JSON.stringify(before.position) && current.moves.length === 0 && current.camera.x !== before.camera.x);
  await reset("only-a"); current = await read(); before = current;
  await page.mouse.move(current.b.x, current.b.y); await page.mouse.down(); await page.mouse.move(current.b.x + 45, current.b.y); await page.mouse.up(); current = await read();
  check("predicate refuses and leaves pan", current.moves.length === 0 && near(current.camera.x, before.camera.x - 30));

  phase = "keyboard"; await reset(true, { selected: "a", nodeMoveStep: 6, nodeMoveLargeStep: 30 }); await page.locator("canvas").focus();
  before = await read(); await page.keyboard.down("Alt"); await page.keyboard.down("ArrowRight"); current = await read();
  check("keyboard live step", near(current.position[0], before.position[0] + 6) && current.moves.length === 0);
  await page.keyboard.up("ArrowRight"); await page.keyboard.down("Shift"); await page.keyboard.press("ArrowDown"); await page.keyboard.up("Shift"); await page.keyboard.up("Alt"); current = await read();
  check("large step and completed gestures", near(current.position[1], 30) && current.moves.length === 2);
  check("one activity per keyboard gesture", moveActivity(current).length === 2 && moveActivity(current).every((event) => event.source === "user"));
  before = current; await page.keyboard.down("Alt"); await page.keyboard.down("ArrowLeft"); await page.keyboard.press("Escape"); await page.keyboard.up("ArrowLeft"); await page.keyboard.up("Alt"); current = await read();
  check("keyboard Escape", JSON.stringify(current.position) === JSON.stringify(before.position) && current.moves.length === before.moves.length);
  await page.keyboard.down("Alt"); await page.keyboard.down("ArrowLeft"); await page.locator("#outside").focus(); await page.keyboard.up("ArrowLeft"); await page.keyboard.up("Alt"); current = await read();
  check("focus loss cancels", JSON.stringify(current.position) === JSON.stringify(before.position) && current.moves.length === before.moves.length);

  phase = "browser history"; await reset(true, { selected: "a" });
  await page.evaluate(() => { history.pushState({}, "", "#one"); history.pushState({}, "", "#two"); });
  await page.locator("canvas").focus(); await page.keyboard.press("Alt+ArrowLeft"); current = await read();
  check("movable graph prevents Back", new URL(page.url()).hash === "#two" && current.keys.at(-1).prevented);
  await page.evaluate(() => window.nodeMovement.configure({ nodesMovable: false }));
  await page.keyboard.press("Alt+ArrowLeft"); current = await read();
  check("disabled movement leaves Back", current.keys.at(-1).prevented === false);
  const afterDisabled = page.url();
  // Headless Chromium does not always execute browser-chrome shortcuts (a bare
  // page shows the same behavior). Assert the real DOM event's default action
  // was left alone, and record what the browser actually did. Explicit history
  // traversal proves the entries exist without claiming the shortcut ran.
  if (new URL(page.url()).hash === "#two") await page.goBack();
  check("history entries remain navigable", new URL(page.url()).hash === "#one");
  await page.locator("#outside").focus(); await page.keyboard.press("Alt+ArrowRight"); current = await read();
  check("outside graph leaves Forward", current.keys.at(-1).prevented === false);
  result.history = { afterDisabled, afterOutside: page.url(), shortcutDefaultsPrevented: false };

  const cdp = await page.context().newCDPSession(page);
  phase = "touch"; await reset(); before = await read();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: before.screen.x, y: before.screen.y, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: before.screen.x + 45, y: before.screen.y + 30, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); current = await read();
  check("real touch completes", near(current.position[0], -50) && near(current.position[1], 20) && current.moves.length === 1);
  before = current;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: before.screen.x, y: before.screen.y, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: before.screen.x + 30, y: before.screen.y + 15, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }); current = await read();
  check("real pointercancel restores pin", JSON.stringify(current.position) === JSON.stringify(before.position) && current.moves.length === 1);

  phase = "pen"; await reset(); before = await read();
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: before.screen.x, y: before.screen.y, button: "left", buttons: 1, clickCount: 1, pointerType: "pen" });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: before.screen.x + 30, y: before.screen.y + 15, button: "left", buttons: 1, pointerType: "pen" });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: before.screen.x + 30, y: before.screen.y + 15, button: "left", buttons: 0, clickCount: 1, pointerType: "pen" }); current = await read();
  check("real pen completes", near(current.position[0], -60) && near(current.position[1], 10) && current.moves.length === 1);

  phase = "equal data and options";
  // Choose the equivalent wrapper before moving; a new function cannot be proven equivalent.
  await page.evaluate(() => window.nodeMovement.equal());
  await page.evaluate(() => window.nodeMovement.move(25, 35, "agent")); before = await read();
  await page.evaluate(() => window.nodeMovement.equalAgain()); current = await read();
  check("equivalent copies preserve move", JSON.stringify(current.position) === JSON.stringify(before.position));
  check("equivalent copies preserve layout and camera", current.layouts === before.layouts && JSON.stringify(current.camera) === JSON.stringify(before.camera));
  check("handle source preserved", current.moves.at(-1).meta.source === "agent");

  phase = "README store callback";
  await page.evaluate(() => window.nodeMovement.withStorage());
  before = await start();
  await page.mouse.move(before.screen.x + 45, before.screen.y + 30);
  const during = await read();
  await page.mouse.up(); current = await read();
  result.samples.push({ phase, before, during, after: current });
  check("storing the move retains the runner", current.sceneBuilds === before.sceneBuilds);
  check("storing leaves other nodes in place", JSON.stringify(current.bPosition) === JSON.stringify(before.bPosition));
  check("storing does not re-follow focus", JSON.stringify(current.camera) === JSON.stringify(before.camera));
  check("stored node stays at the drop", JSON.stringify(current.position) === JSON.stringify(during.position) && current.moves.length === 1);
  check("storing does not duplicate move activity", moveActivity(current).length === 1);
  await page.screenshot({ path: resolve(output, "stored-move.png") });

  phase = "data removal"; before = await start(); await page.mouse.move(before.screen.x + 15, before.screen.y + 15);
  await page.evaluate(() => window.nodeMovement.remove()); await page.mouse.up(); current = await read();
  check("removed node cancels without a pending callback", current.position === null && current.moves.length === before.moves.length);
  await page.screenshot({ path: resolve(output, "final.png") });
  result.samples.push({ phase, ...current });
  check("clean browser diagnostics", result.diagnostics.length === 0);
  await page.evaluate(() => window.nodeMovement.destroy());
} finally {
  await browser?.close(); server.closeAllConnections();
  await new Promise((done, reject) => server.close((e) => e ? reject(e) : done()));
  result.teardown = { browserClosed: !browser?.isConnected(), serverClosed: !server.listening };
  await writeFile(resolve(output, "results.json"), `${JSON.stringify(result, null, 2)}\n`);
}
console.log(JSON.stringify({ browser: result.browser, checks: result.checks.length, diagnostics: result.diagnostics, teardown: result.teardown }));
