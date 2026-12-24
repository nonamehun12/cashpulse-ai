const PRESETS = {
  saas: {
    startCash: 240000, weeklyRev: 38000, revGrowth: 1.5, grossMargin: 78,
    weeklyOpex: 33500, dso: 44, dpo: 24, fxShock: -2.5, minBuffer: 100000,
    events: [
      { id: 1, week: 4, label: "Annual Enterprise Prepayment", amount: 42000 },
      { id: 2, week: 8, label: "Quarterly VAT & Payroll Tax", amount: -36000 },
    ],
  },
  ecom: {
    startCash: 175000, weeklyRev: 88000, revGrowth: 0.75, grossMargin: 42,
    weeklyOpex: 34500, dso: 14, dpo: 28, fxShock: -4.0, minBuffer: 85000,
    events: [
      { id: 3, week: 3, label: "Spring Inventory Deposit", amount: -48000 },
      { id: 4, week: 10, label: "Marketplace Settlement Release", amount: 30000 },
    ],
  },
  mfg: {
    startCash: 390000, weeklyRev: 122000, revGrowth: 0.25, grossMargin: 36,
    weeklyOpex: 44000, dso: 62, dpo: 34, fxShock: -3.0, minBuffer: 150000,
    events: [
      { id: 5, week: 6, label: "CNC Line Maintenance CapEx", amount: -55000 },
      { id: 6, week: 11, label: "EU Export Grant Tranche", amount: 45000 },
    ],
  },
};

const FIELDS = [
  "startCash", "weeklyRev", "revGrowth", "grossMargin",
  "weeklyOpex", "dso", "dpo", "fxShock", "minBuffer",
];

let state = structuredClone(PRESETS.saas);
let lastForecast = null;
let nextEventId = 100;

const fmtEUR = (n) => `${n < 0 ? "-" : ""}€${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const fmtAxisEUR = (n) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 1 : 2)}M`;
  if (abs >= 10_000) return `${sign}€${Math.round(abs / 1000)}k`;
  return `${sign}€${Math.round(abs).toLocaleString("en-US")}`;
};

function niceAxis(rawMin, rawMax, ticks = 4) {
  const span = Math.max(1000, rawMax - rawMin);
  const roughStep = span / ticks;
  const pow10 = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const frac = roughStep / pow10;
  const niceFrac = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  const step = niceFrac * pow10;
  const min = Math.floor(rawMin / step) * step;
  const max = Math.ceil(rawMax / step) * step;
  const values = [];
  for (let v = min; v <= max + step * 0.01; v += step) values.push(Math.round(v));
  return { min, max, step, values };
}

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function syncControls() {
  for (const key of FIELDS) {
    document.getElementById(key).value = state[key];
  }
  document.getElementById("startCashVal").textContent = fmtEUR(state.startCash);
  document.getElementById("weeklyRevVal").textContent = fmtEUR(state.weeklyRev);
  document.getElementById("revGrowthVal").textContent = `${state.revGrowth >= 0 ? "+" : ""}${state.revGrowth.toFixed(2)}%/wk`;
  document.getElementById("grossMarginVal").textContent = `${state.grossMargin}%`;
  document.getElementById("weeklyOpexVal").textContent = fmtEUR(state.weeklyOpex);
  document.getElementById("dsoVal").textContent = `${state.dso}d`;
  document.getElementById("dpoVal").textContent = `${state.dpo}d`;
  document.getElementById("fxShockVal").textContent = `${state.fxShock >= 0 ? "+" : ""}${state.fxShock.toFixed(1)}%`;
  document.getElementById("minBufferVal").textContent = fmtEUR(state.minBuffer);
  renderEventList();
}

function renderEventList() {
  const ul = document.getElementById("eventList");
  document.getElementById("eventCountTag").textContent = `${state.events.length} active`;
  if (!state.events.length) {
    ul.innerHTML = `<li class="event-item" style="color:var(--muted)">No one-time cash events scheduled</li>`;
    return;
  }
  ul.innerHTML = state.events
    .slice()
    .sort((a, b) => a.week - b.week)
    .map(
      (ev) => `
      <li class="event-item">
        <span class="ev-meta" title="W${ev.week} · ${ev.label}"><strong>W${ev.week}</strong> · ${ev.label}</span>
        <span class="ev-right">
          <strong class="${ev.amount >= 0 ? "pos" : "neg"}">${ev.amount >= 0 ? "+" : ""}${fmtEUR(ev.amount)}</strong>
          <button class="ev-rm" data-id="${ev.id}" title="Remove event">×</button>
        </span>
      </li>`
    )
    .join("");
  ul.querySelectorAll(".ev-rm").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.id);
      state.events = state.events.filter((e) => e.id !== id);
      syncControls();
      computeModel();
    });
  });
}

