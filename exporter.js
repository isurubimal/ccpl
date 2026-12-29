/* CCPL export helpers: real .xlsx and .pdf files, no libraries, works offline */
(function () {
  'use strict';
  // ---------- zip (store only) ----------
  var CRC = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function utf8(s) { return new TextEncoder().encode(s); }
  function zip(files) {
    var parts = [], central = [], off = 0;
    function u16(n) { return [n & 255, (n >>> 8) & 255]; } function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
    files.forEach(function (f) {
      var name = utf8(f.name), data = typeof f.data === 'string' ? utf8(f.data) : f.data, crc = crc32(data);
      var head = [].concat([0x50, 0x4b, 3, 4], u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, data);
      central.push([].concat([0x50, 0x4b, 1, 2], u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off)), Array.prototype.slice.call(name));
      off += head.length + name.length + data.length;
    });
    var cd = [].concat.apply([], central), end = [].concat([0x50, 0x4b, 5, 6], u16(0), u16(0), u16(files.length), u16(files.length), u32(cd.length), u32(off), u16(0));
    parts.push(new Uint8Array(cd), new Uint8Array(end));
    return new Blob(parts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function xe(s) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function colL(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  // sheets: [{name, title, head:[..], rows:[[..]]}]
  function xlsx(sheets) {
    var used = {};
    var names = sheets.map(function (s, i) { var n = String(s.name || 'Sheet' + (i + 1)).replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 28) || 'Sheet' + (i + 1), b = n, k = 2; while (used[n.toLowerCase()]) n = b.slice(0, 25) + ' ' + k++; used[n.toLowerCase()] = 1; return n; });
    var files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map(function (n, i) { return '<sheet name="' + xe(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF0B1F3F"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B1F3F"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD9E1EE"/></left><right style="thin"><color rgb="FFD9E1EE"/></right><top style="thin"><color rgb="FFD9E1EE"/></top><bottom style="thin"><color rgb="FFD9E1EE"/></bottom></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' }
    ];
    sheets.forEach(function (s, si) {
      var rows = '', r = 1, widths = (s.head || []).map(function (h) { return String(h).length + 2; });
      if (s.title) { rows += '<row r="1"><c r="A1" t="inlineStr" s="2"><is><t>' + xe(s.title) + '</t></is></c></row>'; r = 3; }
      var headRow = r;
      function cell(v, ci, ri, st) {
        var ref = colL(ci) + ri;
        if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>';
        return '<c r="' + ref + '" t="inlineStr" s="' + st + '"><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
      }
      rows += '<row r="' + r + '">' + (s.head || []).map(function (h, ci) { return cell(h, ci, r, 1); }).join('') + '</row>'; r++;
      (s.rows || []).forEach(function (row) {
        rows += '<row r="' + r + '">' + row.map(function (v, ci) { var l = String(v == null ? '' : v).length + 2; if (!widths[ci] || l > widths[ci]) widths[ci] = Math.min(l, 60); return cell(v, ci, r, 3); }).join('') + '</row>'; r++;
      });
      files.push({ name: 'xl/worksheets/sheet' + (si + 1) + '.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="' + headRow + '" topLeftCell="A' + (headRow + 1) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.max(6, Math.min(60, w + 1)) + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>' + rows + '</sheetData></worksheet>' });
    });
    return zip(files);
  }

  // ---------- PDF (A4 landscape, Helvetica) ----------
  var HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  function tw(s, size, bold) { var w = 0; s = String(s); for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); w += (c >= 32 && c <= 126) ? HW[c - 32] : 556; } return w * size / 1000 * (bold ? 1.07 : 1); }
  var MAP = { 0x2013: '-', 0x2014: '-', 0x2018: "'", 0x2019: "'", 0x201c: '"', 0x201d: '"', 0x2022: '*', 0x00b7: '.', 0x00d7: 'x', 0x2026: '...', 0x2192: '>' };
  function clean(s) { s = String(s == null ? '' : s); var o = ''; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); o += (c >= 32 && c <= 126) ? s[i] : (MAP[c] || (c === 10 ? ' ' : (c > 126 ? '?' : ''))); } return o; }
  function pe(s) { return clean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
  function fit(s, w, size, bold) { s = clean(s); if (tw(s, size, bold) <= w) return s; while (s.length > 1 && tw(s + '...', size, bold) > w) s = s.slice(0, -1); return s + '...'; }
  // sections: [{title, head, rows}]
  function pdf(title, subtitle, sections) {
    var PW = 842, PH = 595, M = 32, pages = [], cur, y;
    function np() { cur = []; pages.push(cur); y = PH - M; }
    function col(c) { return (c[0] / 255).toFixed(3) + ' ' + (c[1] / 255).toFixed(3) + ' ' + (c[2] / 255).toFixed(3); }
    function rect(x, yy, w, h, c) { cur.push(col(c) + ' rg ' + x.toFixed(1) + ' ' + yy.toFixed(1) + ' ' + w.toFixed(1) + ' ' + h.toFixed(1) + ' re f'); }
    function text(x, yy, s, size, bold, c, right) { var w = tw(s, size, bold); cur.push('BT ' + col(c || [0, 0, 0]) + ' rg /F' + (bold ? 2 : 1) + ' ' + size + ' Tf ' + (right ? x - w : x).toFixed(1) + ' ' + yy.toFixed(1) + ' Td (' + pe(s) + ') Tj ET'); }
    np();
    rect(0, PH - 58, PW, 58, [11, 31, 63]); rect(0, PH - 62, PW, 4, [245, 130, 32]);
    text(M, PH - 28, title, 18, true, [255, 255, 255]); text(M, PH - 46, subtitle, 10, false, [200, 212, 235]); y = PH - 90;
    sections.forEach(function (sec) {
      var head = sec.head, rows = sec.rows, n = head.length, size = 8.5, pad = 5, avail = PW - 2 * M;
      var w = head.map(function (h, i) { var m = tw(h, size, true); rows.forEach(function (r) { var l = tw(r[i], size, false); if (l > m) m = l; }); return Math.min(m, 230) + 2 * pad; });
      var tot = w.reduce(function (a, b) { return a + b; }, 0);
      if (tot > avail) { var k = avail / tot; w = w.map(function (x) { return x * k; }); } else if (tot < avail) { var k2 = Math.min(1.5, avail / tot); w = w.map(function (x) { return x * k2; }); }
      var tx = w.reduce(function (a, b) { return a + b; }, 0);
      function header() { rect(M, y - 15, tx, 18, [11, 31, 63]); var x = M; head.forEach(function (h, i) { var num = rows.length && typeof rows[0][i] === 'number'; if (num) text(x + w[i] - pad, y - 9, fit(h, w[i] - 2 * pad, size, true), size, true, [255, 255, 255], true); else text(x + pad, y - 9, fit(h, w[i] - 2 * pad, size, true), size, true, [255, 255, 255]); x += w[i]; }); y -= 18; }
      if (y < 150) np();
      text(M, y, sec.title, 13, true, [11, 31, 63]); y -= 10; header();
      rows.forEach(function (r, ri) {
        if (y < M + 30) { np(); header(); }
        if (ri % 2 === 0) rect(M, y - 14, tx, 16, [243, 246, 251]);
        var x = M; r.forEach(function (v, i) { var s = v == null ? '' : v; if (typeof s === 'number') text(x + w[i] - pad, y - 8, String(s), size, false, [20, 32, 58], true); else text(x + pad, y - 8, fit(s, w[i] - 2 * pad, size, false), size, false, [20, 32, 58]); x += w[i]; });
        y -= 16;
      });
      if (!rows.length) { text(M + pad, y - 10, 'No data yet', size, false, [110, 120, 140]); y -= 16; }
      y -= 22;
    });
    var d = new Date(), stamp = d.toDateString();
    var objs = [], N = pages.length;
    // objects: 1 catalog, 2 pages, 3 F1, 4 F2, then per page: content, page
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    var kids = []; for (var i = 0; i < N; i++) kids.push((6 + i * 2) + ' 0 R');
    objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + N + ' >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    pages.forEach(function (p, i) {
      var foot = 'BT 0.4 0.45 0.55 rg /F1 8 Tf ' + M + ' 18 Td (' + pe('CCPL - Cost Crew Premier League  |  ' + stamp) + ') Tj ET BT 0.4 0.45 0.55 rg /F1 8 Tf ' + (PW - M - tw('Page ' + (i + 1) + ' of ' + N, 8)).toFixed(1) + ' 18 Td (Page ' + (i + 1) + ' of ' + N + ') Tj ET';
      var content = p.join('\n') + '\n' + foot;
      objs[5 + i * 2] = '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
      objs[6 + i * 2] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (5 + i * 2) + ' 0 R >>';
    });
    var out = '%PDF-1.4\n', offs = [];
    for (var k2 = 1; k2 < objs.length; k2++) { offs[k2] = out.length; out += k2 + ' 0 obj\n' + objs[k2] + '\nendobj\n'; }
    var xr = out.length; out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (var k3 = 1; k3 < objs.length; k3++) out += ('0000000000' + offs[k3]).slice(-10) + ' 00000 n \n';
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF';
    var bytes = new Uint8Array(out.length); for (var q = 0; q < out.length; q++) bytes[q] = out.charCodeAt(q) & 255;
    return new Blob([bytes], { type: 'application/pdf' });
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  window.CCPLExport = { xlsx: xlsx, pdf: pdf, download: download };
})();
