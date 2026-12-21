/*
 * Leak test report: builds the "Lower Frame / Upper Frame" tables as a real
 * Excel file (.xlsx) and as a PDF, with no external libraries.
 *
 * Report object:
 *   {
 *     date: "23-11-2026",          // shown as DATE
 *     time: "09:57",               // shown as TIME
 *     shift: "Shift-I" | "",       // optional
 *     generated: "23-11-2026 09:57",
 *     lower: [{ frameSl: "4620", leak: "4.080" }, ...],
 *     upper: [{ frameSl: "4620", leak: "0.000" }, ...]
 *   }
 */
(function (root) {
  "use strict";

  const enc = new TextEncoder();

  // ------------------------------------------------------------------ ZIP
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // files: [{ name, text }] -> Uint8Array (zip, stored / no compression)
  function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = enc.encode(f.text);
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true); // UTF-8 names
      lh.setUint16(8, 0, true); // stored
      lh.setUint16(10, dosTime, true);
      lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    return concat([...parts, ...central, new Uint8Array(end.buffer)]);
  }

  function concat(arrays) {
    const total = arrays.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let p = 0;
    for (const a of arrays) { out.set(a, p); p += a.length; }
    return out;
  }

  // ------------------------------------------------------------------ XLSX
  const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const isNum = (s) => /^-?\d+(\.\d+)?$/.test(String(s).trim());

  // cell style ids (see STYLES below)
  const S = { title: 1, info: 2, tableTitle: 3, colorLine: 4, head: 5, body: 6, leak: 7, infoRight: 8 };

  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts>
<fonts count="5">
<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="12"/><name val="Times New Roman"/><family val="1"/></font>
<font><b/><sz val="18"/><color rgb="FF1F3864"/><name val="Times New Roman"/><family val="1"/></font>
<font><b/><sz val="14"/><name val="Times New Roman"/><family val="1"/></font>
<font><b/><sz val="10"/><name val="Times New Roman"/><family val="1"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF8CBAD"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function buildXlsx(rep) {
    const rows = new Map(); // rowNo -> { ht, cells: [{c, xml}] }
    const merges = [];
    const colL = (c) => "ABCDEFG"[c];
    function put(r, c, v, s, ht) {
      if (!rows.has(r)) rows.set(r, { ht, cells: [] });
      const row = rows.get(r);
      if (ht) row.ht = ht;
      const ref = colL(c) + r;
      let xml;
      if (v === "" || v == null) xml = `<c r="${ref}" s="${s}"/>`;
      else if (typeof v === "number") xml = `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
      else xml = `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
      row.cells.push({ c, xml });
    }
    const merge = (a, b) => merges.push(`${a}:${b}`);

    // header
    put(1, 0, "MICRO-TECH  -  LEAK TEST DATA", S.title, 30);
    merge("A1", "G1");
    put(2, 0, `DATE : ${rep.date}`, S.info, 20);
    merge("A2", "C2");
    put(2, 4, `TIME : ${rep.time}`, S.infoRight);
    merge("E2", "G2");
    if (rep.shift) {
      put(3, 0, `SHIFT : ${rep.shift}`, S.info, 20);
      merge("A3", "C3");
    }

    // tables
    const top = 5;
    const sides = [
      { c0: 0, title: "Lower Frame", color: "COLOR:YELLOW", list: rep.lower },
      { c0: 4, title: "Upper Frame", color: "COLOR:WHITE", list: rep.upper },
    ];
    for (const sd of sides) {
      put(top, sd.c0, sd.title, S.tableTitle, 22);
      merge(colL(sd.c0) + top, colL(sd.c0 + 2) + top);
      put(top + 1, sd.c0, sd.color, S.colorLine, 16);
      merge(colL(sd.c0) + (top + 1), colL(sd.c0 + 2) + (top + 1));
      put(top + 2, sd.c0, "SL NO", S.head, 24);
      put(top + 2, sd.c0 + 1, "Frame SL No", S.head);
      put(top + 2, sd.c0 + 2, "Leak rate  in cc", S.head);
      sd.list.forEach((item, i) => {
        const r = top + 3 + i;
        put(r, sd.c0, i + 1, S.body, 21);
        put(r, sd.c0 + 1, isNum(item.frameSl) ? Number(item.frameSl) : item.frameSl, S.body);
        if (isNum(item.leak)) put(r, sd.c0 + 2, Number(item.leak), S.leak);
        else put(r, sd.c0 + 2, item.leak, S.body);
      });
    }

    const rowNos = [...rows.keys()].sort((a, b) => a - b);
    const lastRow = rowNos[rowNos.length - 1];
    const sheetData = rowNos.map((r) => {
      const row = rows.get(r);
      const cells = row.cells.sort((a, b) => a.c - b.c).map((x) => x.xml).join("");
      const ht = row.ht ? ` ht="${row.ht}" customHeight="1"` : "";
      return `<row r="${r}"${ht}>${cells}</row>`;
    }).join("");

    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:G${lastRow}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>