function runScenario(params, revMult = 1.0, extraDso = 0) {
  const weeks = 13;
  const baseDsoWeeks = Math.max(0, params.dso / 7);
  const dpoWeeks = Math.max(0, params.dpo / 7);
  const cogsRatio = 1 - params.grossMargin / 100;
  const fxFactor = 1 + 0.4 * (params.fxShock / 100);

  // Historical AR/AP pipeline scales consistently with scenario demand shock,
  // while DSO slippage (extraDso > 0) genuinely defers collections during the quarter.
  const pad = 16;
  const revSeries = [];
  const cogsSeries = [];
  for (let i = -pad; i < weeks; i++) {
    const r = i < 0
      ? params.weeklyRev * Math.min(1, revMult)
      : params.weeklyRev * Math.pow(1 + params.revGrowth / 100, i) * revMult;
    revSeries.push(r);
    cogsSeries.push(r * cogsRatio);
  }

  // Spread DSO shift working-capital shock across Weeks 1..6 (when receivables stretch or compress)
  const dsoWeeklyWcDelta = -(extraDso / 7) * (params.weeklyRev * revMult) / 6;

  const rows = [];
  let cash = params.startCash;
  for (let w = 0; w < weeks; w++) {
    const idx = pad + w;
    const revLagIdx = Math.max(0, Math.round(idx - baseDsoWeeks));
    const cogsLagIdx = Math.max(0, Math.round(idx - dpoWeeks));

    const bookedRev = revSeries[idx];
    const wcShift = w < 6 ? dsoWeeklyWcDelta : 0;
    const cashInUnhedged = Math.max(0, revSeries[revLagIdx] + wcShift);
    const cashIn = cashInUnhedged * fxFactor;
    const fxImpact = cashIn - cashInUnhedged;
    const cogsOut = cogsSeries[cogsLagIdx];
    const opexOut = params.weeklyOpex;
    const oneTime = (params.events || [])
      .filter((e) => e.week === w + 1)
      .reduce((acc, e) => acc + e.amount, 0);

    const net = cashIn - cogsOut - opexOut + oneTime;
    cash += net;

    rows.push({
      week: w + 1,
      bookedRev,
      cashInUnhedged,
      cashIn,
      fxImpact,
      cogsOut,
      opexOut,
      oneTime,
      net,
      endingCash: cash,
    });
  }
  return rows;
}

function computeBreakEven(params) {
  const fxFactor = 1 + 0.4 * (params.fxShock / 100);
  const cogsRatio = 1 - params.grossMargin / 100;
  const contribMargin = fxFactor - cogsRatio;
  const breakEvenRev = contribMargin > 0.01 ? params.weeklyOpex / contribMargin : Infinity;
  const safetyMarginPct = Number.isFinite(breakEvenRev)
    ? ((params.weeklyRev - breakEvenRev) / Math.max(1, params.weeklyRev)) * 100
    : -100;
  const minMarginPct = Math.min(99, Math.max(0, (1 - (fxFactor - params.weeklyOpex / Math.max(1, params.weeklyRev))) * 100));
  return { breakEvenRev, safetyMarginPct, minMarginPct };
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => { t.hidden = true; }, 2800);
}

function computeModel() {
  const base = runScenario(state, 1.0, 0);
  const upside = runScenario(state, 1.12, -5);
  const downside = runScenario(state, 0.82, 10);

  lastForecast = { base, upside, downside };
  renderKPIs(base, downside);
  renderForecastChart(base, upside, downside);
  renderWaterfallChart(base);
  renderPlaybook(base, downside);
  renderBreakEven();
  renderTable(base, downside);
}

