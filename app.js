const PRESETS = {
  saas: {
    startCash: 240000,
    weeklyRev: 35000,
    revGrowth: 1.5,
    grossMargin: 78,
    weeklyOpex: 32500,
    dso: 42,
    dpo: 25,
    fxShock: -2.0,
    minBuffer: 100000,
  },
  ecom: {
    startCash: 160000,
    weeklyRev: 85000,
    revGrowth: 0.75,
    grossMargin: 42,
    weeklyOpex: 34000,
    dso: 14,
    dpo: 28,
    fxShock: -4.5,
    minBuffer: 80000,
  },
  mfg: {
    startCash: 380000,
    weeklyRev: 120000,
    revGrowth: 0.25,
    grossMargin: 36,
    weeklyOpex: 44000,
    dso: 62,
    dpo: 35,
    fxShock: -3.0,
    minBuffer: 150000,
  },
};

const FIELDS = [
  "startCash",
  "weeklyRev",
  "revGrowth",
  "grossMargin",
  "weeklyOpex",
  "dso",
  "dpo",
  "fxShock",
  "minBuffer",
];

let state = { ...PRESETS.saas };
let lastForecast = null;

const fmtEUR = (n) => {
  const sign = n < 0 ? "-" : "";
  return `${sign}€${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
};

function syncControlsFromState() {
  for (const key of FIELDS) {
    const el = document.getElementById(key);
    if (el) el.value = state[key];
  }
  document.getElementById("startCashVal").textContent = fmtEUR(state.startCash);
  document.getElementById("weeklyRevVal").textContent = fmtEUR(state.weeklyRev);
  document.getElementById("revGrowthVal").textContent = `${state.revGrowth >= 0 ? "+" : ""}${state.revGrowth.toFixed(2)}%/wk`;
  document.getElementById("grossMarginVal").textContent = `${state.grossMargin}%`;
  document.getElementById("weeklyOpexVal").textContent = fmtEUR(state.weeklyOpex);
  document.getElementById("dsoVal").textContent = `${state.dso} days`;
  document.getElementById("dpoVal").textContent = `${state.dpo} days`;
  document.getElementById("fxShockVal").textContent = `${state.fxShock >= 0 ? "+" : ""}${state.fxShock.toFixed(1)}%`;
  document.getElementById("minBufferVal").textContent = fmtEUR(state.minBuffer);
}

function runScenario(params, revMult = 1.0, extraDso = 0) {
  const weeks = 13;
  const dsoWeeks = Math.max(0, (params.dso + extraDso) / 7);
  const dpoWeeks = Math.max(0, params.dpo / 7);
  const cogsRatio = 1 - params.grossMargin / 100;
  // 40% of inflows assumed USD-denominated, impacted by fxShock
  const fxFactor = 1 + 0.4 * (params.fxShock / 100);

  // Build historical + forecast booked revenue series so lagging by DSO/DPO is realistic
  const pad = 16;
  const revSeries = [];
  const cogsSeries = [];
  for (let i = -pad; i < weeks; i++) {
    const baseRev =
      i < 0
        ? params.weeklyRev
        : params.weeklyRev * Math.pow(1 + params.revGrowth / 100, i) * revMult;
    revSeries.push(baseRev);
    cogsSeries.push(baseRev * cogsRatio);
  }

  const rows = [];
  let cash = params.startCash;
  for (let w = 0; w < weeks; w++) {
    const idx = pad + w;
    const revLagIdx = Math.max(0, Math.round(idx - dsoWeeks));
    const cogsLagIdx = Math.max(0, Math.round(idx - dpoWeeks));

    const bookedRev = revSeries[idx];
    const cashIn = revSeries[revLagIdx] * fxFactor;
    const cogsOut = cogsSeries[cogsLagIdx];
    const opexOut = params.weeklyOpex;
    const net = cashIn - cogsOut - opexOut;
    cash += net;

    rows.push({
      week: w + 1,
      bookedRev,
      cashIn,
      cogsOut,
      opexOut,
      net,
      endingCash: cash,
    });
  }
  return rows;
}

function computeModel() {
  const base = runScenario(state, 1.0, 0);
  const upside = runScenario(state, 1.12, -5);
  const downside = runScenario(state, 0.82, 10);

  lastForecast = { base, upside, downside };
  renderKPIs(base, downside);
  renderChart(base, upside, downside);
  renderPlaybook(base, downside);
  renderTable(base, downside);
}

function renderKPIs(base, downside) {
  const endBase = base[12].endingCash;
  const net13 = endBase - state.startCash;
  document.getElementById("kpiEndCash").textContent = fmtEUR(endBase);
  const deltaEl = document.getElementById("kpiEndCashDelta");
  deltaEl.textContent = `${net13 >= 0 ? "+" : ""}${fmtEUR(net13)} vs. Week 0`;
  deltaEl.className = `kpi-sub ${net13 >= 0 ? "pos" : "neg"}`;

  let minDown = downside[0];
  for (const r of downside) {
    if (r.endingCash < minDown.endingCash) minDown = r;
  }
  document.getElementById("kpiMinCash").textContent = fmtEUR(minDown.endingCash);
  const minSub = document.getElementById("kpiMinCashWeek");
  minSub.textContent = `Lowest point in Week ${minDown.week} (Buffer: ${fmtEUR(state.minBuffer)})`;
  minSub.className = `kpi-sub ${minDown.endingCash < state.minBuffer ? "neg" : "pos"}`;

  // Runway calculation
  const avgWeeklyNet = net13 / 13;
  const runwayEl = document.getElementById("kpiRunway");
  const badgeEl = document.getElementById("kpiRiskBadge");
  if (avgWeeklyNet >= 0 && minDown.endingCash >= state.minBuffer) {
    runwayEl.textContent = "Cash-Flow Positive";
    badgeEl.textContent = "Healthy Liquidity";
    badgeEl.className = "badge badge-safe";
  } else if (minDown.endingCash < 0) {
    const firstNeg = downside.find((r) => r.endingCash < 0);
    runwayEl.textContent = `Crunch in Wk ${firstNeg.week}`;
    badgeEl.textContent = "Critical Deficit Risk";
    badgeEl.className = "badge badge-danger";
  } else if (minDown.endingCash < state.minBuffer) {
    runwayEl.textContent = avgWeeklyNet < 0 ? `${Math.max(1, Math.round(state.startCash / Math.abs(avgWeeklyNet)))} wks burn` : "Buffer Breach";
    badgeEl.textContent = "Caution — Buffer Breach";
    badgeEl.className = "badge badge-warn";
  } else {
    const wks = Math.max(1, Math.round(state.startCash / Math.abs(avgWeeklyNet)));
    runwayEl.textContent = `${wks} weeks`;
    badgeEl.textContent = wks < 20 ? "Monitor Burn" : "Stable Runway";
    badgeEl.className = `badge ${wks < 20 ? "badge-warn" : "badge-safe"}`;
  }

  // CCC (DSO - DPO, assuming service/lean inventory)
  const ccc = state.dso - state.dpo;
  document.getElementById("kpiCCC").textContent = `${ccc} days`;
  const wcPerDay = state.weeklyRev / 7;
  const potentialUnlock = Math.max(0, Math.round(wcPerDay * 10));
  document.getElementById("kpiWcUnlock").textContent = `10-day DSO cut unlocks ~${fmtEUR(potentialUnlock)}`;
}

function renderChart(base, upside, downside) {
  const svg = document.getElementById("cashChart");
  const W = 820, H = 300;
  const padL = 74, padR = 24, padT = 20, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = [
    state.startCash,
    state.minBuffer,
    ...base.map((r) => r.endingCash),
    ...upside.map((r) => r.endingCash),
    ...downside.map((r) => r.endingCash),
  ];
  const minVal = Math.min(...allVals, 0);
  const maxVal = Math.max(...allVals) * 1.08;
  const range = Math.max(1, maxVal - minVal);

  const xOf = (i) => padL + (i / 13) * plotW;
  const yOf = (v) => padT + plotH - ((v - minVal) / range) * plotH;

  const toPath = (arr) => {
    const pts = [state.startCash, ...arr.map((r) => r.endingCash)];
    return pts.map((v, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  };

  // Grid lines
  let gridHtml = "";
  for (let g = 0; g <= 4; g++) {
    const v = minVal + (range * g) / 4;
    const y = yOf(v);
    gridHtml += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#1f2d45" stroke-dasharray="3,4" />`;
    gridHtml += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="11">${fmtEUR(v)}</text>`;
  }

  // X labels
  let xLabels = "";
  for (let i = 0; i <= 13; i++) {
    const x = xOf(i);
    xLabels += `<text x="${x}" y="${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="11">W${i}</text>`;
  }

  // Buffer line
  const bufY = yOf(state.minBuffer);
  const zeroY = yOf(0);

  // Interactive hover targets
  let hoverCols = "";
  for (let i = 1; i <= 13; i++) {
    const x = xOf(i);
    const colW = plotW / 13;
    hoverCols += `<rect class="hover-col" data-week="${i}" x="${x - colW / 2}" y="${padT}" width="${colW}" height="${plotH}" fill="transparent" style="cursor:crosshair" />`;
    hoverCols += `<circle cx="${x}" cy="${yOf(base[i - 1].endingCash)}" r="3.5" fill="#38bdf8" />`;
    hoverCols += `<circle cx="${x}" cy="${yOf(downside[i - 1].endingCash)}" r="3" fill="#f87171" />`;
  }

  svg.innerHTML = `
    <defs>
      <linearGradient id="baseFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.26"/>
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.01"/>
      </linearGradient>
    </defs>
    ${gridHtml}
    ${zeroY >= padT && zeroY <= padT + plotH ? `<line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="#475569" stroke-width="1.2" />` : ""}
    <line x1="${padL}" y1="${bufY}" x2="${W - padR}" y2="${bufY}" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="6,4" />
    <path d="${toPath(base)} L${xOf(13)},${padT + plotH} L${xOf(0)},${padT + plotH} Z" fill="url(#baseFill)" />
    <path d="${toPath(upside)}" fill="none" stroke="#34d399" stroke-width="2" stroke-dasharray="5,3" />
    <path d="${toPath(downside)}" fill="none" stroke="#f87171" stroke-width="2.2" />
    <path d="${toPath(base)}" fill="none" stroke="#38bdf8" stroke-width="2.8" />
    ${xLabels}
    ${hoverCols}
  `;

  const tooltip = document.getElementById("chartTooltip");
  svg.querySelectorAll(".hover-col").forEach((rect) => {
    rect.addEventListener("mouseenter", (e) => {
      const w = Number(e.target.dataset.week);
      const b = base[w - 1];
      const u = upside[w - 1];
      const d = downside[w - 1];
      tooltip.hidden = false;
      tooltip.innerHTML = `
        <strong>Week ${w} Snapshot</strong><br/>
        <span style="color:#34d399">Upside Cash:</span> ${fmtEUR(u.endingCash)}<br/>
        <span style="color:#38bdf8">Base Cash:</span> ${fmtEUR(b.endingCash)}<br/>
        <span style="color:#f87171">Downside Cash:</span> ${fmtEUR(d.endingCash)}<br/>
        <hr style="border:0;border-top:1px solid #334155;margin:6px 0"/>
        Base Net Flow: <strong>${b.net >= 0 ? "+" : ""}${fmtEUR(b.net)}</strong>
      `;
    });
    rect.addEventListener("mousemove", (e) => {
      const box = svg.getBoundingClientRect();
      const x = Math.min(box.width - 220, Math.max(10, e.clientX - box.left + 14));
      const y = Math.max(10, e.clientY - box.top - 30);
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
    });
    rect.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });
  });
}

