/**
 * Pensionsrechner – UI-Controller, State-Verwaltung & Exportfunktionen
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'pensionsrechner_state_v2';
  const Engine = window.PensionEngine;

  // Formatierung (Österreich / Deutsch)
  const fmtEur = (n) => `${Math.round(Number(n) || 0).toLocaleString('de-AT')} €`;
  const fmtEurSigned = (n) => {
    const r = Math.round(Number(n) || 0);
    if (r === 0) return '0 €';
    return `${r > 0 ? '+' : ''}${r.toLocaleString('de-AT')} €`;
  };
  const fmtEurDec = (n) => `${(Number(n) || 0).toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const fmtHours = (h) => `${Math.round(Number(h) || 0).toLocaleString('de-AT')} Std.`;

  function createDefaultState() {
    const now = new Date();
    const baseYear = now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear();

    return {
      farmIncomeYearly: 8000,
      uabIncomeYearly: 2000,
      startMonth: 1,
      startYear: baseYear,
      endMonth: 12,
      endYear: 2067,
      inflationRate: 2.0,
      motherBirthYear: 1967,
      includeStatusQuo: true,
      brotherTakesFarmPct: 100,
      brotherTakesUabPct: 100,
      motherWeeklyHours: 50,
      perspective: 'mother',   // 'mother' (Persönlich) | 'family' (Familieneinkommen)
      chartMode: 'cumulative', // 'cumulative' | 'monthly'
      valueMode: 'nominal',    // 'nominal' | 'real'
      tableMetric: 'annual',   // 'annual' | 'cumulative'
      scenarios: [
        {
          id: 'opt-1',
          name: 'Option 1: Frühpension',
          color: Engine.SCENARIO_COLORS[0],
          enabled: true,
          startMonth: 1,
          startYear: baseYear,
          monthlyPensionNet: 1350,
          oneTimeAmount: 0
        },
        {
          id: 'opt-2',
          name: 'Option 2: Regelpension',
          color: Engine.SCENARIO_COLORS[1],
          enabled: true,
          startMonth: 1,
          startYear: baseYear + 2,
          monthlyPensionNet: 1580,
          oneTimeAmount: 0
        },
        {
          id: 'opt-3',
          name: 'Option 3: Spätere Pension',
          color: Engine.SCENARIO_COLORS[2],
          enabled: true,
          startMonth: 1,
          startYear: baseYear + 4,
          monthlyPensionNet: 1820,
          oneTimeAmount: 0
        }
      ]
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      return {
        ...def,
        ...parsed,
        scenarios: Array.isArray(parsed.scenarios) && parsed.scenarios.length > 0
          ? parsed.scenarios
          : def.scenarios
      };
    } catch (_) {
      return createDefaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignorieren, falls LocalStorage voll/blockiert
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // App State & Referenzen
  let state = loadState();
  let lastSimulation = null;
  let chartInstance = null;
  let deferredInstallPrompt = null;
  let toastTimer = null;

  // DOM Elements
  const dom = {};

  function cacheDom() {
    const ids = [
      'farmIncomeYearly', 'uabIncomeYearly', 'farmMonthlyHint', 'uabMonthlyHint', 'totalBizSummary',
      'startMonth', 'startYear', 'endMonth', 'endYear', 'inflationRate', 'motherBirthYear',
      'includeStatusQuo', 'brotherTakesFarmPct', 'brotherTakesUabPct', 'motherWeeklyHours',
      'dateWarning', 'scenariosList', 'btnAddScenario', 'btnResetDefaults',
      'perspectiveExplainer', 'kpiStrip', 'chartSubtitle', 'chartLegend',
      'chartContainer', 'mainChartSvg', 'chartTooltip',
      'endYearSlider', 'endYearSliderLabel', 'sliderMinLabel', 'sliderDurationLabel', 'sliderMaxLabel',
      'insightsList', 'comparisonCards', 'yearlyTable',
      'btnExportJson', 'inputImportJson', 'btnPrint', 'btnExportCsv', 'btnExportExcel', 'btnExportExcelHeader', 'btnInstallPwa', 'toast'
    ];
    for (const id of ids) {
      dom[id] = document.getElementById(id);
    }
  }

  function populateMonthSelect(selectEl, selectedMonth) {
    selectEl.innerHTML = Engine.MONTH_NAMES_LONG.map((m, idx) =>
      `<option value="${idx + 1}" ${idx + 1 === selectedMonth ? 'selected' : ''}>${m}</option>`
    ).join('');
  }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 2800);
  }

  // ---------- Form Sync ----------
  function syncBaseInputsFromState() {
    dom.farmIncomeYearly.value = state.farmIncomeYearly;
    dom.uabIncomeYearly.value = state.uabIncomeYearly;
    populateMonthSelect(dom.startMonth, state.startMonth);
    dom.startYear.value = state.startYear;
    populateMonthSelect(dom.endMonth, state.endMonth);
    dom.endYear.value = state.endYear;
    dom.inflationRate.value = state.inflationRate;
    dom.motherBirthYear.value = state.motherBirthYear === '' ? '' : state.motherBirthYear;
    dom.includeStatusQuo.checked = !!state.includeStatusQuo;
    dom.brotherTakesFarmPct.value = state.brotherTakesFarmPct;
    dom.brotherTakesUabPct.value = state.brotherTakesUabPct;
    dom.motherWeeklyHours.value = state.motherWeeklyHours;

    syncSegmentedButtons();
    updateBizHints();
  }

  function syncSegmentedButtons() {
    document.querySelectorAll('[data-perspective]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.perspective === state.perspective);
    });
    document.querySelectorAll('[data-chartmode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.chartmode === state.chartMode);
    });
    document.querySelectorAll('[data-valuemode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.valuemode === state.valueMode);
    });
    document.querySelectorAll('[data-tablemetric]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tablemetric === state.tableMetric);
    });
  }

  function updateBizHints() {
    const farm = Math.max(0, Number(state.farmIncomeYearly) || 0);
    const uab = Math.max(0, Number(state.uabIncomeYearly) || 0);
    const total = farm + uab;
    dom.farmMonthlyHint.textContent = `≈ ${fmtEur(farm / 12)}/Monat`;
    dom.uabMonthlyHint.textContent = `≈ ${fmtEur(uab / 12)}/Monat`;
    dom.totalBizSummary.textContent = `${fmtEur(total)}/Jahr (${fmtEur(total / 12)}/Mon.)`;
  }

  // ---------- Scenario Cards (Inputs) ----------
  function renderScenarioInputs() {
    dom.scenariosList.innerHTML = '';

    state.scenarios.forEach((sc, idx) => {
      const card = document.createElement('div');
      card.className = `scenario-item${sc.enabled ? '' : ' is-disabled'}`;
      card.style.setProperty('--sc-color', sc.color);
      card.dataset.id = sc.id;

      const yearlyPension = (Number(sc.monthlyPensionNet) || 0) * 14;
      const avgMonthly = yearlyPension / 12;

      const monthOptionsHtml = Engine.MONTH_NAMES_SHORT.map((m, i) =>
        `<option value="${i + 1}" ${i + 1 === sc.startMonth ? 'selected' : ''}>${m}</option>`
      ).join('');

      card.innerHTML = `
        <div class="scenario-top">
          <input type="checkbox" class="scenario-toggle" ${sc.enabled ? 'checked' : ''}
            aria-label="Option ein- oder ausblenden" style="accent-color:${sc.color}">
          <span class="scenario-swatch" style="background:${sc.color}" aria-hidden="true"></span>
          <input type="text" class="scenario-name-input" value="${escapeHtml(sc.name)}"
            aria-label="Bezeichnung der Pensions-Option" placeholder="Name der Option">
          <div class="scenario-actions no-print">
            <button type="button" class="icon-btn btn-dup" title="Option duplizieren" aria-label="Option duplizieren">⧉</button>
            <button type="button" class="icon-btn danger btn-del" title="Option löschen" aria-label="Option löschen" ${state.scenarios.length <= 1 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>✕</button>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom:0;">
          <div class="field">
            <label>Antrittsdatum (= Übergabe)</label>
            <div class="month-year-group">
              <select class="sc-month" aria-label="Antrittsmonat">${monthOptionsHtml}</select>
              <input type="number" class="sc-year" inputmode="numeric" min="2020" max="2080" step="1"
                value="${sc.startYear}" aria-label="Antrittsjahr">
            </div>
          </div>

          <div class="field">
            <label>Pension Netto (14×/Jahr)</label>
            <div class="input-suffix">
              <input type="number" class="sc-pension" inputmode="decimal" min="0" step="20"
                value="${sc.monthlyPensionNet}" aria-label="Monatspension Netto">
              <span>€/Mon.</span>
            </div>
          </div>
        </div>

        <div class="scenario-calc-meta">
          <span>Jahrespension (14×): <strong class="sc-yearly-out">${fmtEur(yearlyPension)}</strong></span>
          <span>Ø auf 12M: <strong class="sc-avg-out">${fmtEur(avgMonthly)}/Mon.</strong></span>
        </div>

        <details class="scenario-extra-toggle"${sc.oneTimeAmount ? ' open' : ''}>
          <summary>Optional: Einmalbetrag bei Übergabe (+/- €)</summary>
          <div class="scenario-extra-body">
            <div class="field">
              <label>Einmaliger Effekt im Übergabemonat (z. B. Übergabekosten negativ)</label>
              <div class="input-suffix">
                <input type="number" class="sc-onetime" inputmode="decimal" step="500"
                  value="${sc.oneTimeAmount || 0}">
                <span>€</span>
              </div>
            </div>
          </div>
        </details>
      `;

      // Event Bindings für diese Szenario-Karte
      const toggleEl = card.querySelector('.scenario-toggle');
      const nameEl = card.querySelector('.scenario-name-input');
      const monthEl = card.querySelector('.sc-month');
      const yearEl = card.querySelector('.sc-year');
      const pensionEl = card.querySelector('.sc-pension');
      const onetimeEl = card.querySelector('.sc-onetime');
      const yearlyOut = card.querySelector('.sc-yearly-out');
      const avgOut = card.querySelector('.sc-avg-out');

      toggleEl.addEventListener('change', () => {
        sc.enabled = toggleEl.checked;
        card.classList.toggle('is-disabled', !sc.enabled);
        recalculateAndRender();
      });

      nameEl.addEventListener('input', () => {
        sc.name = nameEl.value;
        recalculateAndRender();
      });

      monthEl.addEventListener('change', () => {
        sc.startMonth = parseInt(monthEl.value, 10) || 1;
        recalculateAndRender();
      });

      yearEl.addEventListener('input', () => {
        const y = parseInt(yearEl.value, 10);
        if (y >= 2000 && y <= 2100) {
          sc.startYear = y;
          recalculateAndRender();
        }
      });

      pensionEl.addEventListener('input', () => {
        sc.monthlyPensionNet = Math.max(0, Number(pensionEl.value) || 0);
        const yp = sc.monthlyPensionNet * 14;
        yearlyOut.textContent = fmtEur(yp);
        avgOut.textContent = `${fmtEur(yp / 12)}/Mon.`;
        recalculateAndRender();
      });

      onetimeEl.addEventListener('input', () => {
        sc.oneTimeAmount = Number(onetimeEl.value) || 0;
        recalculateAndRender();
      });

      card.querySelector('.btn-dup').addEventListener('click', () => {
        const nextColor = Engine.SCENARIO_COLORS[state.scenarios.length % Engine.SCENARIO_COLORS.length];
        const copy = {
          ...sc,
          id: `opt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: `${sc.name} (Kopie)`,
          color: nextColor,
          startYear: sc.startYear + 1
        };
        state.scenarios.splice(idx + 1, 0, copy);
        renderScenarioInputs();
        recalculateAndRender();
        showToast('Option dupliziert');
      });

      card.querySelector('.btn-del').addEventListener('click', () => {
        if (state.scenarios.length <= 1) return;
        state.scenarios.splice(idx, 1);
        renderScenarioInputs();
        recalculateAndRender();
        showToast('Option entfernt');
      });

      dom.scenariosList.appendChild(card);
    });
  }

  function addNewScenario() {
    const last = state.scenarios[state.scenarios.length - 1];
    const nextNum = state.scenarios.length + 1;
    const nextColor = Engine.SCENARIO_COLORS[(nextNum - 1) % Engine.SCENARIO_COLORS.length];

    state.scenarios.push({
      id: `opt-${Date.now()}`,
      name: `Option ${nextNum}`,
      color: nextColor,
      enabled: true,
      startMonth: last ? last.startMonth : 1,
      startYear: last ? last.startYear + 1 : state.startYear + 1,
      monthlyPensionNet: last ? Math.round((last.monthlyPensionNet + 120) / 10) * 10 : 1500,
      oneTimeAmount: 0
    });

    renderScenarioInputs();
    recalculateAndRender();
    showToast(`Option ${nextNum} hinzugefügt`);
  }

  // ---------- Main Recalculation & Rendering ----------
  function recalculateAndRender() {
    saveState(state);
    updateBizHints();
    syncHorizonSlider();

    const sim = Engine.simulate(state, state.valueMode);
    lastSimulation = sim;

    if (sim.error) {
      dom.dateWarning.textContent = sim.error;
      dom.dateWarning.classList.remove('hidden');
      return;
    }
    dom.dateWarning.classList.add('hidden');

    renderExplainer(sim);
    renderKpis(sim);
    renderChartSection(sim);
    renderInsights(sim);
    renderComparisonCards(sim);
    renderYearlyTable(sim);
  }

  function syncHorizonSlider() {
    const startY = parseInt(state.startYear, 10) || 2027;
    const endY = parseInt(state.endYear, 10) || 2067;
    const minY = Math.max(2021, startY + 1);
    const maxY = Math.min(startY + 59, Math.max(minY + 48, endY + 5));
    const curY = Math.min(maxY, Math.max(minY, endY));

    dom.endYearSlider.min = String(minY);
    dom.endYearSlider.max = String(maxY);
    dom.endYearSlider.value = String(curY);

    const birthY = state.motherBirthYear ? parseInt(state.motherBirthYear, 10) : null;
    const ageSuffix = birthY && birthY < curY ? ` (Alter ${curY - birthY})` : '';
    dom.endYearSliderLabel.textContent = `${Engine.MONTH_NAMES_SHORT[state.endMonth - 1]} ${curY}${ageSuffix}`;
    dom.sliderMinLabel.textContent = String(minY);
    dom.sliderMaxLabel.textContent = String(maxY);

    const yrs = ((curY - startY) * 12 + (state.endMonth - state.startMonth) + 1) / 12;
    dom.sliderDurationLabel.textContent = yrs > 0
      ? `${yrs.toLocaleString('de-AT', { maximumFractionDigits: 1 })} Jahre Betrachtungszeitraum`
      : '';
  }

  function renderExplainer(sim) {
    const modeLabel = sim.valueMode === 'nominal'
      ? `inkl. ${sim.inflationRate.toLocaleString('de-AT')} % jährlicher Inflation`
      : 'inflationsbereinigt in heutiger Kaufkraft';

    if (state.perspective === 'family') {
      dom.perspectiveExplainer.innerHTML =
        `<strong>Familieneinkommen (Gesamt):</strong> Vor der Übergabe fließt das Betriebseinkommen direkt. Ab Pensionsantritt kommt die <strong>14× Pension</strong> hinzu, während das Betriebseinkommen durch die Hofnachfolge weitergeführt wird (${modeLabel}).`;
    } else {
      dom.perspectiveExplainer.innerHTML =
        `<strong>Persönliches Einkommen:</strong> Zeigt ausschließlich das eigene Netto-Einkommen. Ab Pensionsantritt fällt der Betrieb durch die Übergabe auf 0 € und wird durch die <strong>14× Pension</strong> ersetzt (${modeLabel}).`;
    }
  }

  function renderKpis(sim) {
    const isFam = state.perspective === 'family';
    const totalKey = isFam ? 'totalFamily' : 'totalMother';
    const winnerAll = isFam ? sim.winners.familyAll : sim.winners.motherAll;
    const beList = sim.breakEvens[state.perspective] || [];
    const primaryBe = beList.find((b) => !b.involvesStatusQuo) || beList[0] || null;

    if (!winnerAll) {
      dom.kpiStrip.innerHTML = '';
      return;
    }

    const sorted = [...sim.scenarios].sort((a, b) => b[totalKey] - a[totalKey]);
    const runnerUp = sorted[1] || null;
    const leadDiff = runnerUp ? winnerAll[totalKey] - runnerUp[totalKey] : 0;

    const otherWinner = isFam ? sim.winners.motherPension : sim.winners.familyPension;
    const otherLabel = isFam ? 'Beste Option (Persönlich)' : 'Beste Option (Familie)';
    const otherVal = otherWinner ? (isFam ? otherWinner.totalMother : otherWinner.totalFamily) : 0;

    const endLabel = Engine.formatMonthYear(sim.endYear, sim.endMonth, sim.birthYear);

    const kpis = [
      {
        winner: true,
        label: isFam ? 'Beste Option (Familie)' : 'Beste Option (Persönlich)',
        value: escapeHtml(winnerAll.name),
        sub: `${fmtEur(winnerAll[totalKey])} bis ${endLabel}`
      },
      {
        label: runnerUp ? 'Vorsprung auf Platz 2' : 'Gesamteinkommen',
        value: runnerUp ? fmtEurSigned(leadDiff) : fmtEur(winnerAll[totalKey]),
        sub: runnerUp ? `ggü. ${escapeHtml(runnerUp.name)}` : `über ${sim.durationYears.toFixed(1)} Jahre`
      },
      {
        label: 'Nächster Break-Even',
        value: primaryBe ? primaryBe.label : 'Kein Schnittpunkt',
        sub: primaryBe
          ? `${escapeHtml(primaryBe.overtaking.name)} überholt ${escapeHtml(primaryBe.overtaken.name)}`
          : 'Reihenfolge bleibt im Zeitraum stabil'
      },
      {
        label: otherLabel,
        value: otherWinner ? escapeHtml(otherWinner.name) : '–',
        sub: otherWinner ? `${fmtEur(otherVal)} Gesamtsumme` : 'Keine Pensions-Option aktiv'
      }
    ];

    dom.kpiStrip.innerHTML = kpis.map((k) => `
      <div class="kpi-card${k.winner ? ' is-winner' : ''}">
        <span class="kpi-label">${k.label}</span>
        <span class="kpi-value">${k.value}</span>
        <span class="kpi-sub">${k.sub}</span>
      </div>
    `).join('');
  }

  function renderChartSection(sim) {
    const perspTxt = state.perspective === 'family' ? 'Familieneinkommen (Gesamt)' : 'Persönliches Einkommen';
    const modeTxt = state.chartMode === 'monthly'
      ? 'Monatliches Ø-Nettoeinkommen (Pension anteilig 14/12)'
      : 'Kumuliertes Netto-Gesamteinkommen ab Startdatum';
    const inflTxt = sim.valueMode === 'nominal'
      ? `Nominal (${sim.inflationRate.toLocaleString('de-AT')} % Inflation/Jahr)`
      : 'Heutige Kaufkraft (real)';

    dom.chartSubtitle.textContent = `${perspTxt} · ${modeTxt} · ${inflTxt} · Zum Prüfen auf den Graphen fahren oder tippen.`;

    dom.chartLegend.innerHTML = sim.scenarios.map((sc) => `
      <span class="legend-item">
        <span class="legend-line${sc.isStatusQuo ? ' dashed' : ''}"
          style="background:${sc.color}; --legend-color:${sc.color}"></span>
        <span>${escapeHtml(sc.name)}</span>
      </span>
    `).join('');

    chartInstance.render(sim, {
      perspective: state.perspective,
      chartMode: state.chartMode
    });
  }

  function renderInsights(sim) {
    const insights = [];
    const pensions = sim.pensionScenarios;
    const statusQuo = sim.scenarios.find((s) => s.isStatusQuo);

    if (pensions.length === 0) {
      dom.insightsList.innerHTML = `<div class="insight-box"><div class="insight-body">Bitte mindestens eine Pensions-Option aktivieren.</div></div>`;
      return;
    }

    const sortedByDate = [...pensions].sort((a, b) => a.handoverAbs - b.handoverAbs);
    const earliest = sortedByDate[0];
    const latest = sortedByDate[sortedByDate.length - 1];

    // 1. Persönliche Perspektive: Break-Even oder klare Führung
    const bestM = sim.winners.motherPension;
    const beMother = sim.breakEvens.mother.filter((b) => !b.involvesStatusQuo);

    if (beMother.length > 0) {
      const be = beMother[0];
      const finalDiff = be.overtaking.totalMother - be.overtaken.totalMother;
      insights.push({
        tone: 'info',
        icon: '⚖️',
        title: `Break-Even (Persönlich): ${be.label}`,
        body: `<strong>${escapeHtml(be.overtaking.name)}</strong> überholt <strong>${escapeHtml(be.overtaken.name)}</strong> nach ${be.yearsFromStart.toLocaleString('de-AT', { maximumFractionDigits: 1 })} Jahren. Bis Ende ${sim.endYear} entsteht ein Vorteil von <strong>${fmtEurSigned(finalDiff)}</strong>.`
      });
    } else if (pensions.length >= 2) {
      const secondM = [...pensions].sort((a, b) => b.totalMother - a.totalMother)[1];
      insights.push({
        tone: 'positive',
        icon: '👤',
        title: `Klare Führung (Persönlich): ${escapeHtml(bestM.name)}`,
        body: `Im gewählten Zeitraum bis ${sim.endYear} gibt es keinen Schnittpunkt – <strong>${escapeHtml(bestM.name)}</strong> liegt durchgehend vorne (<strong>${fmtEurSigned(bestM.totalMother - secondM.totalMother)}</strong> vor ${escapeHtml(secondM.name)}).`
      });
    }

    // 2. Familieneinkommen-Effekt durch Hofübergabe
    const bestF = sim.winners.familyPension;
    const sortedF = [...pensions].sort((a, b) => b.totalFamily - a.totalFamily);
    if (sortedF.length >= 2) {
      const diffFam = sortedF[0].totalFamily - sortedF[sortedF.length - 1].totalFamily;
      insights.push({
        tone: 'positive',
        icon: '👨‍👩‍👦',
        title: `Familieneinkommen-Effekt: ${escapeHtml(bestF.name)} führt`,
        body: `Durch die sofortige Hofübergabe fließt die Pension <strong>zusätzlich</strong> zum Betriebseinkommen der Hofnachfolge. <strong>${escapeHtml(bestF.name)}</strong> erzielt insgesamt <strong>${fmtEur(bestF.totalFamily)}</strong> (<strong>${fmtEurSigned(diffFam)}</strong> mehr als ${escapeHtml(sortedF[sortedF.length - 1].name)}).`
      });
    } else if (statusQuo) {
      const diffFamSq = bestF.totalFamily - statusQuo.totalFamily;
      insights.push({
        tone: 'positive',
        icon: '👨‍👩‍👦',
        title: 'Sofortiger Plus-Effekt für die Familie',
        body: `Mit Hofübergabe ab ${bestF.handoverLabel} steigt das gesamte Familieneinkommen gegenüber Weiterbetrieb ohne Pension um <strong>${fmtEurSigned(diffFamSq)}</strong>.`
      });
    }

    // 3. Monatsbudget-Sprung zum Pensionsantritt (Basisjahr-Kaufkraft)
    const bizMonthly = sim.bizAvgMonthlyBase;
    const budgetParts = sortedByDate.slice(0, 3).map((p) => {
      const delta = p.pensionAvgMonthlyBase - bizMonthly;
      return `${escapeHtml(p.name)}: <strong>${fmtEur(p.pensionAvgMonthlyBase)}/Mon.</strong> (${fmtEurSigned(delta)})`;
    });
    insights.push({
      tone: 'accent',
      icon: '💶',
      title: 'Monatlicher Vergleich (inkl. 14× Pension)',
      body: `Aktuell Betrieb: <strong>${fmtEur(bizMonthly)}/Mon.</strong> · Ab Pension (auf 12 Mon. umgelegt): ${budgetParts.join(' · ')}.`
    });

    // 4. Arbeitszeit & Effektiver Stundenlohn (falls Wochenstunden > 0)
    if (sim.motherWeeklyHours > 0) {
      const compareTarget = sortedByDate.length >= 2 ? latest : statusQuo;
      if (compareTarget && compareTarget.id !== earliest.id) {
        const extraHours = compareTarget.workingHoursMother - earliest.workingHoursMother;
        const extraMonths = compareTarget.workingMonthsMother - earliest.workingMonthsMother;
        const extraIncomeM = compareTarget.totalMother - earliest.totalMother;

        if (extraHours > 0) {
          if (extraIncomeM > 0) {
            const hourly = extraIncomeM / extraHours;
            insights.push({
              tone: 'info',
              icon: '⏱️',
              title: `Arbeitszeit-Check: ${fmtEurDec(hourly)} / Stunde`,
              body: `Länger arbeiten bis <strong>${escapeHtml(compareTarget.name)}</strong> statt <strong>${escapeHtml(earliest.name)}</strong> bedeutet <strong>${extraMonths} Monate</strong> bzw. ca. <strong>${fmtHours(extraHours)}</strong> Mehrarbeit für <strong>${fmtEurSigned(extraIncomeM)}</strong> persönliches Mehreinkommen.`
            });
          } else {
            insights.push({
              tone: 'positive',
              icon: '🌿',
              title: `Freizeit- & Einkommens-Vorteil: ${escapeHtml(earliest.name)}`,
              body: `Gegenüber <strong>${escapeHtml(compareTarget.name)}</strong> spart der frühere Antritt ca. <strong>${fmtHours(extraHours)}</strong> Arbeitszeit (${extraMonths} Monate) und erzielt im Zeitraum sogar <strong>${fmtEurSigned(-extraIncomeM)}</strong> mehr Einkommen.`
            });
          }
        }
      }
    }

    dom.insightsList.innerHTML = insights.map((item) => `
      <div class="insight-box ${item.tone || ''}">
        <span class="insight-icon" aria-hidden="true">${item.icon}</span>
        <div class="insight-content">
          <div class="insight-title">${item.title}</div>
          <div class="insight-body">${item.body}</div>
        </div>
      </div>
    `).join('');
  }

  function renderComparisonCards(sim) {
    const isFam = state.perspective === 'family';
    const sortKey = isFam ? 'totalFamily' : 'totalMother';
    const sorted = [...sim.scenarios].sort((a, b) => b[sortKey] - a[sortKey]);
    const topValue = sorted.length > 0 ? sorted[0][sortKey] : 0;
    const maxFamilyVal = Math.max(1, ...sorted.map((s) => s.totalFamily));
    const endAbs = sim.timeline[sim.timeline.length - 1].abs;

    dom.comparisonCards.innerHTML = sorted.map((sc, idx) => {
      const isBest = idx === 0;
      const diff = sc[sortKey] - topValue;

      const motherPct = sc.totalFamily > 0 ? (sc.totalMother / sc.totalFamily) * 100 : 100;
      const brotherPct = 100 - motherPct;
      const barScalePct = (sc.totalFamily / maxFamilyVal) * 100;

      const subLine = sc.isStatusQuo
        ? 'Keine Hofübergabe · durchgehend Betrieb'
        : sc.handoverAbs > endAbs
          ? `Übergabe (${sc.handoverLabel}) liegt nach Enddatum`
          : `Übergabe ab ${sc.handoverLabel} · ${fmtEur(sc.monthlyPensionNet)} (14×)`;

      return `
        <article class="comp-card${isBest ? ' is-best' : ''}" style="--card-accent:${sc.color}">
          <div class="comp-head">
            <div>
              <div class="comp-title">
                <span class="comp-dot" style="background:${sc.color}" aria-hidden="true"></span>
                ${escapeHtml(sc.name)}
              </div>
              <div class="comp-sub">${subLine}</div>
            </div>
            ${isBest
              ? `<span class="badge badge-winner">★ Platz 1</span>`
              : `<span class="badge badge-diff">${fmtEurSigned(diff)}</span>`
            }
          </div>

          <div class="comp-totals">
            <div>
              <div class="comp-metric-label">Persönlich gesamt</div>
              <div class="comp-metric-value${!isFam ? ' highlight' : ''}">${fmtEur(sc.totalMother)}</div>
            </div>
            <div>
              <div class="comp-metric-label">Familie gesamt</div>
              <div class="comp-metric-value${isFam ? ' highlight' : ''}">${fmtEur(sc.totalFamily)}</div>
            </div>
          </div>

          <div class="split-bar-wrap">
            <div class="split-bar" title="Verhältnis Persönlich vs. Hofnachfolge im Familieneinkommen">
              <div class="split-bar-mother" style="width:${(motherPct * barScalePct / 100).toFixed(1)}%; background:${sc.color}"></div>
              <div class="split-bar-brother" style="width:${(brotherPct * barScalePct / 100).toFixed(1)}%"></div>
            </div>
            <div class="split-labels">
              <span>Persönlich: ${Math.round(motherPct)} %</span>
              <span>Nachfolge: ${fmtEur(sc.totalBrother)} (${Math.round(brotherPct)} %)</span>
            </div>
          </div>

          <div class="comp-details">
            <div class="comp-detail-row">
              <span>Ø Monat persönlich (gesamt)</span>
              <strong>${fmtEur(sc.avgMotherMonthly)}/Mon.</strong>
            </div>
            <div class="comp-detail-row">
              <span>Ø Monat ab Pension (Basis)</span>
              <strong>${sc.isStatusQuo ? fmtEur(sc.bizAvgMonthlyBase) : fmtEur(sc.pensionAvgMonthlyBase)}/Mon.</strong>
            </div>
            <div class="comp-detail-row">
              <span>Familie ab Übergabe (Basis)</span>
              <strong>${fmtEur(sc.familyAfterAvgMonthlyBase)}/Mon.</strong>
            </div>
            ${sim.motherWeeklyHours > 0 ? `
            <div class="comp-detail-row">
              <span>Arbeitszeit (Zeitraum)</span>
              <strong>${fmtHours(sc.workingHoursMother)} (${sc.workingMonthsMother} Mon.)</strong>
            </div>` : ''}
          </div>
        </article>
      `;
    }).join('');
  }

  function renderYearlyTable(sim) {
    if (!sim.scenarios.length) {
      dom.yearlyTable.innerHTML = '';
      return;
    }

    const isFam = state.perspective === 'family';
    const isCum = state.tableMetric === 'cumulative';
    const key = isFam
      ? (isCum ? 'familyCumEnd' : 'familyAnnual')
      : (isCum ? 'motherCumEnd' : 'motherAnnual');

    const years = sim.scenarios[0].yearly;

    const headCols = sim.scenarios.map((sc) =>
      `<th><span class="th-dot" style="background:${sc.color}"></span>${escapeHtml(sc.name)}</th>`
    ).join('');

    const bodyRows = years.map((yInfo, yIdx) => {
      const yearLabel = yInfo.age !== null ? `${yInfo.year} (${yInfo.age} J.)` : String(yInfo.year);
      const inflPct = ((yInfo.inflFactor - 1) * 100);
      const inflLabel = sim.valueMode === 'nominal'
        ? `+${inflPct.toLocaleString('de-AT', { maximumFractionDigits: 1 })} %`
        : 'Real';

      const cells = sim.scenarios.map((sc) => {
        const yr = sc.yearly[yIdx];
        const handoverTag = yr.hasHandover ? `<span class="cell-handover" title="Hofübergabe & Pensionsantritt">Übergabe</span>` : '';
        return `<td>${fmtEur(yr[key])}${handoverTag}</td>`;
      }).join('');

      return `<tr><td><strong>${yearLabel}</strong></td><td>${inflLabel}</td>${cells}</tr>`;
    }).join('');

    const totalKey = isFam ? 'totalFamily' : 'totalMother';
    const footCells = sim.scenarios.map((sc) => `<td>${fmtEur(sc[totalKey])}</td>`).join('');

    dom.yearlyTable.innerHTML = `
      <thead>
        <tr>
          <th>Jahr${sim.birthYear ? ' (Alter)' : ''}</th>
          <th>Preisniveau</th>
          ${headCols}
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
      <tfoot>
        <tr>
          <td>Gesamtsumme</td>
          <td>${sim.durationYears.toLocaleString('de-AT', { maximumFractionDigits: 1 })} J.</td>
          ${footCells}
        </tr>
      </tfoot>
    `;
  }

  // ---------- Export & Backup ----------
  function exportJson() {
    const payload = {
      app: 'Pensionsrechner',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `pensionsrechner-backup-${new Date().toISOString().slice(0, 10)}.json`);
    showToast('Sicherung als JSON heruntergeladen');
  }

  function importJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const imported = parsed.data || parsed;
        if (!imported || !Array.isArray(imported.scenarios)) {
          throw new Error('Ungültiges Dateiformat');
        }
        state = { ...createDefaultState(), ...imported };
        syncBaseInputsFromState();
        renderScenarioInputs();
        recalculateAndRender();
        showToast('Sicherung erfolgreich geladen');
      } catch (_) {
        showToast('Fehler: Datei konnte nicht gelesen werden');
      }
    };
    reader.readAsText(file);
  }

  function exportCsv() {
    if (!lastSimulation || lastSimulation.error) return;
    const sim = lastSimulation;
    const isFam = state.perspective === 'family';
    const sep = ';'; // Excel-freundlich für Österreich/Deutschland

    const headers = [
      'Jahr',
      ...(sim.birthYear ? ['Alter'] : []),
      'Inflationsfaktor',
      ...sim.scenarios.flatMap((sc) => [
        `${sc.name} (${isFam ? 'Familie' : 'Persönlich'} Jahr)`,
        `${sc.name} (${isFam ? 'Familie' : 'Persönlich'} Kumuliert)`
      ])
    ];

    const years = sim.scenarios[0].yearly;
    const lines = [headers.join(sep)];

    years.forEach((yInfo, yIdx) => {
      const row = [
        yInfo.year,
        ...(sim.birthYear ? [yInfo.age ?? ''] : []),
        yInfo.inflFactor.toFixed(4).replace('.', ','),
        ...sim.scenarios.flatMap((sc) => {
          const yr = sc.yearly[yIdx];
          const ann = Math.round(isFam ? yr.familyAnnual : yr.motherAnnual);
          const cum = Math.round(isFam ? yr.familyCumEnd : yr.motherCumEnd);
          return [ann, cum];
        })
      ];
      lines.push(row.join(sep));
    });

    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `pensionsrechner-${isFam ? 'familie' : 'persoenlich'}-${sim.startYear}-${sim.endYear}.csv`);
    showToast('CSV-Tabelle exportiert');
  }

  function exportExcel() {
    if (!lastSimulation || lastSimulation.error || !window.PensionExcel) return;
    try {
      const blob = window.PensionExcel.createExcelBlob(lastSimulation, state);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `pensionsrechner-${dateStr}.xlsx`);
      showToast('Excel-Datei (.xlsx) heruntergeladen');
    } catch (_) {
      showToast('Fehler beim Erstellen der Excel-Datei');
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- Event Wiring ----------
  function bindGlobalEvents() {
    const bindNumber = (el, key, min = 0) => {
      el.addEventListener('input', () => {
        const val = el.value === '' ? 0 : Number(el.value);
        if (Number.isFinite(val)) {
          state[key] = Math.max(min, val);
          recalculateAndRender();
        }
      });
    };

    bindNumber(dom.farmIncomeYearly, 'farmIncomeYearly', 0);
    bindNumber(dom.uabIncomeYearly, 'uabIncomeYearly', 0);
    bindNumber(dom.inflationRate, 'inflationRate', 0);
    bindNumber(dom.brotherTakesFarmPct, 'brotherTakesFarmPct', 0);
    bindNumber(dom.brotherTakesUabPct, 'brotherTakesUabPct', 0);
    bindNumber(dom.motherWeeklyHours, 'motherWeeklyHours', 0);

    dom.motherBirthYear.addEventListener('input', () => {
      const raw = dom.motherBirthYear.value.trim();
      state.motherBirthYear = raw === '' ? '' : parseInt(raw, 10);
      recalculateAndRender();
    });

    dom.startMonth.addEventListener('change', () => {
      state.startMonth = parseInt(dom.startMonth.value, 10) || 1;
      recalculateAndRender();
    });

    dom.startYear.addEventListener('input', () => {
      const y = parseInt(dom.startYear.value, 10);
      if (y >= 2000 && y <= 2100) {
        state.startYear = y;
        recalculateAndRender();
      }
    });

    dom.endMonth.addEventListener('change', () => {
      state.endMonth = parseInt(dom.endMonth.value, 10) || 12;
      recalculateAndRender();
    });

    dom.endYear.addEventListener('input', () => {
      const y = parseInt(dom.endYear.value, 10);
      if (y >= 2000 && y <= 2120) {
        state.endYear = y;
        recalculateAndRender();
      }
    });

    dom.endYearSlider.addEventListener('input', () => {
      const y = parseInt(dom.endYearSlider.value, 10);
      state.endYear = y;
      dom.endYear.value = y;
      recalculateAndRender();
    });

    dom.includeStatusQuo.addEventListener('change', () => {
      state.includeStatusQuo = dom.includeStatusQuo.checked;
      recalculateAndRender();
    });

    dom.btnAddScenario.addEventListener('click', addNewScenario);

    dom.btnResetDefaults.addEventListener('click', () => {
      if (window.confirm('Alle Eingaben auf die Standardwerte zurücksetzen?')) {
        state = createDefaultState();
        syncBaseInputsFromState();
        renderScenarioInputs();
        recalculateAndRender();
        showToast('Standardwerte wiederhergestellt');
      }
    });

    // Segmented Toggles
    document.querySelectorAll('[data-perspective]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.perspective = btn.dataset.perspective;
        syncSegmentedButtons();
        recalculateAndRender();
      });
    });

    document.querySelectorAll('[data-chartmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chartMode = btn.dataset.chartmode;
        syncSegmentedButtons();
        recalculateAndRender();
      });
    });

    document.querySelectorAll('[data-valuemode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.valueMode = btn.dataset.valuemode;
        syncSegmentedButtons();
        recalculateAndRender();
      });
    });

    document.querySelectorAll('[data-tablemetric]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tableMetric = btn.dataset.tablemetric;
        syncSegmentedButtons();
        if (lastSimulation) renderYearlyTable(lastSimulation);
        saveState(state);
      });
    });

    // Mobile Quick-Jump Active State + Scroll-Spy
    const jumpLinks = Array.from(document.querySelectorAll('.jump-link'));
    const trackedSections = jumpLinks
      .map((link) => ({
        link,
        id: link.dataset.section,
        el: document.getElementById(link.dataset.section)
      }))
      .filter((item) => item.el);

    const setActiveJump = (sectionId) => {
      jumpLinks.forEach((l) => {
        l.classList.toggle('active', l.dataset.section === sectionId);
      });
    };

    let scrollSpyLockedUntil = 0;
    let scrollTicking = false;

    const updateScrollSpy = () => {
      scrollTicking = false;
      if (Date.now() < scrollSpyLockedUntil || trackedSections.length === 0) return;

      const headerEl = document.querySelector('.app-header');
      const headerHeight = headerEl ? headerEl.offsetHeight : 110;
      const threshold = headerHeight + 40;

      // Ganz oben -> erster Abschnitt
      if (window.scrollY < 32) {
        setActiveJump(trackedSections[0].id);
        return;
      }

      // Ganz unten -> letzter Abschnitt (z. B. Tabelle)
      const nearBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 24);
      if (nearBottom) {
        setActiveJump(trackedSections[trackedSections.length - 1].id);
        return;
      }

      let currentId = trackedSections[0].id;
      for (const item of trackedSections) {
        const rect = item.el.getBoundingClientRect();
        if (rect.top <= threshold) {
          currentId = item.id;
        }
      }
      setActiveJump(currentId);
    };

    jumpLinks.forEach((link) => {
      link.addEventListener('click', () => {
        setActiveJump(link.dataset.section);
        scrollSpyLockedUntil = Date.now() + 700;
      });
    });

    window.addEventListener('scroll', () => {
      if (!scrollTicking) {
        scrollTicking = true;
        window.requestAnimationFrame(updateScrollSpy);
      }
    }, { passive: true });

    window.addEventListener('resize', () => {
      if (!scrollTicking) {
        scrollTicking = true;
        window.requestAnimationFrame(updateScrollSpy);
      }
    }, { passive: true });

    updateScrollSpy();

    // Export / Import / Print
    dom.btnExportJson.addEventListener('click', exportJson);
    dom.inputImportJson.addEventListener('change', (e) => {
      importJson(e.target.files[0]);
      e.target.value = '';
    });
    dom.btnExportCsv.addEventListener('click', exportCsv);
    dom.btnExportExcel.addEventListener('click', exportExcel);
    dom.btnExportExcelHeader.addEventListener('click', exportExcel);
    dom.btnPrint.addEventListener('click', () => window.print());

    // PWA Installation
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      dom.btnInstallPwa.classList.remove('hidden');
    });

    dom.btnInstallPwa.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      dom.btnInstallPwa.classList.add('hidden');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        // Stiller Fallback, wenn lokal ohne HTTPS/Server geöffnet
      });
    }
  }

  // ---------- Init ----------
  function init() {
    cacheDom();
    chartInstance = new window.TimelineChart(dom.chartContainer, dom.mainChartSvg, dom.chartTooltip);
    syncBaseInputsFromState();
    renderScenarioInputs();
    bindGlobalEvents();
    recalculateAndRender();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