function renderBreakEven() {
  const be = computeBreakEven(state);
  const el = document.getElementById("breakevenBar");
  if (!el) return;
  el.innerHTML = `
    <div class="be-item">
      <span class="be-label">Cash Break-Even Weekly Rev</span>
      <strong class="be-val">${Number.isFinite(be.breakEvenRev) ? fmtEUR(be.breakEvenRev) : "N/A"}</strong>
    </div>
    <div class="be-item">
      <span class="be-label">Min Cash-Neutral Gross Margin</span>
      <strong class="be-val">${be.minMarginPct.toFixed(1)}%</strong>
    </div>
    <div class="be-item">
      <span class="be-label">Margin of Safety vs. Break-Even</span>
      <strong class="be-val ${be.safetyMarginPct >= 0 ? "pos" : "neg"}">${be.safetyMarginPct >= 0 ? "+" : ""}${be.safetyMarginPct.toFixed(1)}%</strong>
    </div>
  `;
}

function renderKPIs(base, downside) {
  const endBase = base[12].endingCash;
  const net13 = endBase - state.startCash;
  const avgWk = net13 / 13;

  document.getElementById("kpiEndCash").textContent = fmtEUR(endBase);
  const deltaEl = document.getElementById("kpiEndCashDelta");
  deltaEl.textContent = `${net13 >= 0 ? "+" : ""}${fmtEUR(net13)}`;
  deltaEl.className = `delta-pill ${net13 >= 0 ? "pos" : "neg"}`;
  document.getElementById("kpiBurnRate").textContent = `Avg weekly net flow: ${avgWk >= 0 ? "+" : ""}${fmtEUR(avgWk)}/wk`;

  let minDown = downside[0];
  for (const r of downside) if (r.endingCash < minDown.endingCash) minDown = r;
  document.getElementById("kpiMinCash").textContent = fmtEUR(minDown.endingCash);
  document.getElementById("kpiTroughWeek").textContent = `Week ${minDown.week}`;
  const minSub = document.getElementById("kpiMinCashSub");
  const headroom = minDown.endingCash - state.minBuffer;
  minSub.textContent = headroom >= 0
    ? `${fmtEUR(headroom)} above safety covenant`
    : `${fmtEUR(Math.abs(headroom))} below safety covenant`;
  minSub.className = `kpi-sub ${headroom >= 0 ? "pos" : "neg"}`;

  const runwayEl = document.getElementById("kpiRunway");
  const badgeEl = document.getElementById("kpiRiskBadge");
  if (avgWk >= 0 && minDown.endingCash >= state.minBuffer) {
    runwayEl.textContent = "Self-Sustaining";
    badgeEl.textContent = "Compliant";
    badgeEl.className = "badge badge-safe";
  } else if (minDown.endingCash < 0) {
    const firstNeg = downside.find((r) => r.endingCash < 0);
    runwayEl.textContent = `Deficit in W${firstNeg.week}`;
    badgeEl.textContent = "Critical";
    badgeEl.className = "badge badge-danger";
  } else if (minDown.endingCash < state.minBuffer) {
    runwayEl.textContent = avgWk < 0 ? `${Math.max(1, Math.round(state.startCash / Math.abs(avgWk)))} wks` : "Covenant Dip";
    badgeEl.textContent = "Watchlist";
    badgeEl.className = "badge badge-warn";
  } else {
    const wks = Math.max(1, Math.round(state.startCash / Math.abs(avgWk)));
    runwayEl.textContent = `${wks} weeks`;
    badgeEl.textContent = wks < 20 ? "Monitor" : "Stable";
    badgeEl.className = `badge ${wks < 20 ? "badge-warn" : "badge-safe"}`;
  }
  document.getElementById("kpiHeadroom").textContent = `Covenant floor: ${fmtEUR(state.minBuffer)}`;

  const ccc = state.dso - state.dpo;
  document.getElementById("kpiCCC").textContent = `${ccc} days`;
  const unlock10 = Math.round((state.weeklyRev / 7) * 10);
  document.getElementById("kpiWcUnlock").textContent = `−10d DSO unlocks ~${fmtEUR(unlock10)} cash`;
}