function renderPlaybook(base, downside) {
  const list = document.getElementById("playbookList");
  const cards = [];

  const minDown = Math.min(...downside.map((r) => r.endingCash));
  const dailyRev = state.weeklyRev / 7;
  const dailyCogs = (state.weeklyRev * (1 - state.grossMargin / 100)) / 7;

  if (state.dso > 30) {
    const cutDays = Math.min(14, state.dso - 25);
    const unlock = dailyRev * cutDays;
    cards.push({
      sev: "sev-high",
      title: `Accelerate AR Collection (-${cutDays}d DSO)`,
      desc: `Current DSO (${state.dso}d) traps working capital. Offer 1.5% early-pay discount or automated SEPA reminders to pull collections forward.`,
      impact: `+${fmtEUR(unlock)} immediate liquidity unlock`,
    });
  }

  if (state.dpo < 40) {
    const addDays = Math.min(14, 45 - state.dpo);
    const unlock = dailyCogs * addDays;
    cards.push({
      sev: "sev-med",
      title: `Renegotiate Supplier Terms (+${addDays}d DPO)`,
      desc: `Aligning supplier payables from ${state.dpo}d to ${state.dpo + addDays}d reduces your Cash Conversion Cycle without hurting vendor reliability.`,
      impact: `+${fmtEUR(unlock)} working-capital preservation`,
    });
  }

  if (state.fxShock < -2) {
    const fxLoss13 = state.weeklyRev * 13 * 0.4 * Math.abs(state.fxShock / 100);
    cards.push({
      sev: "sev-high",
      title: `Hedge 40% USD Exposure (EUR/USD Forward)`,
      desc: `A ${state.fxShock.toFixed(1)}% FX move erodes quarterly inflows. Locking a 90-day forward contract stabilizes gross margin.`,
      impact: `Protects ${fmtEUR(fxLoss13)} over 13 weeks`,
    });
  }

  if (minDown < state.minBuffer) {
    const gap = state.minBuffer - minDown;
    const opexTrimPct = Math.min(15, Math.ceil((gap / (state.weeklyOpex * 13)) * 100));
    cards.push({
      sev: "sev-high",
      title: `Activate Downside OpEx Guardrail (-${opexTrimPct}%)`,
      desc: `Downside scenario breaches your ${fmtEUR(state.minBuffer)} safety buffer by ${fmtEUR(gap)}. Pause discretionary spend or secure a revolving credit line.`,
      impact: `Saves ${fmtEUR(state.weeklyOpex * 13 * (opexTrimPct / 100))} in 13 weeks`,
    });
  }

  if (cards.length < 3) {
    const surplus = Math.max(0, base[12].endingCash - state.minBuffer);
    cards.push({
      sev: "sev-good",
      title: `Deploy Excess Cash into Short-Term T-Bills`,
      desc: `Base liquidity exceeds your safety buffer by ${fmtEUR(surplus)}. Sweeping idle cash into 3-month EUR money-market funds (~3.4% APR) earns risk-free yield.`,
      impact: `+${fmtEUR(surplus * 0.034 * 0.25)} quarterly treasury yield`,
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
    .map((b, idx) => {
      const d = downside[idx];
      const breached = d.endingCash < state.minBuffer;
      const status =
        d.endingCash < 0
          ? `<span class="badge badge-danger">Deficit</span>`
          : breached
          ? `<span class="badge badge-warn">Low Buffer</span>`
          : `<span class="badge badge-safe">Healthy</span>`;
      return `
        <tr>
          <td><strong>Week ${b.week}</strong></td>
          <td>${fmtEUR(b.bookedRev)}</td>
          <td>${fmtEUR(b.cashIn)}</td>
          <td>${fmtEUR(b.cogsOut)}</td>
          <td>${fmtEUR(b.opexOut)}</td>
          <td class="${b.net >= 0 ? "pos" : "neg"}">${b.net >= 0 ? "+" : ""}${fmtEUR(b.net)}</td>
          <td><strong>${fmtEUR(b.endingCash)}</strong></td>
          <td class="${d.endingCash < state.minBuffer ? "neg" : ""}">${fmtEUR(d.endingCash)}</td>
          <td>${status}</td>
        </tr>`;
    })
    .join("");
}

// Event listeners
FIELDS.forEach((key) => {
  document.getElementById(key).addEventListener("input", (e) => {
    state[key] = Number(e.target.value);
    syncControlsFromState();
    computeModel();
  });
});

document.getElementById("presetSelect").addEventListener("change", (e) => {
  state = { ...PRESETS[e.target.value] };
  syncControlsFromState();
  computeModel();
});

document.getElementById("resetBtn").addEventListener("click", () => {
  const key = document.getElementById("presetSelect").value;
  state = { ...PRESETS[key] };
  syncControlsFromState();
  computeModel();
});

document.getElementById("applyOptimalBtn").addEventListener("click", () => {
  state.dso = Math.max(15, state.dso - 12);
  state.dpo = Math.min(55, state.dpo + 10);
  state.fxShock = Math.max(0, state.fxShock);
  state.weeklyOpex = Math.round((state.weeklyOpex * 0.94) / 500) * 500;
  syncControlsFromState();
  computeModel();
});

document.getElementById("printBriefBtn").addEventListener("click", () => window.print());

document.getElementById("downloadCsvBtn").addEventListener("click", () => {
  if (!lastForecast) return;
  const header = "Week,BookedRevenue_EUR,CashInflows_EUR,COGSOut_EUR,OpEx_EUR,NetCashFlow_EUR,BaseEndingCash_EUR,DownsideEndingCash_EUR\n";
  const body = lastForecast.base
    .map((b, i) =>
      [
        b.week,
        Math.round(b.bookedRev),
        Math.round(b.cashIn),
        Math.round(b.cogsOut),
        Math.round(b.opexOut),
        Math.round(b.net),
        Math.round(b.endingCash),
        Math.round(lastForecast.downside[i].endingCash),
      ].join(",")
    )
    .join("\n");
  const blob = new Blob([header + body], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "cashpulse-13week-forecast.csv";
  a.click();
});

document.getElementById("downloadTemplateBtn").addEventListener("click", () => {
  const sample =
    "metric,value\nstartCash,280000\nweeklyRev,52000\nrevGrowth,1.2\ngrossMargin,64\nweeklyOpex,35000\ndso,48\ndpo,24\nfxShock,-3.5\nminBuffer,110000\n";
  const blob = new Blob([sample], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "cashpulse-assumptions-template.csv";
  a.click();
});

document.getElementById("csvInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const lines = String(reader.result).split(/\r?\n/);
    for (const line of lines) {
      const [k, v] = line.split(",").map((s) => s && s.trim());
      if (k && FIELDS.includes(k) && !Number.isNaN(Number(v))) {
        state[k] = Number(v);
      }
    }
    syncControlsFromState();
    computeModel();
  };
  reader.readAsText(file);
});

// Init
syncControlsFromState();
computeModel();
