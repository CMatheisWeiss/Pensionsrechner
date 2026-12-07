/**
 * Pensionsrechner – Nativer Excel-Export (.xlsx / OpenXML)
 * Erzeugt eine standardkonforme, mehrseitige .xlsx-Arbeitsmappe komplett lokal
 * ohne externe Abhängigkeiten (funktioniert 100 % offline in Excel, LibreOffice & Numbers).
 *
 * Arbeitsblätter:
 *  1. Übersicht           – Rahmenbedingungen, Szenario-Vergleich & Break-Even
 *  2. Persönlich (Jahre)  – Jahresverlauf & kumulierte Summen (Persönlich)
 *  3. Familie (Jahre)     – Jahresverlauf & kumulierte Summen (Familieneinkommen)
 */

(function (root) {
  'use strict';

  const encoder = new TextEncoder();

  // ---------- CRC32 & Minimal ZIP Builder (Store / Method 0) ----------
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function getDosDateTime(date) {
    const d = date || new Date();
    const year = Math.max(1980, Math.min(2107, d.getFullYear()));
    const dosTime = ((d.getHours() & 0x1f) << 11) |
                    ((d.getMinutes() & 0x3f) << 5) |
                    ((d.getSeconds() >> 1) & 0x1f);
    const dosDate = (((year - 1980) & 0x7f) << 9) |
                    (((d.getMonth() + 1) & 0x0f) << 5) |
                    (d.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  function buildZip(files) {
    const { dosTime, dosDate } = getDosDateTime(new Date());
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const dataBytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local File Header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);          // Version needed 2.0
      lv.setUint16(6, 0x0800, true);      // UTF-8 Flag
      lv.setUint16(8, 0, true);           // Method 0 = STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);          // Version made by
      cv.setUint16(6, 20, true);          // Version needed
      cv.setUint16(8, 0x0800, true);      // UTF-8 Flag
      cv.setUint16(10, 0, true);          // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    // End of Central Directory Record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of localParts) { out.set(part, pos); pos += part.length; }
    for (const part of centralParts) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);

    return new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }

  // ---------- XML / OpenXML Helpers ----------
  function xmlEsc(val) {
    return String(val ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(colIdx) {
    let n = colIdx + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function sanitizeSheetName(name) {
    return String(name || 'Blatt')
      .replace(/[\\/*?:\[\]]/g, ' ')
      .trim()
      .slice(0, 31) || 'Blatt';
  }

  // Style IDs matching buildStylesXml()
  const ST = {
    DEFAULT: 0,
    TITLE: 1,
    SECTION: 2,
    HEADER: 3,
    EUR: 4,
    EUR_TOTAL: 5,
    PCT: 6,
    INT: 7,
    BOLD: 8,
    TOTAL_LABEL: 9,
    TEXT: 10,
    EUR_DEC: 11,
    INT_TOTAL: 12
  };

  function cellStr(v, s = ST.TEXT) {
    return { t: 'str', v: String(v ?? ''), s };
  }

  function cellNum(v, s = ST.EUR) {
    const n = Number(v);
    if (!Number.isFinite(n)) return cellStr('', s);
    return { t: 'num', v: n, s };
  }

  function buildStylesXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="#,##0 &quot;€&quot;"/>
    <numFmt numFmtId="165" formatCode="#,##0.00 &quot;€&quot;"/>
    <numFmt numFmtId="166" formatCode="0.0%"/>
    <numFmt numFmtId="167" formatCode="#,##0"/>
  </numFmts>
  <fonts count="5">
    <font><sz val="11"/><color rgb="FF0F1F1A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F1F1A"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF144535"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF144535"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF144535"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECF6F2"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F3"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left/><right/><top/>
      <bottom style="thin"><color rgb="FFD8E2DD"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/>
      <top style="thin"><color rgb="FF144535"/></top>
      <bottom style="double"><color rgb="FF144535"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="13">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="167" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
  }

  function buildWorksheetXml(rows, colWidths) {
    let maxCols = 0;
    for (const r of rows) {
      if (r.length > maxCols) maxCols = r.length;
    }

    const widths = new Array(maxCols).fill(12);
    for (let c = 0; c < maxCols; c++) {
      if (colWidths && colWidths[c]) {
        widths[c] = colWidths[c];
        continue;
      }
      let best = 12;
      for (const r of rows) {
        const cell = r[c];
        if (!cell) continue;
        const txt = cell.t === 'num' ? String(Math.round(cell.v)).length + 5 : String(cell.v).length;
        if (txt + 3 > best) best = txt + 3;
      }
      widths[c] = Math.min(42, Math.max(11, best));
    }

    const colsXml = widths.length > 0
      ? `<cols>${widths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols>`
      : '';

    const rowsXml = rows.map((row, rIdx) => {
      const rNum = rIdx + 1;
      const isHeaderRow = row.some((c) => c && c.s === ST.HEADER);
      const htAttr = isHeaderRow ? ' ht="28" customHeight="1"' : '';
      const cellsXml = row.map((cell, cIdx) => {
        if (!cell || (cell.t === 'str' && cell.v === '' && cell.s === ST.DEFAULT)) return '';
        const ref = `${colLetter(cIdx)}${rNum}`;
        const sAttr = cell.s ? ` s="${cell.s}"` : '';
        if (cell.t === 'num') {
          return `<c r="${ref}"${sAttr}><v>${cell.v}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${xmlEsc(cell.v)}</t></is></c>`;
      }).join('');
      return `<row r="${rNum}"${htAttr}>${cellsXml}</row>`;
    }).join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
  }

  function buildWorkbookBlob(sheets) {
    const contentOverrides = sheets.map((_, i) =>
      `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('\n');

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${contentOverrides}
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const sheetTags = sheets.map((sh, i) =>
      `    <sheet name="${xmlEsc(sanitizeSheetName(sh.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    ).join('\n');

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${sheetTags}
  </sheets>
</workbook>`;

    const sheetRels = sheets.map((_, i) =>
      `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ).join('\n');

    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRels}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const zipEntries = [
      { name: '[Content_Types].xml', content: contentTypes },
      { name: '_rels/.rels', content: rootRels },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRels },
      { name: 'xl/styles.xml', content: buildStylesXml() }
    ];

    sheets.forEach((sh, i) => {
      zipEntries.push({
        name: `xl/worksheets/sheet${i + 1}.xml`,
        content: buildWorksheetXml(sh.rows, sh.colWidths)
      });
    });

    return buildZip(zipEntries);
  }

  // ---------- Pensionsrechner-Arbeitsmappe zusammenstellen ----------
  function buildOverviewSheet(sim, state) {
    const Engine = root.PensionEngine;
    const modeLabel = sim.valueMode === 'nominal'
      ? `Nominal (inkl. ${sim.inflationRate.toLocaleString('de-AT')} % Inflation/Jahr)`
      : 'Real (heutige Kaufkraft)';

    const rows = [
      [cellStr('Pensionsrechner – Auswertung & Szenarienvergleich', ST.TITLE)],
      [cellStr(`Erstellt am ${new Date().toLocaleDateString('de-AT')} · Berechnung: ${modeLabel} · Alle Werte Netto`, ST.DEFAULT)],
      [],
      [cellStr('1. Basisdaten & Zeitraum', ST.SECTION), cellStr('', ST.SECTION)],
      [cellStr('Landwirtschaft (Netto / Jahr)', ST.BOLD), cellNum(state.farmIncomeYearly, ST.EUR)],
      [cellStr('Urlaub am Bauernhof (Netto / Jahr)', ST.BOLD), cellNum(state.uabIncomeYearly, ST.EUR)],
      [cellStr('Gesamtbetrieb (Netto / Jahr)', ST.BOLD), cellNum(sim.bizYearlyBase, ST.EUR)],
      [cellStr('Betrachtungszeitraum', ST.BOLD), cellStr(`${Engine.formatMonthYear(sim.startYear, sim.startMonth, sim.birthYear)} bis ${Engine.formatMonthYear(sim.endYear, sim.endMonth, sim.birthYear)} (${sim.durationYears.toFixed(1)} Jahre)`, ST.TEXT)],
      [cellStr('Durchschnittliche Inflation / Jahr', ST.BOLD), cellNum(sim.inflationRate / 100, ST.PCT)],
      [cellStr('Geburtsjahr', ST.BOLD), sim.birthYear ? cellNum(sim.birthYear, ST.INT) : cellStr('–', ST.TEXT)],
      [cellStr('Hofnachfolge übernimmt LW / UaB', ST.BOLD), cellStr(`${state.brotherTakesFarmPct} % / ${state.brotherTakesUabPct} %`, ST.TEXT)],
      [cellStr('Arbeitszeit (LW + UaB)', ST.BOLD), cellStr(sim.motherWeeklyHours > 0 ? `${sim.motherWeeklyHours} Std./Woche` : 'Nicht angegeben', ST.TEXT)],
      [],
      [cellStr('2. Szenarien im direkten Vergleich', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION)],
      [
        cellStr('Szenario', ST.HEADER),
        cellStr('Antritt / Übergabe', ST.HEADER),
        cellStr('Monatspension Netto (14×)', ST.HEADER),
        cellStr('Jahrespension Basis (14×)', ST.HEADER),
        cellStr('Persönlich Gesamt', ST.HEADER),
        cellStr('Hofnachfolge Gesamt', ST.HEADER),
        cellStr('Familie Gesamt', ST.HEADER),
        cellStr('Ø Monat Persönlich', ST.HEADER),
        cellStr('Arbeitsstunden', ST.HEADER)
      ]
    ];

    for (const sc of sim.scenarios) {
      rows.push([
        cellStr(sc.name, ST.BOLD),
        cellStr(sc.handoverLabel, ST.TEXT),
        sc.isStatusQuo ? cellStr('–', ST.TEXT) : cellNum(sc.monthlyPensionNet, ST.EUR),
        sc.isStatusQuo ? cellStr('–', ST.TEXT) : cellNum(sc.pensionYearlyBase, ST.EUR),
        cellNum(Math.round(sc.totalMother), ST.EUR),
        cellNum(Math.round(sc.totalBrother), ST.EUR),
        cellNum(Math.round(sc.totalFamily), ST.EUR),
        cellNum(Math.round(sc.avgMotherMonthly), ST.EUR),
        sim.motherWeeklyHours > 0 ? cellNum(Math.round(sc.workingHoursMother), ST.INT) : cellStr('–', ST.TEXT)
      ]);
    }

    // Break-Even Abschnitt
    const allBe = [
      ...sim.breakEvens.mother.map((b) => ({ ...b, scope: 'Persönlich' })),
      ...sim.breakEvens.family.map((b) => ({ ...b, scope: 'Familie' }))
    ];

    rows.push([]);
    rows.push([cellStr('3. Break-Even-Punkte (Schnittpunkte)', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION), cellStr('', ST.SECTION)]);
    rows.push([
      cellStr('Perspektive', ST.HEADER),
      cellStr('Überholende Option', ST.HEADER),
      cellStr('Überholte Option', ST.HEADER),
      cellStr('Zeitpunkt', ST.HEADER),
      cellStr('Kumulierter Wert', ST.HEADER)
    ]);

    if (allBe.length === 0) {
      rows.push([cellStr('Kein Schnittpunkt im gewählten Zeitraum', ST.TEXT)]);
    } else {
      for (const be of allBe) {
        rows.push([
          cellStr(be.scope, ST.TEXT),
          cellStr(be.overtaking.name, ST.BOLD),
          cellStr(be.overtaken.name, ST.TEXT),
          cellStr(be.label, ST.TEXT),
          cellNum(Math.round(be.value), ST.EUR)
        ]);
      }
    }

    return {
      name: 'Übersicht',
      rows,
      colWidths: [30, 22, 20, 20, 20, 20, 20, 18, 16]
    };
  }

  function buildYearlySheet(sim, perspective) {
    const isFam = perspective === 'family';
    const sheetTitle = isFam ? 'Familieneinkommen (Gesamt)' : 'Persönliches Einkommen';
    const sheetName = isFam ? 'Familie (Jahre)' : 'Persönlich (Jahre)';

    const headers = [
      cellStr('Jahr', ST.HEADER),
      ...(sim.birthYear ? [cellStr('Alter', ST.HEADER)] : []),
      cellStr('Inflation kum.', ST.HEADER),
      ...sim.scenarios.flatMap((sc) => [
        cellStr(`${sc.name} (Jahr)`, ST.HEADER),
        cellStr(`${sc.name} (Kumuliert)`, ST.HEADER)
      ])
    ];

    const rows = [
      [cellStr(`Jahresverlauf – ${sheetTitle}`, ST.TITLE)],
      [cellStr(sim.valueMode === 'nominal'
        ? `Nominal inkl. ${sim.inflationRate.toLocaleString('de-AT')} % Inflation/Jahr · Alle Werte Netto`
        : 'Real (heutige Kaufkraft) · Alle Werte Netto', ST.DEFAULT)],
      [],
      headers
    ];

    const years = sim.scenarios[0]?.yearly || [];
    years.forEach((yInfo, yIdx) => {
      const row = [
        cellNum(yInfo.year, ST.INT),
        ...(sim.birthYear ? [yInfo.age !== null ? cellNum(yInfo.age, ST.INT) : cellStr('', ST.TEXT)] : []),
        cellNum(sim.valueMode === 'nominal' ? (yInfo.inflFactor - 1) : 0, ST.PCT),
        ...sim.scenarios.flatMap((sc) => {
          const yr = sc.yearly[yIdx];
          const ann = Math.round(isFam ? yr.familyAnnual : yr.motherAnnual);
          const cum = Math.round(isFam ? yr.familyCumEnd : yr.motherCumEnd);
          return [cellNum(ann, ST.EUR), cellNum(cum, ST.EUR)];
        })
      ];
      rows.push(row);
    });

    // Summenzeile
    const totalRow = [
      cellStr('Gesamtsumme', ST.TOTAL_LABEL),
      ...(sim.birthYear ? [cellStr('', ST.TOTAL_LABEL)] : []),
      cellStr(`${sim.durationYears.toFixed(1)} J.`, ST.TOTAL_LABEL),
      ...sim.scenarios.flatMap((sc) => {
        const tot = Math.round(isFam ? sc.totalFamily : sc.totalMother);
        return [cellNum(tot, ST.EUR_TOTAL), cellNum(tot, ST.EUR_TOTAL)];
      })
    ];
    rows.push(totalRow);

    const colWidths = [
      12,
      ...(sim.birthYear ? [10] : []),
      15,
      ...sim.scenarios.flatMap(() => [19, 20])
    ];

    return { name: sheetName, rows, colWidths };
  }

  function createExcelBlob(sim, state) {
    const sheets = [
      buildOverviewSheet(sim, state),
      buildYearlySheet(sim, 'mother'),
      buildYearlySheet(sim, 'family')
    ];
    return buildWorkbookBlob(sheets);
  }

  root.PensionExcel = {
    createExcelBlob
  };
}(typeof self !== 'undefined' ? self : this));
