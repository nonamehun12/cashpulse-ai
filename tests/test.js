const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PRESETS, FIELDS, fmtEUR, fmtAxisEUR, niceAxis, runScenario, computeBreakEven, parseCsvAssumptions, buildForecastCsv } = require("../app.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("Running CashPulse Test Suite...");

test("fmtEUR formats positive, zero, and negative euro values", () => {
  assert.equal(fmtEUR(240000), "€240,000");
  assert.equal(fmtEUR(0), "€0");
  assert.equal(fmtEUR(-32742.4), "-€32,742");
});

test("runScenario returns 13 weeks with finite numbers for all presets", () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    const rows = runScenario(preset, 1.0, 0);
    assert.equal(rows.length, 13, `${key} should return 13 weeks`);
    for (const r of rows) {
      assert.ok(Number.isFinite(r.endingCash), `${key} W${r.week} endingCash must be finite`);
      assert.ok(Number.isFinite(r.net), `${key} W${r.week} net must be finite`);
    }
  }
});

test("runScenario injects one-time cash events in the exact scheduled week", () => {
  const base = { ...PRESETS.saas, events: [] };
  const withEvent = { ...PRESETS.saas, events: [{ id: 9, week: 5, label: "Bonus", amount: 50000 }] };
  const r0 = runScenario(base);
  const r1 = runScenario(withEvent);
  assert.equal(Math.round(r1[3].endingCash - r0[3].endingCash), 0);
  assert.equal(Math.round(r1[4].endingCash - r0[4].endingCash), 50000);
  assert.equal(Math.round(r1[12].endingCash - r0[12].endingCash), 50000);
});

test("downside scenario produces lower Week 13 cash than upside scenario", () => {
  const up = runScenario(PRESETS.saas, 1.12, -5);
  const down = runScenario(PRESETS.saas, 0.82, 10);
  assert.ok(up[12].endingCash > down[12].endingCash);
});

test("negative FX shock reduces cash inflows", () => {
  const noFx = runScenario({ ...PRESETS.saas, fxShock: 0 });
  const negFx = runScenario({ ...PRESETS.saas, fxShock: -10 });
  assert.ok(negFx[0].cashIn < noFx[0].cashIn);
  assert.ok(negFx[0].fxImpact < 0);
});

test("parseCsvAssumptions overrides valid numeric fields and ignores invalid ones", () => {
  const csv = "metric,value\nstartCash,500000\ndso,21\ninvalidField,999\nweeklyOpex,notanumber\n";
  const next = parseCsvAssumptions(csv, PRESETS.saas);
  assert.equal(next.startCash, 500000);
  assert.equal(next.dso, 21);
  assert.equal(next.weeklyOpex, PRESETS.saas.weeklyOpex);
});

test("buildForecastCsv generates header + 13 data rows", () => {
  const forecast = { base: runScenario(PRESETS.saas), downside: runScenario(PRESETS.saas, 0.82, 10) };
  const lines = buildForecastCsv(forecast).trim().split("\n");
  assert.equal(lines.length, 14);
  assert.ok(lines[0].includes("OneTimeEvent_EUR"));
});

test("DOM ID integrity: every getElementById() in app.js exists in index.html", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const js = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  const idsInHtml = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const idsInJs = [...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
  const missing = idsInJs.filter((id) => !idsInHtml.has(id) && id !== "crosshair");
  assert.deepEqual(missing, [], `Missing DOM IDs in index.html: ${missing.join(", ")}`);
  for (const f of FIELDS) {
    assert.ok(idsInHtml.has(f), `Missing slider input id="${f}"`);
    assert.ok(idsInHtml.has(`${f}Val`), `Missing readout id="${f}Val"`);
  }
});

test("dark mode CSS selector and cache-busted asset links exist", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "../styles.css"), "utf8");
  assert.ok(html.includes('data-theme="light"'));
  assert.ok(html.includes("styles.css?v="));
  assert.ok(html.includes("app.js?v="));
  assert.ok(css.includes('[data-theme="dark"]'));
});

test("computeBreakEven calculates positive break-even revenue and valid safety margin", () => {
  const be = computeBreakEven(PRESETS.saas);
  assert.ok(Number.isFinite(be.breakEvenRev) && be.breakEvenRev > 0);
  assert.ok(be.minMarginPct >= 0 && be.minMarginPct <= 99);
  const higherOpex = computeBreakEven({ ...PRESETS.saas, weeklyOpex: PRESETS.saas.weeklyOpex + 10000 });
  assert.ok(higherOpex.breakEvenRev > be.breakEvenRev);
});

test("CSV sample template round-trips cleanly through parseCsvAssumptions", () => {
  const sample = "metric,value\nstartCash,280000\nweeklyRev,52000\nrevGrowth,1.2\ngrossMargin,64\nweeklyOpex,35000\ndso,48\ndpo,24\nfxShock,-3.5\nminBuffer,110000\n";
  const parsed = parseCsvAssumptions(sample, PRESETS.saas);
  assert.equal(parsed.startCash, 280000);
  assert.equal(parsed.weeklyRev, 52000);
  assert.equal(parsed.fxShock, -3.5);
  assert.equal(parsed.minBuffer, 110000);
});

test("strict weekly monotonicity: Upside >= Base >= Downside for ALL 13 weeks across ALL presets", () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    const up = runScenario(preset, 1.12, -5);
    const base = runScenario(preset, 1.0, 0);
    const down = runScenario(preset, 0.82, 10);
    for (let w = 0; w < 13; w++) {
      assert.ok(
        up[w].endingCash >= base[w].endingCash - 0.01 && base[w].endingCash >= down[w].endingCash - 0.01,
        `${key} W${w + 1} violated monotonicity: up=${up[w].endingCash}, base=${base[w].endingCash}, down=${down[w].endingCash}`
      );
    }
  }
});

test("waterfall bridge reconciles W0 + sum(components) === W13 ending cash to the exact euro", () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    const base = runScenario(preset);
    const recon =
      preset.startCash +
      base.reduce((s, r) => s + r.cashInUnhedged + r.fxImpact - r.cogsOut - r.opexOut + r.oneTime, 0);
    assert.ok(Math.abs(recon - base[12].endingCash) < 0.01, `${key} waterfall mismatch: ${recon} vs ${base[12].endingCash}`);
  }
});

test("niceAxis generates clean rounded ascending ticks covering [min, max]", () => {
  const ax = niceAxis(0, 2222733, 4);
  assert.ok(ax.min <= 0 && ax.max >= 2222733);
  assert.ok(ax.step % 100000 === 0, `Expected clean step, got ${ax.step}`);
  assert.equal(fmtAxisEUR(1500000), "€1.50M");
});

console.log(`\nAll ${passed} CashPulse tests passed!`);