function renderForecastChart(base, upside, downside) {
  const svg = document.getElementById("cashChart");
  const W = 840, H = 315;
  const padL = 76, padR = 24, padT = 18, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = [
    state.startCash, state.minBuffer,
    ...base.map((r) => r.endingCash),
    ...upside.map((r) => r.endingCash),
    ...downside.map((r) => r.endingCash),
  ];
  const axis = niceAxis(Math.min(...allVals, 0), Math.max(...allVals) * 1.05, 4);
  const minVal = axis.min;
  const maxVal = axis.max;
  const range = Math.max(1, maxVal - minVal);

  const xOf = (i) => padL + (i / 13) * plotW;
  const yOf = (v) => padT + plotH - ((v - minVal) / range) * plotH;
  const toPath = (arr) =>
    [state.startCash, ...arr.map((r) => r.endingCash)]
      .map((v, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
      .join(" ");

  const gridStroke = cssVar("--grid-line") || "#e2e8f0";
  const mutedColor = cssVar("--muted") || "#64748b";
  const accentColor = cssVar("--accent") || "#0284c7";
  const greenColor = cssVar("--green") || "#059669";
  const redColor = cssVar("--red") || "#dc2626";
  const amberColor = cssVar("--amber") || "#d97706";

  let gridHtml = "";
  for (const v of axis.values) {
    const y = yOf(v);
    gridHtml += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${gridStroke}" stroke-dasharray="3,4"/>`;
    gridHtml += `<text x="${padL - 9}" y="${y + 4}" text-anchor="end" fill="${mutedColor}" font-size="11">${fmtAxisEUR(v)}</text>`;
  }

  let xLabels = "";
  for (let i = 0; i <= 13; i++) {
    xLabels += `<text x="${xOf(i)}" y="${H - 10}" text-anchor="middle" fill="${mutedColor}" font-size="11">W${i}</text>`;
  }

  // Subtle net-flow bars along bottom
  const maxAbsNet = Math.max(1, ...base.map((r) => Math.abs(r.net)));
  let bars = "";
  for (let i = 1; i <= 13; i++) {
    const b = base[i - 1];
    const barH = (Math.abs(b.net) / maxAbsNet) * 34;
    const bx = xOf(i) - 8;
    const by = padT + plotH - barH;
    bars += `<rect x="${bx}" y="${by}" width="16" height="${barH}" rx="3" fill="${b.net >= 0 ? greenColor : redColor}" opacity="0.16"/>`;
  }

  let interact = "";
  for (let i = 1; i <= 13; i++) {
    const x = xOf(i);
    const colW = plotW / 13;
    interact += `<rect class="hover-col" data-week="${i}" x="${x - colW / 2}" y="${padT}" width="${colW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`;
    interact += `<circle cx="${x}" cy="${yOf(base[i - 1].endingCash)}" r="3.5" fill="${accentColor}"/>`;
    if (base[i - 1].oneTime !== 0) {
      interact += `<circle cx="${x}" cy="${yOf(base[i - 1].endingCash)}" r="7" fill="none" stroke="${amberColor}" stroke-width="1.6"/>`;
    }
  }

  const bufY = yOf(state.minBuffer);
  const zeroY = yOf(0);

  svg.innerHTML = `
    <defs>
      <linearGradient id="cpArea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="${accentColor}" stop-opacity="0.01"/>
      </linearGradient>
    </defs>
    ${gridHtml}
    ${bars}
    ${zeroY >= padT && zeroY <= padT + plotH ? `<line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="${mutedColor}" stroke-width="1" opacity="0.5"/>` : ""}
    <line x1="${padL}" y1="${bufY}" x2="${W - padR}" y2="${bufY}" stroke="${amberColor}" stroke-width="1.6" stroke-dasharray="6,4"/>
    <text x="${W - padR - 4}" y="${bufY - 5}" text-anchor="end" fill="${amberColor}" font-size="10.5" font-weight="700">Safety Buffer (${fmtEUR(state.minBuffer)})</text>
    <path d="${toPath(base)} L${xOf(13)},${padT + plotH} L${xOf(0)},${padT + plotH} Z" fill="url(#cpArea)"/>
    <path d="${toPath(upside)}" fill="none" stroke="${greenColor}" stroke-width="1.8" stroke-dasharray="5,3"/>
    <path d="${toPath(downside)}" fill="none" stroke="${redColor}" stroke-width="2.1"/>
    <path d="${toPath(base)}" fill="none" stroke="${accentColor}" stroke-width="2.8"/>
    <line id="crosshair" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="${mutedColor}" stroke-dasharray="2,3" opacity="0"/>
    ${xLabels}
    ${interact}
  `;

  const tooltip = document.getElementById("chartTooltip");
  const crosshair = document.getElementById("crosshair");
  svg.querySelectorAll(".hover-col").forEach((rect) => {
    rect.addEventListener("mouseenter", (e) => {
      const w = Number(e.target.dataset.week);
      const b = base[w - 1], u = upside[w - 1], d = downside[w - 1];
      crosshair.setAttribute("x1", xOf(w));
      crosshair.setAttribute("x2", xOf(w));
      crosshair.setAttribute("opacity", "0.7");
      tooltip.hidden = false;
      tooltip.innerHTML = `
        <strong>Week ${w} Treasury Detail</strong><br/>
        <span style="color:#34d399">Upside:</span> ${fmtEUR(u.endingCash)}<br/>
        <span style="color:#38bdf8">Base:</span> ${fmtEUR(b.endingCash)}<br/>
        <span style="color:#f87171">Downside:</span> ${fmtEUR(d.endingCash)}<br/>
        <hr style="border:0;border-top:1px solid #334155;margin:6px 0"/>
        Inflows: ${fmtEUR(b.cashIn)} · Outflows: -${fmtEUR(b.cogsOut + b.opexOut)}<br/>
        ${b.oneTime !== 0 ? `One-Time Event: <strong>${b.oneTime > 0 ? "+" : ""}${fmtEUR(b.oneTime)}</strong><br/>` : ""}
        Net Cash Flow: <strong>${b.net >= 0 ? "+" : ""}${fmtEUR(b.net)}</strong>
      `;
    });
    rect.addEventListener("mousemove", (e) => {
      const box = svg.getBoundingClientRect();
      tooltip.style.left = `${Math.min(box.width - 235, Math.max(10, e.clientX - box.left + 14))}px`;
      tooltip.style.top = `${Math.max(10, e.clientY - box.top - 25)}px`;
    });
    rect.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
      crosshair.setAttribute("opacity", "0");
    });
  });
}

