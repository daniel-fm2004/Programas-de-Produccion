/**
 * @modulo indicadores/lectura-mhtml.js
 *
 * Lectura de ZP11N2 / MB51 exportadas de SAP como página web (.MHTML).
 *
 * Define: mhtmlRowsMP
 * Usa:    interfaz/utilidades.js
 */
'use strict';

/**
 * Lee una ZP11N2 o MB51 exportada como página web (.MHTML): decodifica el HTML y devuelve las filas de la
 * tabla más grande (null si el archivo es un .xlsx).
 */
function mhtmlRowsMP(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] === 0x50 && u8[1] === 0x4b) return null; // es un .xlsx (zip)
  const txt = new TextDecoder('latin1').decode(u8);
  if (!/MIME-Version|multipart\/related|<table/i.test(txt.slice(0, 4000))) return null;
  let parts = [];
  const bm = /boundary="?([^"\r\n;]+)"?/i.exec(txt);
  if (bm)
    for (const p of txt.split('--' + bm[1])) {
      const k = p.search(/\r?\n\r?\n/);
      if (k < 0) continue;
      const hdr = p.slice(0, k),
        body = p.slice(k).replace(/^\s+/, '');
      if (!/text\/html/i.test(hdr)) continue;
      let html = body;
      if (/quoted-printable/i.test(hdr)) {
        const b2 = body.replace(/=\r?\n/g, ''),
          bytes = [];
        for (let i = 0; i < b2.length; i++) {
          if (b2[i] === '=' && /^[0-9A-F]{2}$/i.test(b2.substr(i + 1, 2))) {
            bytes.push(parseInt(b2.substr(i + 1, 2), 16));
            i += 2;
          } else bytes.push(b2.charCodeAt(i) & 255);
        }
        html = new TextDecoder('windows-1252').decode(new Uint8Array(bytes));
      }
      if (/<table/i.test(html)) parts.push(html);
    }
  else parts = [txt];
  let best = null;
  for (const html of parts) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const t of doc.querySelectorAll('table')) {
      const rows = [...t.rows].map(tr =>
        [...tr.cells].flatMap(td => {
          const v = td.textContent.replace(/\s+/g, ' ').trim();
          return [v === '' ? null : v, ...Array(Math.max(0, (+td.colSpan || 1) - 1)).fill(null)];
        })
      );
      if (!best || rows.length > best.length) best = rows;
    }
  }
  return best;
}
