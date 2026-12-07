/**
 * Pensionsrechner – Interaktives Retina-SVG-Liniendiagramm
 * Null externe Abhängigkeiten, 100 % offline-fähig, Touch- & Maus-Fadenkreuz,
 * Übergabe-Markierungen & Break-Even-Schnittpunkte.
 */

(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function formatCompactEuro(val) {
    const abs = Math.abs(val);
    if (abs >= 1000000) {
      return `${(val / 1000000).toLocaleString('de-AT', { maximumFractionDigits: 2 })} Mio €`;
    }
    if (abs >= 10000) {
      return `${Math.round(val / 1000).toLocaleString('de-AT')} T€`;
    }
    return `${Math.round(val).toLocaleString('de-AT')} €`;
  }

  function formatFullEuro(val) {
    return `${Math.round(val).toLocaleString('de-AT')} €`;
  }

  function niceTicks(maxVal, targetCount) {
    if (maxVal <= 0) return [0, 1000];
    const roughStep = maxVal / Math.max(2, targetCount);
    const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const norm = roughStep / mag;
    let step;
    if (norm <= 1) step = 1 * mag;
    else if (norm <= 2) step = 2 * mag;
    else if (norm <= 2.5) step = 2.5 * mag;
    else if (norm <= 5) step = 5 * mag;
    else step = 10 * mag;

    const top = Math.ceil(maxVal / step) * step;
    const ticks = [];
    for (let v = 0; v <= top + step * 0.001; v += step) {
      ticks.push(Math.round(v));
    }
    return ticks;
  }

  class TimelineChart {
    constructor(containerEl, svgEl, tooltipEl) {
      this.container = containerEl;
      this.svg = svgEl;
      this.tooltip = tooltipEl;
      this.lastState = null;
      this.activeIndex = null;

      this._bindEvents();

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          if (this.lastState) {
            this.render(this.lastState.sim, this.lastState.options);
          }
        });
        this.resizeObserver.observe(this.container);
      }
    }

    _bindEvents() {
      const handlePointer = (clientX) => {
        if (!this.lastState || !this.plotArea) return;
        const rect = this.svg.getBoundingClientRect();
        const cssX = clientX - rect.left;
        const scaleX = this.svgWidth / (rect.width || this.svgWidth);
        const x = cssX * scaleX;
        const { left, width, totalMonths } = this.plotArea;
        if (width <= 0 || totalMonths < 1) return;

        const clamped = Math.max(left, Math.min(left + width, x));
        const ratio = (clamped - left) / width;
        const idx = Math.round(ratio * (totalMonths - 1));
        this._showHover(idx, cssX, rect.width);
      };

      this.svg.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse' || e.buttons > 0) {
          handlePointer(e.clientX);
        }
      });

      this.svg.addEventListener('pointerdown', (e) => {
        handlePointer(e.clientX);
      });

      this.svg.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse') {
          this._hideHover();
        }
      });

      this.svg.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) {
          handlePointer(e.touches[0].clientX);
        }
      }, { passive: true });

      this.svg.addEventListener('touchmove', (e) => {
        if (e.touches && e.touches.length === 1) {
          handlePointer(e.touches[0].clientX);
        }
      }, { passive: true });
    }

    render(sim, options) {
      this.lastState = { sim, options };
      this._hideHover();

      const svg = this.svg;
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      if (!sim || sim.error || !sim.scenarios || sim.scenarios.length === 0) {
        this._renderEmpty('Mindestens eine Pensions-Option aktivieren, um den Graphen anzuzeigen.');
        return;
      }

      const perspective = options.perspective === 'family' ? 'family' : 'mother';
      const chartMode = options.chartMode === 'monthly' ? 'monthly' : 'cumulative';
      const metricKey = perspective === 'family'
        ? (chartMode === 'monthly' ? 'familyMonthly' : 'familyCum')
        : (chartMode === 'monthly' ? 'motherMonthly' : 'motherCum');

      const width = Math.max(300, Math.floor(this.container.clientWidth || 680));
      this.svgWidth = width;
      const isNarrow = width < 520;
      const height = isNarrow ? 310 : 370;

      const pad = {
        top: 22,
        right: isNarrow ? 14 : 24,
        bottom: 44,
        left: isNarrow ? 58 : 74
      };

      const plotW = width - pad.left - pad.right;
      const plotH = height - pad.top - pad.bottom;
      const totalMonths = sim.totalMonths;

      this.plotArea = {
        left: pad.left,
        top: pad.top,
        width: plotW,
        height: plotH,
        totalMonths,
        metricKey,
        perspective,
        chartMode
      };

      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));

      // Maximalwert bestimmen
      let maxVal = 0;
      for (const sc of sim.scenarios) {
        for (const p of sc.points) {
          if (p[metricKey] > maxVal) maxVal = p[metricKey];
        }
      }
      maxVal = maxVal > 0 ? maxVal * 1.06 : 1000;

      const yTicks = niceTicks(maxVal, isNarrow ? 4 : 5);
      const yMax = yTicks[yTicks.length - 1];

      const xScale = (idx) => {
        if (totalMonths <= 1) return pad.left + plotW / 2;
        return pad.left + (idx / (totalMonths - 1)) * plotW;
      };
      const yScale = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

      this.xScale = xScale;
      this.yScale = yScale;

      // SVG Defs für modernen Flächen-Farbverlauf der führenden Kurve
      const defs = el('defs');
      const leaderSc = [...sim.scenarios].sort((a, b) =>
        b.points[totalMonths - 1][metricKey] - a.points[totalMonths - 1][metricKey]
      )[0];

      const bgGrad = el('linearGradient', { id: 'plotBgGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
      bgGrad.appendChild(el('stop', { offset: '0%', 'stop-color': '#f8fbfa' }));
      bgGrad.appendChild(el('stop', { offset: '100%', 'stop-color': '#ffffff' }));
      defs.appendChild(bgGrad);

      if (leaderSc && chartMode === 'cumulative') {
        const areaGrad = el('linearGradient', { id: 'leaderAreaGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
        areaGrad.appendChild(el('stop', { offset: '0%', 'stop-color': leaderSc.color, 'stop-opacity': '0.13' }));
        areaGrad.appendChild(el('stop', { offset: '100%', 'stop-color': leaderSc.color, 'stop-opacity': '0.0' }));
        defs.appendChild(areaGrad);
      }
      svg.appendChild(defs);

      // Hintergrundfläche Plot
      svg.appendChild(el('rect', {
        x: pad.left,
        y: pad.top,
        width: plotW,
        height: plotH,
        rx: 10,
        fill: 'url(#plotBgGrad)'
      }));

      // Horizontale Gridlines + Y-Achsen-Labels
      const gridG = el('g', { class: 'chart-grid' });
      for (const tick of yTicks) {
        const y = yScale(tick);
        gridG.appendChild(el('line', {
          x1: pad.left,
          x2: pad.left + plotW,
          y1: y,
          y2: y,
          stroke: tick === 0 ? '#cfc9bc' : '#e9e5dc',
          'stroke-width': tick === 0 ? 1.4 : 1
        }));

        gridG.appendChild(el('text', {
          x: pad.left - 9,
          y: y + 4,
          'text-anchor': 'end',
          fill: '#56635d',
          'font-size': isNarrow ? '10.5' : '11.5',
          'font-family': 'inherit'
        }, formatCompactEuro(tick)));
      }
      svg.appendChild(gridG);

      // X-Achsen-Ticks (Jahresanfänge oder gleichmäßige Schritte)
      const xTicksG = el('g', { class: 'chart-xaxis' });
      const totalYears = Math.max(1, sim.endYear - sim.startYear);
      const maxXLabels = isNarrow ? 5 : 9;
      const yearStep = Math.max(1, Math.ceil(totalYears / maxXLabels));

      const drawnYears = new Set();
      for (let i = 0; i < totalMonths; i++) {
        const t = sim.timeline[i];
        const isFirst = i === 0;
        const isLast = i === totalMonths - 1;
        const isJanTick = t.month === 1 && ((t.year - sim.startYear) % yearStep === 0);

        if (isJanTick || isFirst || isLast) {
          // Überlappung mit erstem/letztem Label vermeiden
          if (drawnYears.has(t.year) && !isLast) continue;
          const x = xScale(i);

          if (!isFirst && !isLast) {
            if (x - pad.left < 34 || (pad.left + plotW) - x < 34) continue;
          }
          drawnYears.add(t.year);

          xTicksG.appendChild(el('line', {
            x1: x,
            x2: x,
            y1: pad.top,
            y2: pad.top + plotH,
            stroke: '#efece4',
            'stroke-width': 1
          }));

          xTicksG.appendChild(el('text', {
            x,
            y: pad.top + plotH + 18,
            'text-anchor': isFirst ? 'start' : (isLast ? 'end' : 'middle'),
            fill: '#56635d',
            'font-size': isNarrow ? '10.5' : '11.5',
            'font-weight': '600'
          }, String(t.year)));

          if (t.age !== null) {
            xTicksG.appendChild(el('text', {
              x,
              y: pad.top + plotH + 32,
              'text-anchor': isFirst ? 'start' : (isLast ? 'end' : 'middle'),
              fill: '#8b9691',
              'font-size': '10'
            }, `${t.age} J.`));
          }
        }
      }
      svg.appendChild(xTicksG);

      // Vertikale Übergabe-Markierungen (Pensionsantritte)
      const handoverG = el('g', { class: 'chart-handovers' });
      const usedHandoverX = [];
      for (const sc of sim.scenarios) {
        if (sc.isStatusQuo || sc.handoverIndexInTimeline < 0) continue;
        const x = xScale(sc.handoverIndexInTimeline);
        handoverG.appendChild(el('line', {
          x1: x,
          x2: x,
          y1: pad.top,
          y2: pad.top + plotH,
          stroke: sc.color,
          'stroke-width': 1.2,
          'stroke-dasharray': '3 4',
          opacity: 0.45
        }));

        // Kleiner Marker oben
        const tooClose = usedHandoverX.some((ux) => Math.abs(ux - x) < 16);
        if (!tooClose) {
          usedHandoverX.push(x);
          handoverG.appendChild(el('circle', {
            cx: x,
            cy: pad.top + 5,
            r: 3.5,
            fill: sc.color,
            opacity: 0.85
          }));
        }
      }
      svg.appendChild(handoverG);

      // Kurven zeichnen (Status Quo zuerst, damit Pensions-Optionen darüber liegen)
      const ordered = [...sim.scenarios].sort((a, b) => (a.isStatusQuo ? -1 : b.isStatusQuo ? 1 : 0));
      const linesG = el('g', { class: 'chart-lines' });

      // Bei vielen Punkten leicht ausdünnen (jeder 1. oder 2. Monat) für flüssige SVG-Performance
      const stride = totalMonths > 360 ? 2 : 1;

      for (const sc of ordered) {
        let d = '';
        for (let i = 0; i < totalMonths; i++) {
          if (i !== 0 && i !== totalMonths - 1 && i !== sc.handoverIndexInTimeline &&
              i !== sc.handoverIndexInTimeline - 1 && (i % stride !== 0)) {
            continue;
          }
          const x = xScale(i).toFixed(2);
          const y = yScale(sc.points[i][metricKey]).toFixed(2);
          d += (d === '' ? `M ${x} ${y}` : ` L ${x} ${y}`);
        }

        // Dezente Flächenfüllung unter der führenden Kurve im Kumuliert-Modus
        if (chartMode === 'cumulative' && leaderSc && sc.id === leaderSc.id && d !== '') {
          const areaD = `${d} L ${xScale(totalMonths - 1).toFixed(2)} ${(pad.top + plotH).toFixed(2)} L ${xScale(0).toFixed(2)} ${(pad.top + plotH).toFixed(2)} Z`;
          linesG.appendChild(el('path', {
            d: areaD,
            fill: 'url(#leaderAreaGrad)',
            stroke: 'none'
          }));
        }

        linesG.appendChild(el('path', {
          d,
          fill: 'none',
          stroke: sc.color,
          'stroke-width': sc.isStatusQuo ? 2 : 2.9,
          'stroke-dasharray': sc.isStatusQuo ? '7 5' : null,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: sc.isStatusQuo ? 0.8 : 1
        }));

        // Übergabe-Punkt direkt auf der Linie hervorheben
        if (!sc.isStatusQuo && sc.handoverIndexInTimeline >= 0) {
          const hx = xScale(sc.handoverIndexInTimeline);
          const hy = yScale(sc.points[sc.handoverIndexInTimeline][metricKey]);
          linesG.appendChild(el('circle', {
            cx: hx,
            cy: hy,
            r: 4.5,
            fill: '#ffffff',
            stroke: sc.color,
            'stroke-width': 2.5
          }));
        }

        // Endpunkt-Punkt
        const lastIdx = totalMonths - 1;
        linesG.appendChild(el('circle', {
          cx: xScale(lastIdx),
          cy: yScale(sc.points[lastIdx][metricKey]),
          r: sc.isStatusQuo ? 3 : 4,
          fill: sc.color
        }));
      }
      svg.appendChild(linesG);

      // Break-Even-Schnittpunkte im kumulierten Diagramm markieren
      if (chartMode === 'cumulative') {
        const beList = sim.breakEvens[perspective] || [];
        const beG = el('g', { class: 'chart-breakevens' });
        const shown = beList.filter((b) => !b.involvesStatusQuo).slice(0, 4);
        const toDraw = shown.length > 0 ? shown : beList.slice(0, 3);

        for (const be of toDraw) {
          const bx = xScale(be.exactIndex);
          const by = yScale(be.value);
          beG.appendChild(el('circle', {
            cx: bx,
            cy: by,
            r: 6.5,
            fill: '#fdf3e3',
            stroke: '#c97a16',
            'stroke-width': 2
          }));
          beG.appendChild(el('circle', {
            cx: bx,
            cy: by,
            r: 2.3,
            fill: '#c97a16'
          }));
        }
        svg.appendChild(beG);
      }

      // Hover-Layer (Fadenkreuz + aktive Punkte)
      this.hoverG = el('g', { class: 'chart-hover-layer hidden' });
      this.crosshairLine = el('line', {
        x1: pad.left,
        x2: pad.left,
        y1: pad.top,
        y2: pad.top + plotH,
        stroke: '#1a2420',
        'stroke-width': 1.2,
        'stroke-dasharray': '3 3',
        opacity: 0.55
      });
      this.hoverG.appendChild(this.crosshairLine);

      this.hoverDots = ordered.map((sc) => {
        const dot = el('circle', {
          cx: 0,
          cy: 0,
          r: 5,
          fill: sc.color,
          stroke: '#ffffff',
          'stroke-width': 2
        });
        this.hoverG.appendChild(dot);
        return { sc, dot };
      });
      svg.appendChild(this.hoverG);

      // Transparenter Interaktions-Overlay
      svg.appendChild(el('rect', {
        x: pad.left,
        y: pad.top,
        width: plotW,
        height: plotH,
        fill: 'transparent',
        style: 'cursor: crosshair;'
      }));
    }

    _showHover(index, svgX, svgWidth) {
      if (!this.lastState || !this.hoverG) return;
      const { sim, options } = this.lastState;
      const { metricKey, perspective, chartMode } = this.plotArea;
      const t = sim.timeline[index];
      if (!t) return;

      const x = this.xScale(index);
      this.crosshairLine.setAttribute('x1', x.toFixed(1));
      this.crosshairLine.setAttribute('x2', x.toFixed(1));

      for (const item of this.hoverDots) {
        const val = item.sc.points[index][metricKey];
        item.dot.setAttribute('cx', x.toFixed(1));
        item.dot.setAttribute('cy', this.yScale(val).toFixed(1));
      }

      this.hoverG.classList.remove('hidden');

      // Tooltip-Inhalt sortiert nach höchstem Wert an diesem Zeitpunkt
      const rows = [...sim.scenarios]
        .map((sc) => ({ sc, pt: sc.points[index] }))
        .sort((a, b) => b.pt[metricKey] - a.pt[metricKey]);

      const dateTitle = t.age !== null ? `${t.label} (${t.age} J.)` : t.label;
      const unitTag = chartMode === 'monthly' ? 'Ø/Monat' : 'Kumuliert';

      let html = `<div class="tooltip-title"><span>${dateTitle}</span><span>${unitTag}</span></div>`;
      for (const { sc, pt } of rows) {
        const val = pt[metricKey];
        html += `
          <div class="tooltip-row">
            <span class="tooltip-name">
              <span class="tooltip-dot" style="background:${sc.color}"></span>
              ${escapeHtml(sc.name)}
            </span>
            <span class="tooltip-val">${formatFullEuro(val)}</span>
          </div>
        `;
        if (perspective === 'family' && !sc.isStatusQuo) {
          const mVal = chartMode === 'monthly' ? pt.motherMonthly : pt.motherCum;
          const bVal = chartMode === 'monthly' ? pt.brotherMonthly : pt.brotherCum;
          html += `<div class="tooltip-split">Persönlich: ${formatFullEuro(mVal)} · Nachfolge: ${formatFullEuro(bVal)}</div>`;
        }
      }

      this.tooltip.innerHTML = html;
      this.tooltip.classList.remove('hidden');

      // Intelligente Positionierung (links oder rechts vom Fadenkreuz)
      const tipW = this.tooltip.offsetWidth || 230;
      const margin = 12;
      let leftPos = svgX + margin;
      if (leftPos + tipW > svgWidth - 6) {
        leftPos = Math.max(6, svgX - tipW - margin);
      }
      this.tooltip.style.left = `${Math.round(leftPos)}px`;
      this.tooltip.style.top = '10px';
    }

    _hideHover() {
      if (this.hoverG) this.hoverG.classList.add('hidden');
      if (this.tooltip) this.tooltip.classList.add('hidden');
    }

    _renderEmpty(msg) {
      const svg = this.svg;
      svg.setAttribute('viewBox', '0 0 600 220');
      svg.setAttribute('width', '600');
      svg.setAttribute('height', '220');
      svg.appendChild(el('text', {
        x: 300,
        y: 115,
        'text-anchor': 'middle',
        fill: '#7c8983',
        'font-size': '14'
      }, msg));
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  root.TimelineChart = TimelineChart;
}(typeof self !== 'undefined' ? self : this));
