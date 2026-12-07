/**
 * Pensionsrechner – Finanz- & Simulations-Engine
 * Reine Berechnungslogik (ohne DOM-Abhängigkeit, direkt testbar).
 *
 * Grundregeln:
 * - Landwirtschaft & Urlaub am Bauernhof: Jahres-Nettobeträge (auf 12 Monate verteilt).
 * - Pension: Monats-Nettobetrag x 14 Auszahlungen/Jahr (entspricht exakt Faktor 14/12 pro Monat).
 * - Sofortige Hofübergabe ab Pensionsantrittsdatum:
 *     - Mutter: Betriebseinkommen fällt auf 0 €, erhält ab diesem Monat Pension (14x/Jahr).
 *     - Bruder: Erhält ab diesem Monat das Betriebseinkommen (Standard: 100 % LW + 100 % UaB).
 *     - Familieneinkommen = Einkommen Mutter + Einkommen Bruder.
 * - Inflation: Alle Einkommen steigen jährlich um die durchschnittliche Inflationsrate.
 *   In der Darstellung "real" (heutige Kaufkraft) wird auf Basisjahr-Kaufkraft gerechnet.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PensionEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTH_NAMES_SHORT = [
    'Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun',
    'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'
  ];

  const MONTH_NAMES_LONG = [
    'Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
  ];

  const SCENARIO_COLORS = [
    '#0f766e', // Modern Emerald/Teal
    '#2563eb', // Cobalt Blue
    '#d97706', // Warm Amber
    '#7c3aed', // Violet
    '#e11d48', // Rose
    '#0891b2'  // Cyan
  ];

  const STATUS_QUO_COLOR = '#64748b';

  function toMonthIndex(year, month) {
    return year * 12 + (month - 1);
  }

  function formatMonthYear(year, month, birthYear) {
    const label = `${MONTH_NAMES_SHORT[month - 1]} ${year}`;
    if (birthYear && Number.isFinite(birthYear) && birthYear > 1920 && birthYear < year) {
      return `${label} (${year - birthYear} J.)`;
    }
    return label;
  }

  /**
   * Simuliert alle aktivierten Szenarien monatsgenau über den gewählten Zeitraum.
   * @param {Object} config
   * @param {string} valueMode 'nominal' | 'real'
   */
  function simulate(config, valueMode) {
    const mode = valueMode === 'real' ? 'real' : 'nominal';

    const startYear = parseInt(config.startYear, 10);
    const startMonth = parseInt(config.startMonth, 10);
    const endYear = parseInt(config.endYear, 10);
    const endMonth = parseInt(config.endMonth, 10);

    if (!Number.isFinite(startYear) || !Number.isFinite(endYear) ||
        startMonth < 1 || startMonth > 12 || endMonth < 1 || endMonth > 12) {
      return { error: 'Bitte ein gültiges Start- und Enddatum eingeben.' };
    }

    const startAbs = toMonthIndex(startYear, startMonth);
    const endAbs = toMonthIndex(endYear, endMonth);
    const totalMonths = endAbs - startAbs + 1;

    if (totalMonths < 1) {
      return { error: 'Das Enddatum muss nach dem Startdatum liegen.' };
    }
    if (totalMonths > 720) {
      return { error: 'Der Betrachtungszeitraum darf maximal 60 Jahre betragen.' };
    }

    const farmYearly = Math.max(0, Number(config.farmIncomeYearly) || 0);
    const uabYearly = Math.max(0, Number(config.uabIncomeYearly) || 0);
    const inflationRate = Math.max(0, Number(config.inflationRate) || 0);
    const inflDecimal = inflationRate / 100;

    const brotherFarmPct = Math.max(0, Number(config.brotherTakesFarmPct ?? 100)) / 100;
    const brotherUabPct = Math.max(0, Number(config.brotherTakesUabPct ?? 100)) / 100;
    const motherWeeklyHours = Math.max(0, Number(config.motherWeeklyHours) || 0);
    const hoursPerMonth = (motherWeeklyHours * 52) / 12;
    const birthYear = config.motherBirthYear ? parseInt(config.motherBirthYear, 10) : null;

    const bizBaseMonthly = (farmYearly + uabYearly) / 12;
    const brotherBaseMonthly = (farmYearly * brotherFarmPct + uabYearly * brotherUabPct) / 12;

    // Zeitachse aufbauen
    const timeline = [];
    for (let i = 0; i < totalMonths; i++) {
      const abs = startAbs + i;
      const year = Math.floor(abs / 12);
      const month = (abs % 12) + 1;
      const yearOffset = Math.floor(i / 12);
      const inflFactor = Math.pow(1 + inflDecimal, yearOffset);
      timeline.push({
        index: i,
        abs,
        year,
        month,
        yearOffset,
        inflFactor,
        label: `${MONTH_NAMES_SHORT[month - 1]} ${year}`,
        age: birthYear && birthYear < year ? year - birthYear : null
      });
    }

    // Liste der zu berechnenden Szenarien zusammenstellen
    const rawScenarios = [];
    const userOptions = Array.isArray(config.scenarios) ? config.scenarios : [];

    for (const opt of userOptions) {
      if (opt.enabled === false) continue;
      rawScenarios.push({
        id: opt.id,
        name: (opt.name || 'Pensions-Option').trim(),
        color: opt.color || SCENARIO_COLORS[0],
        isStatusQuo: false,
        startYear: parseInt(opt.startYear, 10) || startYear,
        startMonth: parseInt(opt.startMonth, 10) || 1,
        monthlyPensionNet: Math.max(0, Number(opt.monthlyPensionNet) || 0),
        oneTimeAmount: Number(opt.oneTimeAmount) || 0
      });
    }

    if (config.includeStatusQuo !== false) {
      rawScenarios.push({
        id: 'status-quo',
        name: 'Weiterbetrieb (ohne Pension)',
        color: STATUS_QUO_COLOR,
        isStatusQuo: true,
        startYear: null,
        startMonth: null,
        monthlyPensionNet: 0,
        oneTimeAmount: 0
      });
    }

    // Jedes Szenario simulieren
    const results = rawScenarios.map((sc) => {
      const handoverAbs = sc.isStatusQuo ? Infinity : toMonthIndex(sc.startYear, sc.startMonth);
      const pensionYearlyBase = sc.monthlyPensionNet * 14;
      const pensionBaseMonthly = pensionYearlyBase / 12;

      const points = new Array(totalMonths);
      const yearlyMap = new Map();

      let cumMother = 0;
      let cumBrother = 0;
      let cumFamily = 0;
      let workingMonthsMother = 0;
      let retiredMonthsMother = 0;
      let handoverIndexInTimeline = -1;

      for (let i = 0; i < totalMonths; i++) {
        const t = timeline[i];
        const factor = mode === 'nominal' ? t.inflFactor : 1;
        const isRetired = !sc.isStatusQuo && t.abs >= handoverAbs;

        if (!sc.isStatusQuo && t.abs === handoverAbs) {
          handoverIndexInTimeline = i;
        }

        let motherMonth;
        let brotherMonth;

        if (!isRetired) {
          motherMonth = bizBaseMonthly * factor;
          brotherMonth = 0;
          workingMonthsMother++;
        } else {
          motherMonth = pensionBaseMonthly * factor;
          brotherMonth = brotherBaseMonthly * factor;
          retiredMonthsMother++;
        }

        // Optionaler Einmalbetrag exakt im Übergabemonat (nur wenn innerhalb des Betrachtungszeitraums)
        if (!sc.isStatusQuo && t.abs === handoverAbs && sc.oneTimeAmount !== 0) {
          motherMonth += sc.oneTimeAmount * factor;
        }

        const familyMonth = motherMonth + brotherMonth;

        cumMother += motherMonth;
        cumBrother += brotherMonth;
        cumFamily += familyMonth;

        points[i] = {
          index: i,
          year: t.year,
          month: t.month,
          isRetired,
          motherMonthly: motherMonth,
          brotherMonthly: brotherMonth,
          familyMonthly: familyMonth,
          motherCum: cumMother,
          brotherCum: cumBrother,
          familyCum: cumFamily
        };

        // Jahresaggregation
        if (!yearlyMap.has(t.year)) {
          yearlyMap.set(t.year, {
            year: t.year,
            age: t.age,
            inflFactor: t.inflFactor,
            monthsCount: 0,
            hasHandover: false,
            motherAnnual: 0,
            brotherAnnual: 0,
            familyAnnual: 0,
            motherCumEnd: 0,
            brotherCumEnd: 0,
            familyCumEnd: 0
          });
        }
        const yr = yearlyMap.get(t.year);
        yr.monthsCount++;
        if (!sc.isStatusQuo && t.abs === handoverAbs) {
          yr.hasHandover = true;
        }
        yr.motherAnnual += motherMonth;
        yr.brotherAnnual += brotherMonth;
        yr.familyAnnual += familyMonth;
        yr.motherCumEnd = cumMother;
        yr.brotherCumEnd = cumBrother;
        yr.familyCumEnd = cumFamily;
      }

      const workingHoursMother = workingMonthsMother * hoursPerMonth;

      return {
        ...sc,
        handoverAbs,
        handoverIndexInTimeline,
        handoverLabel: sc.isStatusQuo ? 'Keine Übergabe' : formatMonthYear(sc.startYear, sc.startMonth, birthYear),
        pensionYearlyBase,
        pensionAvgMonthlyBase: pensionBaseMonthly,
        bizAvgMonthlyBase: bizBaseMonthly,
        brotherAvgMonthlyBase: brotherBaseMonthly,
        familyAfterAvgMonthlyBase: sc.isStatusQuo ? bizBaseMonthly : (pensionBaseMonthly + brotherBaseMonthly),
        totalMother: cumMother,
        totalBrother: cumBrother,
        totalFamily: cumFamily,
        avgMotherMonthly: cumMother / totalMonths,
        avgFamilyMonthly: cumFamily / totalMonths,
        workingMonthsMother,
        retiredMonthsMother,
        workingHoursMother,
        points,
        yearly: Array.from(yearlyMap.values())
      };
    });

    // Break-Even-Punkte für beide Perspektiven berechnen
    const breakEvensMother = computeBreakEvens(results, timeline, 'motherCum', birthYear);
    const breakEvensFamily = computeBreakEvens(results, timeline, 'familyCum', birthYear);

    // Beste Optionen bestimmen (einmal inkl. aller aktiven, einmal rein unter Pensions-Optionen)
    const pensionOnly = results.filter((r) => !r.isStatusQuo);

    const bestMotherAll = pickBest(results, 'totalMother');
    const bestFamilyAll = pickBest(results, 'totalFamily');
    const bestMotherPension = pickBest(pensionOnly, 'totalMother');
    const bestFamilyPension = pickBest(pensionOnly, 'totalFamily');

    return {
      error: null,
      valueMode: mode,
      totalMonths,
      durationYears: totalMonths / 12,
      startYear,
      startMonth,
      endYear,
      endMonth,
      birthYear,
      inflationRate,
      motherWeeklyHours,
      bizYearlyBase: farmYearly + uabYearly,
      bizAvgMonthlyBase: bizBaseMonthly,
      brotherYearlyBase: farmYearly * brotherFarmPct + uabYearly * brotherUabPct,
      timeline,
      scenarios: results,
      pensionScenarios: pensionOnly,
      breakEvens: {
        mother: breakEvensMother,
        family: breakEvensFamily
      },
      winners: {
        motherAll: bestMotherAll,
        familyAll: bestFamilyAll,
        motherPension: bestMotherPension,
        familyPension: bestFamilyPension
      }
    };
  }

  function pickBest(list, key) {
    if (!list || list.length === 0) return null;
    return list.reduce((best, item) => (item[key] > best[key] ? item : best), list[0]);
  }

  /**
   * Findet exakte Schnittpunkte (Break-Even) zwischen Szenarien.
   * Vergleicht Paare aus Pensions-Optionen (früher vs. später) sowie Optionen vs. Weiterbetrieb.
   */
  function computeBreakEvens(scenarios, timeline, metricKey, birthYear) {
    const crossings = [];
    const n = scenarios.length;
    if (n < 2 || timeline.length < 2) return crossings;

    const EPS = 0.5;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let a = scenarios[i];
        let b = scenarios[j];

        // Sortiere so, dass `a` das früher übergebende Szenario ist
        if (a.handoverAbs > b.handoverAbs) {
          const tmp = a;
          a = b;
          b = tmp;
        }

        // Suche echte Vorzeichenwechsel in (b - a)
        let prevSign = 0;
        let prevDiff = 0;
        let lastNonZeroIdx = 0;

        for (let m = 0; m < timeline.length; m++) {
          const diff = b.points[m][metricKey] - a.points[m][metricKey];
          const sign = Math.abs(diff) < EPS ? 0 : (diff > 0 ? 1 : -1);

          if (prevSign !== 0 && sign !== 0 && sign !== prevSign) {
            const frac = Math.abs(prevDiff) / (Math.abs(prevDiff) + Math.abs(diff));
            const exactIndex = lastNonZeroIdx + frac * (m - lastNonZeroIdx);
            const crossMonthIdx = Math.min(timeline.length - 1, Math.round(exactIndex));
            const prevVal = a.points[lastNonZeroIdx][metricKey];
            const currVal = a.points[m][metricKey];
            const crossValue = prevVal + frac * (currVal - prevVal);
            const t = timeline[crossMonthIdx];

            const overtaking = sign > 0 ? b : a;
            const overtaken = sign > 0 ? a : b;

            crossings.push({
              id: `${a.id}__${b.id}__${crossMonthIdx}`,
              scenarioA: a,
              scenarioB: b,
              overtaking,
              overtaken,
              monthIndex: crossMonthIdx,
              exactIndex,
              year: t.year,
              month: t.month,
              age: t.age,
              yearsFromStart: (crossMonthIdx + 1) / 12,
              label: formatMonthYear(t.year, t.month, birthYear),
              value: crossValue,
              involvesStatusQuo: a.isStatusQuo || b.isStatusQuo
            });
          }

          if (sign !== 0) {
            prevSign = sign;
            prevDiff = diff;
            lastNonZeroIdx = m;
          }
        }
      }
    }

    crossings.sort((x, y) => x.monthIndex - y.monthIndex);
    return crossings;
  }

  return {
    MONTH_NAMES_SHORT,
    MONTH_NAMES_LONG,
    SCENARIO_COLORS,
    STATUS_QUO_COLOR,
    formatMonthYear,
    simulate
  };
}));