function renderWaterfallChart(base) {
  const svg = document.getElementById("waterfallChart");
  const W = 840, H = 310;
  const padL = 70, padR = 24, padT = 28, padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const totIn = base.reduce((a, r) => a + r.cashInUnhedged, 0);
  const totFx = base.reduce((a, r) => a + r.fxImpact, 0);
  const totCogs = -base.reduce((a, r) => a + r.cogsOut, 0);
  const totOpex = -base.reduce((a, r) => a + r.opexOut, 0);
  const totEv = base.reduce((a, r) => a + r.oneTime, 0);
  const endCash = base[12].endingCash;

  const steps = [
    { label: "W0 Open", detail: "Opening cash balance at Week 0", val: state.startCash, type: "total" },
    { label: "AR Inflows", detail: "13-week unhedged customer receipts (DSO-lagged)", val: totIn, type: "delta" },
    { label: "FX Impact", detail: `EUR/USD shock (${state.fxShock.toFixed(1)}%) on 40% USD inflows`, val: totFx, type: "delta" },
    { label: "COGS (AP)", detail: "13-week supplier disbursements (DPO-lagged)", val: totCogs, type: "delta" },
    { label: "Fixed OpEx", detail: "13 weeks of payroll, rent, and fixed operating costs", val: totOpex, type: "delta" },
    { label: "One-Time", detail: "Net sum of scheduled one-time cash events", val: totEv, type: "delta" },
    { label: "W13 Close", detail: "Projected closing cash balance at Week 13", val: endCash, type: "total" },
  ];

  let running = 0;
  const bars = steps.map((s) => {
    if (s.type === "total") {
      running = s.val;
      return { ...s, start: 0, end: s.val };
    }
    const start = running;
    running += s.val;
    return { ...s, start, end: running };
  });

  const vals = bars.flatMap((b) => [b.start, b.end, 0]);
  const axis = niceAxis(Math.min(...vals), Math.max(...vals) * 1.06, 4);
  const minV = axis.min;
  const maxV = axis.max;
  const range = Math.max(1, maxV - minV);
  const yOf = (v) => padT + plotH - ((v - minV) / range) * plotH;

  const gridStroke = cssVar("--grid-line") || "#e2e8f0";
  const mutedColor = cssVar("--muted") || "#64748b";
  const accentColor = cssVar("--accent") || "#0284c7";
  const greenColor = cssVar("--green") || "#059669";
  const redColor = cssVar("--red") || "#dc2626";

  let html = "";
  for (const v of axis.values) {
    const y = yOf(v);
    html += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${gridStroke}" stroke-dasharray="3,4"/>`;
    html += `<text x="${padL - 9}" y="${y + 4}" text-anchor="end" fill="${mutedColor}" font-size="11">${fmtAxisEUR(v)}</text>`;
  }

  const slotW = plotW / bars.length;
  const barW = Math.min(72, slotW * 0.56);

  bars.forEach((b, i) => {
    const cx = padL + slotW * i + slotW / 2;
    const rawTop = yOf(Math.max(b.start, b.end));
    const rawBot = yOf(Math.min(b.start, b.end));
    const h = Math.max(6, rawBot - rawTop);
    const yTop = rawBot - rawTop < 6 ? rawTop - (6 - (rawBot - rawTop)) / 2 : rawTop;
    const fill = b.type === "total" ? accentColor : b.val >= 0 ? greenColor : redColor;

    if (i < bars.length - 1) {
      const nextCx = padL + slotW * (i + 1) + slotW / 2;
      const connY = yOf(b.end);
      html += `<line x1="${cx + barW / 2}" y1="${connY}" x2="${nextCx - barW / 2}" y2="${connY}" stroke="${mutedColor}" stroke-dasharray="2,3" opacity="0.55"/>`;
    }

    html += `<rect class="wf-bar" data-idx="${i}" x="${cx - barW / 2}" y="${yTop}" width="${barW}" height="${h}" rx="5" fill="${fill}" opacity="0.9" style="cursor:pointer"/>`;
    const lbl = b.type === "total" ? fmtAxisEUR(b.val) : `${b.val >= 0 ? "+" : ""}${fmtAxisEUR(b.val)}`;
    html += `<text x="${cx}" y="${yTop - 7}" text-anchor="middle" fill="${fill}" font-size="11" font-weight="700">${lbl}</text>`;
    html += `<text x="${cx}" y="${H - 14}" text-anchor="middle" fill="${mutedColor}" font-size="11" font-weight="600">${b.label}</text>`;
  });

  svg.innerHTML = html;

  const tip = document.getElementById("wfTooltip");
  if (tip) {
    svg.querySelectorAll(".wf-bar").forEach((rect) => {
      rect.addEventListener("mouseenter", (e) => {
        const b = bars[Number(e.target.dataset.idx)];
        tip.hidden = false;
        tip.innerHTML = `<strong>${b.label}</strong><br/><span style="color:#94a3b8">${b.detail}</span><br/><hr style="border:0;border-top:1px solid #334155;margin:5px 0"/>Exact Impact: <strong>${b.type === "total" ? fmtEUR(b.val) : (b.val >= 0 ? "+" : "") + fmtEUR(b.val)}</strong><br/>Running Balance: <strong>${fmtEUR(b.end)}</strong>`;
      });
      rect.addEventListener("mousemove", (e) => {
        const box = svg.getBoundingClientRect();
        tip.style.left = `${Math.min(box.width - 235, Math.max(10, e.clientX - box.left + 12))}px`;
        tip.style.top = `${Math.max(10, e.clientY - box.top - 22)}px`;
      });
      rect.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
  }
}

function renderPlaybook(base, downside) {
  const list = document.getElementById("playbookList");
  const cards = [];
  const minDown = Math.min(...downside.map((r) => r.endingCash));
  const dailyRev = state.weeklyRev / 7;
  const dailyCogs = (state.weeklyRev * (1 - state.grossMargin / 100)) / 7;

  if (state.dso > 30) {
    const cutDays = Math.min(14, state.dso - 24);
    cards.push({
      sev: "sev-high",
      title: `Tighten AR Collections (−${cutDays}d DSO)`,
      desc: `Current ${state.dso}d DSO ties up operating cash. Incentivize early payment (1.5% 10 Net 30) and automate SEPA dunning.`,
      impact: `+${fmtEUR(dailyRev * cutDays)} liquidity release`,
    });
  }
  if (state.dpo < 42) {
    const addDays = Math.min(12, 45 - state.dpo);
    cards.push({
      sev: "sev-med",
      title: `Extend Core Vendor Terms (+${addDays}d DPO)`,
      desc: `Shifting payable terms from ${state.dpo}d to ${state.dpo + addDays}d compresses Cash Conversion Cycle without external debt.`,
      impact: `+${fmtEUR(dailyCogs * addDays)} working-capital retention`,
    });
  }
  if (state.fxShock < -2) {
    const fxLoss13 = Math.abs(base.reduce((acc, r) => acc + r.fxImpact, 0));
    cards.push({
      sev: "sev-high",
      title: `Lock 90-Day EUR/USD Forward Hedge`,
      desc: `A ${state.fxShock.toFixed(1)}% FX shock hits 40% USD receivables. Forward cover eliminates quarterly margin slippage.`,
      impact: `Protects ${fmtEUR(fxLoss13)} in 13-week inflows`,
    });
  }
  if (minDown < state.minBuffer) {
    const gap = state.minBuffer - minDown;
    const trimPct = Math.min(15, Math.ceil((gap / (state.weeklyOpex * 13)) * 100));
    cards.push({
      sev: "sev-high",
      title: `Pre-Stage Downside OpEx Guardrail (−${trimPct}%)`,
      desc: `Downside breaches covenant floor by ${fmtEUR(gap)}. Ring-fence discretionary spend or draw revolving credit early.`,
      impact: `Preserves ${fmtEUR(state.weeklyOpex * 13 * (trimPct / 100))} over 13 wks`,
    });
  }
  if (cards.length < 3) {
    const surplus = Math.max(0, base[12].endingCash - state.minBuffer);
    cards.push({
      sev: "sev-good",
      title: `Sweep Idle Cash into 3M EUR T-Bills`,
      desc: `Closing liquidity exceeds buffer by ${fmtEUR(surplus)}. Sweeping into overnight/3M EUR money markets (~3.3% APR) adds yield.`,
      impact: `+${fmtEUR(surplus * 0.033 * 0.25)} quarterly treasury income`,
    });
  }

  list.innerHTML = cards
    .map(
      (c) => `
      <article class="play-card ${c.sev}">
        <div class="play-title">${c.title}</div>
        <p class="play-desc">${c.desc}</p>
        <div class="play-impact">${c.impact}</div>
      </article>`
    )
    .join("");
}

function renderTable(base, downside) {
  const tbody = document.querySelector("#ledgerTable tbody");
  tbody.innerHTML = base
    .map((b, i) => {
      const d = downside[i];
      const status =
        d.endingCash < 0
          ? `<span class="badge badge-danger">Deficit</span>`
          : d.endingCash < state.minBuffer
          ? `<span class="badge badge-warn">Breach</span>`
          : `<span class="badge badge-safe">Compliant</span>`;
      return `
        <tr>
          <td><strong>W${b.week}</strong></td>
          <td>${fmtEUR(b.bookedRev)}</td>
          <td>${fmtEUR(b.cashIn)}</td>
          <td>${fmtEUR(b.cogsOut)}</td>
          <td>${fmtEUR(b.opexOut)}</td>
          <td class="${b.oneTime > 0 ? "pos" : b.oneTime < 0 ? "neg" : ""}">${b.oneTime === 0 ? "—" : (b.oneTime > 0 ? "+" : "") + fmtEUR(b.oneTime)}</td>
          <td class="${b.net >= 0 ? "pos" : "neg"}">${b.net >= 0 ? "+" : ""}${fmtEUR(b.net)}</td>
          <td><strong>${fmtEUR(b.endingCash)}</strong></td>
          <td class="${d.endingCash < state.minBuffer ? "neg" : ""}">${fmtEUR(d.endingCash)}</td>
          <td>${status}</td>
        </tr>`;
    })
    .join("");
}

function parseCsvAssumptions(csvText, currentState) {
  const updated = structuredClone(currentState);
  for (const line of String(csvText).split(/\r?\n/)) {
    const [k, v] = line.split(",").map((s) => s && s.trim());
    if (k && FIELDS.includes(k) && !Number.isNaN(Number(v))) {
      updated[k] = Number(v);
    }
  }
  return updated;
}

function buildForecastCsv(forecast) {
  const header = "Week,BookedRevenue_EUR,CashInflows_EUR,COGSOut_EUR,OpEx_EUR,OneTimeEvent_EUR,NetCashFlow_EUR,BaseEndingCash_EUR,DownsideEndingCash_EUR\n";
  const body = forecast.base
    .map((b, i) => [
      b.week, Math.round(b.bookedRev), Math.round(b.cashIn), Math.round(b.cogsOut),
      Math.round(b.opexOut), Math.round(b.oneTime), Math.round(b.net),
      Math.round(b.endingCash), Math.round(forecast.downside[i].endingCash),
    ].join(","))
    .join("\n");
  return header + body;
}

function initApp() {
  FIELDS.forEach((key) => {
    document.getElementById(key).addEventListener("input", (e) => {
      state[key] = Number(e.target.value);
      syncControls();
      computeModel();
    });
  });

  document.getElementById("presetSelect").addEventListener("change", (e) => {
    state = structuredClone(PRESETS[e.target.value]);
    syncControls();
    computeModel();
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    state = structuredClone(PRESETS[document.getElementById("presetSelect").value]);
    syncControls();
    computeModel();
  });

  document.getElementById("applyOptimalBtn").addEventListener("click", () => {
    state.dso = Math.max(15, state.dso - 12);
    state.dpo = Math.min(55, state.dpo + 10);
    state.fxShock = Math.max(0, state.fxShock);
    state.weeklyOpex = Math.round((state.weeklyOpex * 0.94) / 500) * 500;
    syncControls();
    computeModel();
  });

  document.getElementById("eventForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const label = document.getElementById("evLabel").value.trim();
    const week = Number(document.getElementById("evWeek").value);
    const amount = Number(document.getElementById("evAmount").value);
    if (!label || Number.isNaN(amount) || amount === 0) return;
    state.events.push({ id: nextEventId++, week, label, amount });
    document.getElementById("evLabel").value = "";
    document.getElementById("evAmount").value = "";
    syncControls();
    computeModel();
  });

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      document.getElementById("forecastLegend").style.display = btn.dataset.tab === "forecast" ? "flex" : "none";
    });
  });

  document.getElementById("themeToggleBtn").addEventListener("click", (e) => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    e.target.textContent = next === "dark" ? "Light Mode" : "Dark Mode";
    computeModel();
  });

  document.getElementById("printBriefBtn").addEventListener("click", () => window.print());

  document.getElementById("downloadCsvBtn").addEventListener("click", () => {
    if (!lastForecast) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buildForecastCsv(lastForecast)], { type: "text/csv" }));
    a.download = "cashpulse-13week-forecast.csv";
    a.click();
    showToast("Exported cashpulse-13week-forecast.csv (13 weeks)");
  });

  document.getElementById("downloadTemplateBtn").addEventListener("click", () => {
    const sample = "metric,value\nstartCash,280000\nweeklyRev,52000\nrevGrowth,1.2\ngrossMargin,64\nweeklyOpex,35000\ndso,48\ndpo,24\nfxShock,-3.5\nminBuffer,110000\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([sample], { type: "text/csv" }));
    a.download = "cashpulse-assumptions-template.csv";
    a.click();
    showToast("Downloaded sample CSV template — edit & re-import anytime");
  });

  document.getElementById("csvInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const before = JSON.stringify(state);
      state = parseCsvAssumptions(reader.result, state);
      syncControls();
      computeModel();
      const changed = JSON.stringify(state) !== before;
      showToast(changed ? `Imported assumptions from ${file.name}` : `Loaded ${file.name} (no recognized metric changes)`);
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  syncControls();
  computeModel();
}

if (typeof document !== "undefined") {
  initApp();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { PRESETS, FIELDS, fmtEUR, fmtAxisEUR, niceAxis, runScenario, computeBreakEven, parseCsvAssumptions, buildForecastCsv };
}
