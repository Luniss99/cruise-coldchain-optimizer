/* ==========================================================================
   Cruise Cold-Chain & Ripening Energy Optimizer
   Interactive thermodynamic & USDA Handbook 66 ripening kinetics simulation
   ========================================================================== */

(function () {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ROUTES = {
    baltic: {
      name: "BALTIC SEA 14-DAY ROUTE",
      ports: "HELSINKI - STOCKHOLM - TALLINN - VISBY",
      midPort: "Stockholm (Day 6)",
      days: 14,
      airC: 18,
      seaC: 15,
      pax: 3200,
    },
    mediterranean: {
      name: "MEDITERRANEAN 14-DAY ROUTE",
      ports: "BARCELONA - MARSEILLE - GENOA - VALLETTA",
      midPort: "Genoa (Day 6)",
      days: 14,
      airC: 29,
      seaC: 24,
      pax: 4400,
    },
    atlantic: {
      name: "TRANSATLANTIC CROSSING",
      ports: "SOUTHAMPTON - PONTA DELGADA - HALIFAX - NEW YORK",
      midPort: "Azores (Day 6)",
      days: 14,
      airC: 21,
      seaC: 17,
      pax: 3600,
    },
  };

  // USDA Agricultural Handbook 66 Reference Dataset
  const PRODUCE_DB = [
    {
      id: "bananas",
      name: "Cavendish Bananas (Green-Tip)",
      baseMassKg: 4200,
      zone: "Zone C (12.5°C)",
      zoneTempC: 12.5,
      minSafeC: 13.0,
      refTempC: 13.5,
      shelfDaysRef: 18,
      q10: 2.2,
      respWPerTonne: 48,
      galleyFrac: 0.72,
    },
    {
      id: "strawberries",
      name: "Fresh Strawberries",
      baseMassKg: 1400,
      zone: "Zone A (1.0°C)",
      zoneTempC: 1.0,
      minSafeC: 0.0,
      refTempC: 1.0,
      shelfDaysRef: 7,
      q10: 2.6,
      respWPerTonne: 52,
      galleyFrac: 0.28,
    },
    {
      id: "avocados",
      name: "Hass Avocados (Hard)",
      baseMassKg: 2100,
      zone: "Zone B (6.5°C)",
      zoneTempC: 6.5,
      minSafeC: 5.0,
      refTempC: 7.0,
      shelfDaysRef: 14,
      q10: 2.3,
      respWPerTonne: 58,
      galleyFrac: 0.65,
    },
    {
      id: "leafy_greens",
      name: "Romaine & Baby Spinach",
      baseMassKg: 1800,
      zone: "Zone A (1.0°C)",
      zoneTempC: 1.0,
      minSafeC: 0.0,
      refTempC: 1.0,
      shelfDaysRef: 10,
      q10: 2.5,
      respWPerTonne: 64,
      galleyFrac: 0.42,
    },
    {
      id: "tomatoes",
      name: "Vine Tomatoes (Breaker Stage)",
      baseMassKg: 2600,
      zone: "Zone C (12.5°C)",
      zoneTempC: 12.5,
      minSafeC: 8.0,
      refTempC: 10.0,
      shelfDaysRef: 14,
      q10: 2.1,
      respWPerTonne: 44,
      galleyFrac: 0.80,
    },
    {
      id: "citrus",
      name: "Valencia Oranges & Lemons",
      baseMassKg: 3400,
      zone: "Zone B (6.5°C)",
      zoneTempC: 6.5,
      minSafeC: 3.0,
      refTempC: 5.0,
      shelfDaysRef: 28,
      q10: 1.9,
      respWPerTonne: 22,
      galleyFrac: 0.92,
    },
  ];

  const MARINE_EF = 0.54; // kg CO2 / kWh auxiliary power

  let state = {
    currentPage: 0,
    isTurning: false,
    routeKey: "baltic",
    selectedProduceId: "bananas",
  };

  // --- Water Ripple FX ---
  const fx = { canvas: null, ctx: null, ripples: [] };

  function resizeFxCanvas() {
    if (!fx.canvas) return;
    fx.canvas.width = window.innerWidth;
    fx.canvas.height = window.innerHeight;
  }

  function spawnWaterRipple(x, y, maxR = 76) {
    if (reducedMotion || !Number.isFinite(x) || !Number.isFinite(y)) return;
    fx.ripples.push({ x, y, r: 4, maxR, alpha: 0.78, speed: 2.3 });
    fx.ripples.push({ x, y, r: 0, maxR: maxR * 0.65, alpha: 0.5, speed: 1.6 });
  }

  function renderRipples() {
    if (fx.ctx && fx.canvas) {
      const ctx = fx.ctx;
      ctx.clearRect(0, 0, fx.canvas.width, fx.canvas.height);
      for (let i = fx.ripples.length - 1; i >= 0; i--) {
        const rp = fx.ripples[i];
        rp.r += rp.speed;
        rp.alpha *= 0.945;
        if (rp.r >= rp.maxR || rp.alpha < 0.02) {
          fx.ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(56, 189, 248, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    requestAnimationFrame(renderRipples);
  }

  // --- 3D Flip-Book Page Turn ---
  function applyActivePageUI(pageIdx) {
    for (let i = 0; i < 3; i++) {
      const pageEl = document.getElementById(`page-${i}`);
      const isCurrent = i === pageIdx;
      pageEl.hidden = !isCurrent;
      pageEl.classList.toggle("active", isCurrent);
    }
    document.querySelectorAll(".glass-link").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.goPage) === pageIdx);
    });
    document.getElementById("page-issue-label").textContent = `VIEW ${pageIdx + 1} OF 3`;
    document.getElementById("dock-page-pill").textContent = `VIEW ${pageIdx + 1} / 3`;
  }

  function runAnimOnce(el, className, durationMs, done) {
    if (reducedMotion) {
      done();
      return;
    }
    let finished = false;
    const complete = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      el.removeEventListener("animationend", onEnd);
      el.classList.remove(className);
      done();
    };
    const onEnd = (ev) => {
      if (ev.target === el) complete();
    };
    const timer = setTimeout(complete, durationMs + 60);
    el.classList.remove("flip-next-out", "flip-next-in", "flip-prev-out", "flip-prev-in");
    void el.offsetWidth;
    el.addEventListener("animationend", onEnd);
    el.classList.add(className);
  }

  function turnToPage(targetIdx) {
    const next = Math.max(0, Math.min(2, Number(targetIdx)));
    if (next === state.currentPage || state.isTurning) return;
    state.isTurning = true;

    const sheet = document.getElementById("voyage-sheet");
    const goingForward = next > state.currentPage;
    runAnimOnce(sheet, goingForward ? "flip-next-out" : "flip-prev-out", 250, () => {
      state.currentPage = next;
      applyActivePageUI(next);
      window.scrollTo({ top: 0, behavior: "instant" });
      runAnimOnce(sheet, goingForward ? "flip-next-in" : "flip-prev-in", 340, () => {
        state.isTurning = false;
      });
    });
  }

  // --- Thermodynamic & Ripening Engine ---
  function carnotMarineCOP(tRoomC, tSeaC) {
    const tEvapK = tRoomC - 5.0 + 273.15;
    const tCondK = tSeaC + 6.0 + 273.15;
    const deltaT = Math.max(8.0, tCondK - tEvapK);
    return Math.max(1.6, Math.min(4.8, 0.42 * (tEvapK / deltaT)));
  }

  function runSimulation() {
    const days = Number(document.getElementById("slider-days").value);
    const airC = Number(document.getElementById("slider-air").value);
    const seaC = Number(document.getElementById("slider-sea").value);
    const pax = Number(document.getElementById("slider-pax").value);
    const midPortEnabled = document.getElementById("toggle-midport").checked;

    document.getElementById("val-days").textContent = `${days} Days`;
    document.getElementById("val-air").textContent = `${airC}°C`;
    document.getElementById("val-sea").textContent = `${seaC}°C`;
    document.getElementById("val-pax").textContent = `${pax.toLocaleString("en-US")} Pax`;

    const paxScale = pax / 3200;
    const uaPerBatch = (0.42 * Math.sqrt(paxScale)) / PRODUCE_DB.length;

    const dailyBase = new Array(days).fill(0);
    const dailyOpt = new Array(days).fill(0);

    let totalBaseKwh = 0;
    let totalOptKwh = 0;
    let totalBaseSpoil = 0;
    let totalOptSpoil = 0;
    let copSum = 0;

    const batchResults = PRODUCE_DB.map((item) => {
      const massKg = Math.round(item.baseMassKg * paxScale);
      const massTonnes = massKg / 1000;
      const galleyDay = Math.max(2, Math.min(days, Math.round(days * item.galleyFrac)));

      // Baseline: Uniform 2.0 C hold loaded Day 1
      const tBase = 2.0;
      const copBase = carnotMarineCOP(tBase, seaC);
      const respKwBase =
        ((item.respWPerTonne * massTonnes) / 1000) *
        Math.pow(item.q10, (tBase - item.refTempC) / 10);
      const transKwBase = uaPerBatch * Math.max(0, airC - tBase);
      const pulldownBase =
        (massKg * 3.6 * Math.max(0, airC - tBase)) / (3600 * copBase);

      let batchBaseKwh = pulldownBase;
      dailyBase[0] += pulldownBase;
      for (let d = 0; d < galleyDay; d++) {
        const dayKwh = ((respKwBase + transKwBase) * 24) / copBase;
        batchBaseKwh += dayKwh;
        dailyBase[d] += dayKwh;
      }

      if (tBase < item.minSafeC) {
        const chillDelta = item.minSafeC - tBase;
        const spoilFrac = Math.min(0.45, 0.025 * chillDelta * (galleyDay / 7));
        totalBaseSpoil += massKg * spoilFrac;
      }

      // AI Zoned + Staggered Loading
      const loadDay = midPortEnabled && galleyDay >= Math.ceil(days * 0.55)
        ? Math.floor(days * 0.42)
        : 0;
      const copOpt = carnotMarineCOP(item.zoneTempC, seaC);
      copSum += copOpt;

      const respKwOpt =
        ((item.respWPerTonne * massTonnes) / 1000) *
        Math.pow(item.q10, (item.zoneTempC - item.refTempC) / 10);
      const transKwOpt = uaPerBatch * Math.max(0, airC - item.zoneTempC);
      const pulldownOpt =
        (massKg * 3.6 * Math.max(0, airC - item.zoneTempC)) / (3600 * copOpt);

      let batchOptKwh = pulldownOpt;
      dailyOpt[loadDay] += pulldownOpt;
      for (let d = loadDay; d < galleyDay; d++) {
        const dayKwh = ((respKwOpt + transKwOpt) * 24) / copOpt;
        batchOptKwh += dayKwh;
        dailyOpt[d] += dayKwh;
      }

      totalOptSpoil += massKg * 0.015;
      totalBaseKwh += batchBaseKwh;
      totalOptKwh += batchOptKwh;

      const holdDays = Math.max(1, galleyDay - loadDay);
      const effectiveShelfDays =
        item.shelfDaysRef * Math.pow(item.q10, (item.refTempC - item.zoneTempC) / 10);
      const ripenessPct = Math.min(98, Math.max(72, Math.round((holdDays / effectiveShelfDays) * 100 + 48)));

      return {
        ...item,
        massKg,
        loadDay,
        galleyDay,
        holdDays,
        effectiveShelfDays: effectiveShelfDays.toFixed(1),
        ripenessPct,
        batchBaseKwh: Math.round(batchBaseKwh),
        batchOptKwh: Math.round(batchOptKwh),
        batchSavedKwh: Math.max(0, Math.round(batchBaseKwh - batchOptKwh)),
      };
    });

    const savedKwh = Math.max(0, totalBaseKwh - totalOptKwh);
    const savedPct = totalBaseKwh > 0 ? (savedKwh / totalBaseKwh) * 100 : 0;
    const savedCo2 = savedKwh * MARINE_EF;
    const savedFood = Math.max(0, totalBaseSpoil - totalOptSpoil);
    const avgCop = copSum / PRODUCE_DB.length;

    document.getElementById("kpi-kwh").textContent = `${Math.round(savedKwh).toLocaleString("en-US")} kWh`;
    document.getElementById("kpi-pct").textContent = `${savedPct.toFixed(1)}%`;
    document.getElementById("kpi-co2").textContent = `${Math.round(savedCo2).toLocaleString("en-US")} kg`;
    document.getElementById("kpi-food").textContent = `${Math.round(savedFood).toLocaleString("en-US")} kg`;
    document.getElementById("top-savings-pill").textContent = `${Math.round(savedKwh).toLocaleString("en-US")} kWh Saved`;
    document.getElementById("dock-kwh-pill").textContent = `${Math.round(savedKwh).toLocaleString("en-US")} kWh`;

    document.getElementById("hud-base-kwh").textContent = `${Math.round(totalBaseKwh).toLocaleString("en-US")} kWh`;
    document.getElementById("hud-opt-kwh").textContent = `${Math.round(totalOptKwh).toLocaleString("en-US")} kWh`;
    document.getElementById("hud-cop").textContent = avgCop.toFixed(2);

    document.getElementById("voyage-verdict").textContent =
      `Assigning chill-sensitive produce to Zone C (12.5°C) and staggering late-voyage batches to mid-voyage port loading cuts auxiliary refrigeration demand by ${savedPct.toFixed(1)}% (${Math.round(savedKwh).toLocaleString("en-US")} kWh) while preventing ${Math.round(savedFood).toLocaleString("en-US")} kg of chilling-injury spoilage.`;

    const zA = batchResults.filter((b) => b.zone.startsWith("Zone A"));
    const zB = batchResults.filter((b) => b.zone.startsWith("Zone B"));
    const zC = batchResults.filter((b) => b.zone.startsWith("Zone C"));
    document.getElementById("zone-a-desc").textContent =
      `${zA.reduce((s, b) => s + b.massKg, 0).toLocaleString("en-US")} kg · High respiration control`;
    document.getElementById("zone-b-desc").textContent =
      `${zB.reduce((s, b) => s + b.massKg, 0).toLocaleString("en-US")} kg · Moderate chill hold`;
    document.getElementById("zone-c-desc").textContent =
      `${zC.reduce((s, b) => s + b.massKg, 0).toLocaleString("en-US")} kg · Zero chilling injury`;

    drawEnergyChart(dailyBase, dailyOpt);
    renderManifestTable(batchResults);
    renderInspector(batchResults);
  }

  function drawEnergyChart(dailyBase, dailyOpt) {
    const canvas = document.getElementById("energy-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const padL = 54;
    const padR = 24;
    const padT = 28;
    const padB = 38;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxVal = Math.max(...dailyBase, ...dailyOpt, 100) * 1.15;
    const days = dailyBase.length;

    // Grid lines
    ctx.strokeStyle = "rgba(236, 246, 248, 0.08)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();

      const labelVal = Math.round(maxVal * (1 - i / 4));
      ctx.fillStyle = "#98B8C2";
      ctx.font = "600 11px 'Montserrat', sans-serif";
      ctx.fillText(`${labelVal}`, 10, y + 4);
    }

    const groupW = plotW / days;
    const barW = Math.max(6, groupW * 0.34);

    for (let d = 0; d < days; d++) {
      const cx = padL + groupW * (d + 0.5);

      const hBase = (dailyBase[d] / maxVal) * plotH;
      ctx.fillStyle = "#FB923C";
      ctx.fillRect(cx - barW - 1, padT + plotH - hBase, barW, hBase);

      const hOpt = (dailyOpt[d] / maxVal) * plotH;
      ctx.fillStyle = "#2DD4BF";
      ctx.fillRect(cx + 1, padT + plotH - hOpt, barW, hOpt);

      ctx.fillStyle = "#98B8C2";
      ctx.font = "600 10px 'Montserrat', sans-serif";
      ctx.fillText(`D${d + 1}`, cx - 8, h - 14);
    }
  }

  function renderManifestTable(batchResults) {
    const tbody = document.getElementById("manifest-tbody");
    tbody.replaceChildren();
    const route = ROUTES[state.routeKey];

    batchResults.forEach((b) => {
      const tr = document.createElement("tr");
      const cells = [
        `${b.name} (${b.massKg.toLocaleString("en-US")} kg)`,
        b.zone,
        b.loadDay === 0 ? "Departure Port (Day 1)" : route.midPort,
        `Day ${b.galleyDay}`,
        `${b.ripenessPct}% Peak`,
        `-${b.batchSavedKwh.toLocaleString("en-US")} kWh`,
      ];
      cells.forEach((text) => {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function renderInspector(batchResults) {
    const card = document.getElementById("inspector-card");
    card.replaceChildren();
    const chosen = batchResults.find((b) => b.id === state.selectedProduceId) || batchResults[0];

    const lines = [
      ["Assigned Cold Zone", chosen.zone],
      ["Minimum Safe Temp (Chilling Threshold)", `${chosen.minSafeC.toFixed(1)}°C`],
      ["Q10 Biological Ripening Coefficient", `${chosen.q10}`],
      ["Predicted Shelf Life in Zone", `${chosen.effectiveShelfDays} days (vs ${chosen.holdDays} days held)`],
      ["Batch Chiller Load", `${chosen.batchOptKwh} kWh (saved ${chosen.batchSavedKwh} kWh vs 2°C hold)`],
    ];

    lines.forEach(([k, v]) => {
      const p = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = `${k}: `;
      p.append(strong, document.createTextNode(v));
      card.appendChild(p);
    });
  }

  function applyRoutePreset(routeKey) {
    state.routeKey = routeKey;
    const r = ROUTES[routeKey];
    document.getElementById("slider-days").value = String(r.days);
    document.getElementById("slider-air").value = String(r.airC);
    document.getElementById("slider-sea").value = String(r.seaC);
    document.getElementById("slider-pax").value = String(r.pax);
    document.getElementById("route-status-stamp").textContent = r.name;
    document.getElementById("route-dateline").textContent = r.ports;

    document.querySelectorAll(".sector-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.route === routeKey);
    });

    runSimulation();
  }

  function bindEvents() {
    document.querySelectorAll("[data-go-page]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        spawnWaterRipple(e.clientX, e.clientY, 70);
        turnToPage(btn.dataset.goPage);
      });
    });

    document.querySelectorAll(".sector-pill").forEach((pill) => {
      pill.addEventListener("click", (e) => {
        spawnWaterRipple(e.clientX, e.clientY, 75);
        applyRoutePreset(pill.dataset.route);
      });
    });

    ["slider-days", "slider-air", "slider-sea", "slider-pax"].forEach((id) => {
      document.getElementById(id).addEventListener("input", runSimulation);
    });

    document.getElementById("toggle-midport").addEventListener("change", (e) => {
      const rect = e.target.getBoundingClientRect();
      spawnWaterRipple(rect.left + 8, rect.top + 8, 70);
      runSimulation();
    });

    document.getElementById("reset-voyage-btn").addEventListener("click", (e) => {
      spawnWaterRipple(e.clientX, e.clientY, 80);
      document.getElementById("toggle-midport").checked = true;
      applyRoutePreset(state.routeKey);
    });

    document.getElementById("produce-select").addEventListener("change", (e) => {
      state.selectedProduceId = e.target.value;
      runSimulation();
    });

    document.getElementById("dock-prev-btn").addEventListener("click", (e) => {
      spawnWaterRipple(e.clientX, e.clientY, 75);
      turnToPage((state.currentPage + 2) % 3);
    });

    document.getElementById("dock-next-btn").addEventListener("click", (e) => {
      spawnWaterRipple(e.clientX, e.clientY, 75);
      turnToPage((state.currentPage + 1) % 3);
    });

    window.addEventListener("resize", resizeFxCanvas, { passive: true });
  }

  function init() {
    fx.canvas = document.getElementById("fx-canvas");
    fx.ctx = fx.canvas ? fx.canvas.getContext("2d") : null;
    resizeFxCanvas();

    const sel = document.getElementById("produce-select");
    PRODUCE_DB.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.name;
      sel.appendChild(opt);
    });

    bindEvents();
    applyRoutePreset("baltic");
    requestAnimationFrame(renderRipples);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