<col min="1" max="1" width="9" customWidth="1"/>
<col min="2" max="2" width="16" customWidth="1"/>
<col min="3" max="3" width="18" customWidth="1"/>
<col min="4" max="4" width="6" customWidth="1"/>
<col min="5" max="5" width="9" customWidth="1"/>
<col min="6" max="6" width="16" customWidth="1"/>
<col min="7" max="7" width="18" customWidth="1"/>
</cols>
<sheetData>${sheetData}</sheetData>
<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>
<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

    const files = [
      { name: "[Content_Types].xml", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>` },
      { name: "_rels/.rels", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>` },
      { name: "xl/workbook.xml", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Leak Test Data" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'Leak Test Data'!$A$1:$G$${lastRow}</definedName></definedNames>
</workbook>` },
      { name: "xl/_rels/workbook.xml.rels", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>` },
      { name: "xl/styles.xml", text: STYLES },
      { name: "xl/worksheets/sheet1.xml", text: sheet },
    ];
    return zip(files);
  }

  // ------------------------------------------------------------------ PDF
  // A4 landscape, standard Times fonts (no embedding needed).
  // measure(text, sizePt, bold) -> width in points; defaults to an estimate.
  function estimate(text, size) {
    let w = 0;
    for (const ch of String(text)) w += /[0-9]/.test(ch) ? 0.5 : /[A-Z]/.test(ch) ? 0.7 : /[ .:,;-]/.test(ch) ? 0.28 : 0.5;
    return w * size;
  }

  const pdfStr = (s) => "(" + String(s).replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1") + ")";
  const f2 = (n) => (Math.round(n * 100) / 100).toString();

  function buildPdf(rep, measure) {
    measure = measure || estimate;
    const W = 842, H = 595;
    const ROWS_PER_PAGE = 18;
    const pageCount = Math.max(1, Math.ceil(Math.max(rep.lower.length, rep.upper.length) / ROWS_PER_PAGE));

    const NAVY = "0.122 0.220 0.392";
    const PEACH = "0.973 0.796 0.678";

    function pageContent(p) {
      const ops = [];
      const text = (t, x, y, size, opt = {}) => {
        const bold = opt.bold !== false;
        let tx = x;
        const w = measure(t, size, bold);
        if (opt.align === "center") tx = x - w / 2;
        else if (opt.align === "right") tx = x - w;
        ops.push(`BT /${bold ? "F1" : "F2"} ${size} Tf ${opt.color || "0 0 0"} rg ${f2(tx)} ${f2(y)} Td ${pdfStr(t)} Tj ET`);
      };
      const fillRect = (x, y, w, h, rgb) => ops.push(`${rgb} rg ${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)} re f`);
      const strokeRect = (x, y, w, h) => ops.push(`0 0 0 RG 0.8 w ${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)} re S`);
      const line = (x1, y1, x2, y2, rgb, wd) => ops.push(`${rgb} RG ${wd} w ${f2(x1)} ${f2(y1)} m ${f2(x2)} ${f2(y2)} l S`);

      // page header
      text("MICRO-TECH", 40, 548, 20, { color: NAVY });
      text("LEAK TEST DATA", W / 2, 546, 24, { align: "center", color: NAVY });
      text(`DATE : ${rep.date}`, W - 40, 556, 12, { align: "right" });
      text(`TIME : ${rep.time}`, W - 40, 540, 12, { align: "right" });
      if (rep.shift) text(`SHIFT : ${rep.shift}`, W - 40, 524, 12, { align: "right" });
      line(40, 515, W - 40, 515, "0.180 0.329 0.588", 1.5);

      // the two tables
      const widths = [70, 125, 135];
      const tw = widths.reduce((a, b) => a + b, 0);
      const sides = [
        { x: 50, title: "Lower Frame", color: "COLOR:YELLOW", list: rep.lower },
        { x: W - 50 - tw, title: "Upper Frame", color: "COLOR:WHITE", list: rep.upper },
      ];
      const top = 466, headH = 26, rowH = 22;
      for (const sd of sides) {
        const cx = sd.x + tw / 2;
        text(sd.title, cx, 492, 15, { align: "center" });
        text(sd.color, cx, 478, 10, { align: "center" });

        // header row
        fillRect(sd.x, top - headH, tw, headH, PEACH);
        let x = sd.x;
        ["SL NO", "Frame SL No", "Leak rate  in cc"].forEach((h, i) => {
          strokeRect(x, top - headH, widths[i], headH);
          text(h, x + widths[i] / 2, top - headH / 2 - 4.5, 13, { align: "center" });
          x += widths[i];
        });

        const slice = sd.list.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE);
        if (!slice.length) {
          strokeRect(sd.x, top - headH - rowH, tw, rowH);
          text(p === 0 ? "No entries" : "", cx, top - headH - rowH / 2 - 4, 11, { align: "center", bold: false, color: "0.4 0.4 0.4" });
        }
        slice.forEach((item, i) => {
          const y = top - headH - rowH * (i + 1);
          const vals = [String(p * ROWS_PER_PAGE + i + 1), item.frameSl, item.leak];
          let cx2 = sd.x;
          vals.forEach((v, k) => {
            strokeRect(cx2, y, widths[k], rowH);
            text(v, cx2 + widths[k] / 2, y + rowH / 2 - 4, 12, { align: "center" });
            cx2 += widths[k];
          });
        });
      }

      // footer
      text(`Generated on ${rep.generated}`, 40, 24, 9, { bold: false, color: "0.35 0.35 0.35" });
      text(`Page ${p + 1} of ${pageCount}`, W - 40, 24, 9, { align: "right", bold: false, color: "0.35 0.35 0.35" });
      return ops.join("\n");
    }

    // objects: 1 catalog, 2 pages, 3 Times-Bold, 4 Times-Roman, then (page, content) pairs
    const objs = [];
    const pageIds = [];
    for (let p = 0; p < pageCount; p++) pageIds.push(5 + p * 2);
    objs[1] = `<< /Type /Catalog /Pages 2 0 R >>`;
    objs[2] = `<< /Type /Pages /Kids [${pageIds.map((i) => i + " 0 R").join(" ")}] /Count ${pageCount} >>`;
    objs[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>`;
    objs[4] = `<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>`;
    for (let p = 0; p < pageCount; p++) {
      const pid = 5 + p * 2, cid = pid + 1;
      const stream = pageContent(p);
      objs[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`;
      objs[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    }
    const info = objs.length;
    objs[info] = `<< /Title ${pdfStr("Leak Test Data " + rep.date)} /Producer (Nexus Frame Barcode Generator) >>`;

    let out = "%PDF-1.4\n";
    const offsets = [];
    for (let i = 1; i < objs.length; i++) {
      offsets[i] = out.length;
      out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
    }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objs.length; i++) out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return enc.encode(out); // all ASCII, so string offsets == byte offsets
  }

  root.LeakReport = { buildXlsx, buildPdf };
  if (typeof module !== "undefined" && module.exports) module.exports = root.LeakReport;
})(typeof window !== "undefined" ? window : globalThis);
