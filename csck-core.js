/*
 * Logika murni untuk laporan CSCK-5 (tanpa DOM, tanpa jaringan).
 * Dipakai csck.html di browser (window.CSCK) dan test/csck-core.test.js di Node.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.CSCK = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const TZ_OFFSET_H = 8; // Bali (WITA); dipakai bila tanggal terima tspoonlab tidak terbaca
    const pad = n => String(n).padStart(2, '0');
    const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
    const round4 = n => Math.round((n + Number.EPSILON) * 1e4) / 1e4;

    // ---------- tanggal ----------
    // tspoonlab mengirim tanggal sebagai teks sesuai bahasa akun ("jue., 29 oct. 2026 12:40").
    // Awalan 3 huruf bulan dikenali untuk Spanyol, Inggris, dan Indonesia.
    const MON = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, ago: 8, agu: 8, aug: 8, sep: 9, set: 9, oct: 10, okt: 10, nov: 11, dic: 12, des: 12, dec: 12 };

    function validDate(y, m, d) {
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    }

    function parseDisplayDate(text) {
        if (text == null) return null;
        const s = String(text).toLowerCase();
        let m;
        const dmy = /(\d{1,2})\s*(?:de\s+)?([a-zñáéíóú]{3})[a-zñáéíóú]*\.?,?\s*(?:de\s+)?(\d{4})/g; // 29 oct. 2026 | 29 de octubre de 2026
        while ((m = dmy.exec(s))) {
            const mo = MON[m[2]];
            if (mo && validDate(+m[3], mo, +m[1])) return iso(+m[3], mo, +m[1]);
        }
        const mdy = /([a-zñáéíóú]{3})[a-zñáéíóú]*\.?\s+(\d{1,2}),?\s+(\d{4})/g; // oct 29, 2026
        while ((m = mdy.exec(s))) {
            const mo = MON[m[1]];
            if (mo && validDate(+m[3], mo, +m[2])) return iso(+m[3], mo, +m[2]);
        }
        m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); // 29/10/2026 (dd/mm/yyyy)
        if (m && validDate(+m[3], +m[2], +m[1])) return iso(+m[3], +m[2], +m[1]);
        return null;
    }

    function isoFromEpoch(ms) {
        if (!Number.isFinite(Number(ms))) return null;
        return new Date(Number(ms) + TZ_OFFSET_H * 3600e3).toISOString().slice(0, 10);
    }

    function daysBetween(start, end) {
        const out = [];
        const a = Date.parse(start + 'T00:00:00Z'), b = Date.parse(end + 'T00:00:00Z');
        for (let t = a; t <= b; t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
        return out;
    }

    // ---------- satuan: kemasan beli -> botol ----------
    function parseIsiMl(text) {
        const m = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/i);
        if (!m) return null;
        const v = parseFloat(m[1].replace(',', '.')), u = m[2].toLowerCase();
        return u === 'ml' ? v : u === 'cl' ? v * 10 : v * 1000;
    }

    // Tebakan awal "botol per satuan artikel"; selalu bisa dikoreksi pengguna di tabel.
    function guessBottlesPerUnit(unit, isiMl) {
        const u = String(unit || '').trim().toLowerCase().replace(/\.$/, '');
        if (/^(ud|u|un|unid|unidad|unidades|botella|botellas|bot|botol|btl|pcs|pc|unit|units|piece|pieces)$/.test(u)) return 1;
        if (isiMl) {
            if (/^(l|lt|lts|litro|litros|liter|litre|litres)$/.test(u)) return 1000 / isiMl;
            if (u === 'ml') return 1 / isiMl;
            if (u === 'cl') return 10 / isiMl;
        }
        return 1;
    }

    // Jumlah satuan produk dari satu baris pembelian tspoonlab (mis. 5 garrafa x 5 L = 25 L).
    function lineUnits(line, article) {
        const nFormat = Number(line.quantityFormat) || 0;
        if (line.idFormat) {
            const fmt = ((article && article.listFormat) || []).find(f => f.id === line.idFormat);
            if (fmt) return { units: nFormat * (Number(fmt.quantityFormat) || 1), formatKnown: true };
            return { units: Number(line.quantity) || nFormat, formatKnown: false };
        }
        return { units: Number(line.quantity) || 0, formatKnown: true };
    }

    // ---------- tspoonlab: pembelian yang sudah diterima ----------
    // orders  : hasil GET /order/{id}
    // articles: { [idVendorComponent]: { descr, unit, listFormat, vendorName } }
    function collectReceipts(orders, articles, range) {
        const lines = [], notes = { pending: 0, approxDate: 0, unknownFormat: 0, unknownArticle: 0 };
        for (const order of orders) {
            for (const p of order.listComandes || []) {
                if (p.status !== 2) { notes.pending++; continue; } // 2 = recibida (diterima)
                let date = parseDisplayDate(p.dateReceptionFlat), approx = false;
                if (!date) { date = isoFromEpoch(order.data); approx = true; }
                if (!date || date < range.start || date > range.end) continue;
                for (const l of p.listComponents || []) {
                    if (l.rebut === false) { notes.pending++; continue; }
                    const art = articles[l.idVendorComponent];
                    const { units, formatKnown } = lineUnits(l, art);
                    if (approx) notes.approxDate++;
                    if (!formatKnown) notes.unknownFormat++;
                    if (!art) notes.unknownArticle++;
                    lines.push({ date, vendor: p.descr || '', articleId: l.idVendorComponent, units, approx });
                }
            }
        }
        return { lines, notes };
    }

    function summarizeArticles(lines, articles) {
        const by = {};
        for (const l of lines) {
            const a = by[l.articleId] || (by[l.articleId] = { id: l.articleId, vendor: l.vendor, count: 0, totalUnits: 0 });
            a.count++; a.totalUnits = round4(a.totalUnits + l.units);
        }
        return Object.values(by).map(a => {
            const art = articles[a.id] || {};
            return { ...a, name: art.descr || `(artikel tidak dikenal ${String(a.id).slice(-6)})`, unit: art.unit || '', vendor: art.vendorName || a.vendor };
        }).sort((x, y) => x.name.localeCompare(y.name));
    }

    // Faktor liter->botol (mis. 1000/750) tidak pas; hasil yang hampir bulat dibulatkan (11.999997 -> 12).
    const snap = n => { const r = Math.round(n); return Math.abs(n - r) < 0.001 ? r : round4(n); };

    // map: { [articleId]: { sheet, factor } }  ->  { [date]: { qty, vendors[] } } untuk satu sheet
    function purchasesForSheet(lines, map, sheet) {
        const out = {};
        for (const l of lines) {
            const m = map[l.articleId];
            if (!m || m.sheet !== sheet) continue;
            const d = out[l.date] || (out[l.date] = { qty: 0, vendors: [] });
            d.qty += l.units * (Number(m.factor) || 0);
            if (l.vendor && !d.vendors.includes(l.vendor)) d.vendors.push(l.vendor);
        }
        for (const d of Object.values(out)) d.qty = snap(d.qty);
        return out;
    }

    // ---------- iSeller: penjualan ----------
    function itemSkus(item) {
        const raw = [item.sku, item.product_sku, item.product_modifier_sku, item.modifier_product_sku, item.modifierProductSku, item.productModifierSku];
        return [...new Set(raw.filter(Boolean).map(v => String(v).toLowerCase().trim()))];
    }

    // sales: { [sku]: { [date]: qty } }, names: { [sku]: product_name }. Return false bila item tak bisa dicatat.
    function addSale(sales, names, order, item) {
        const date = order.order_date && String(order.order_date).substring(0, 10);
        const skus = itemSkus(item);
        if (!date || !skus.length) return false;
        const qty = Number(item.quantity) || 0;
        for (const k of skus) {
            const per = sales[k] || (sales[k] = {});
            per[date] = (per[date] || 0) + qty;
        }
        const primary = String(item.sku || item.product_sku || '').toLowerCase().trim();
        if (primary && item.product_name && !names[primary]) names[primary] = item.product_name;
        return true;
    }

    // "sku1=1, sku2=0.2" -> [{sku, factor}] (faktor = botol per item terjual; default 1)
    function parseSkuSpec(text) {
        const out = [];
        for (const part of String(text || '').split(/[,\n;]+/).map(s => s.trim()).filter(Boolean)) {
            const i = part.lastIndexOf('=');
            const sku = (i < 0 ? part : part.slice(0, i)).trim().toLowerCase();
            const factor = i < 0 ? 1 : Number(part.slice(i + 1).replace(',', '.'));
            if (!sku || !Number.isFinite(factor)) throw new Error(`Format SKU salah: "${part}" (tulis SKU=faktor, mis. abc123=0.2)`);
            out.push({ sku, factor });
        }
        return out;
    }

    function salesForSheet(sales, spec) {
        const out = {};
        for (const { sku, factor } of spec) {
            for (const [date, qty] of Object.entries(sales[sku] || {})) out[date] = round4((out[date] || 0) + qty * factor);
        }
        return out;
    }

    // ---------- pencocokan nama (saran awal, selalu bisa dikoreksi) ----------
    const STOP = new Set(['ml', 'cl', 'l', 'botol', 'bottle', 'botella', 'de', 'the', 'and', 'dan', 'btl']);
    function tokens(text) {
        return String(text || '').toLowerCase()
            .replace(/([a-z])(\d)|(\d)([a-z])/g, '$1$3 $2$4')
            .replace(/([a-z])\1+/g, '$1')            // chardonnay ~ chardonay
            .split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t) && (t.length > 1 || /\d/.test(t)));
    }
    function lev(a, b) {
        const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        return d[a.length][b.length];
    }
    const sameToken = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && lev(a, b) <= 1);

    // Skor 0..1 = porsi kata pada sheet (nama + merek + isi) yang ada di teks.
    function matchScore(sheetInfo, text) {
        const want = [...new Set(tokens(`${sheetInfo.name} ${sheetInfo.merek || ''} ${sheetInfo.isi || ''}`))];
        const have = tokens(text);
        if (!want.length || !have.length) return 0;
        return want.filter(w => have.some(h => sameToken(w, h))).length / want.length;
    }

    // Sheet terbaik untuk sebuah teks; null bila skor < 0.5 atau seri (lebih baik kosong daripada salah tebak).
    function bestSheet(text, sheetInfos) {
        const ranked = sheetInfos.map(s => ({ name: s.name, score: matchScore(s, text) })).sort((a, b) => b.score - a.score);
        if (!ranked.length || ranked[0].score < 0.5) return null;
        if (ranked[1] && ranked[1].score === ranked[0].score) return null;
        return ranked[0].name;
    }

    // ---------- template Excel (objek workbook ExcelJS) ----------
    function cellText(v) {
        if (v == null) return '';
        if (typeof v === 'object') return v.richText ? v.richText.map(r => r.text).join('') : (v.result != null ? String(v.result) : (v.text || ''));
        return String(v);
    }

    function findHeaderRow(ws) {
        for (let r = 1; r <= 40; r++) if (cellText(ws.getCell(r, 1).value).trim() === 'Tanggal') return r;
        return null;
    }

    // Info sheet untuk UI & pencocokan: merek, isi (mis. "620 ml"), pemasok bawaan.
    function readSheetInfo(ws) {
        const hdr = findHeaderRow(ws);
        const info = { name: ws.name, hdrRow: hdr, merek: '', isi: '', isiMl: null, supplier: '' };
        if (!hdr) return info;
        for (let r = 1; r < hdr; r++) {
            const label = cellText(ws.getCell(r, 6).value).toLowerCase();
            const val = cellText(ws.getCell(r, 7).value).trim();
            if (label.startsWith('merek')) info.merek = val;
            else if (label.startsWith('isi')) { info.isi = val; info.isiMl = parseIsiMl(val); }
        }
        info.supplier = cellText(ws.getCell(hdr + 2, 3).value).trim();
        return info;
    }

    const COLS = 7; // A..G
    const cloneStyle = s => JSON.parse(JSON.stringify(s || {}));

    // Menulis ulang blok tanggal satu sheet. Header perusahaan, merge, lebar kolom tidak disentuh.
    // opts: { start, end, saldoAwal, purchases:{date:{qty,vendors}}, sales:{date:qty} }
    function fillSheet(ws, opts) {
        const hdr = findHeaderRow(ws);
        if (!hdr) throw new Error(`Sheet "${ws.name}": baris header "Tanggal" tidak ditemukan`);
        const first = hdr + 2;                      // baris "Saldo Awal"
        const info = readSheetInfo(ws);
        const days = daysBetween(opts.start, opts.end);
        const last = first + days.length;           // saldo awal + 1 baris per hari
        const refRow = ws.getRow(first + 1);
        const normal = Array.from({ length: COLS }, (_, i) => cloneStyle(refRow.getCell(i + 1).style));
        const firstStyle = Array.from({ length: COLS }, (_, i) => cloneStyle(ws.getRow(first).getCell(i + 1).style));
        const firstHeight = ws.getRow(first).height;
        const oldLast = Math.max(ws.rowCount, last);

        for (let r = first; r <= oldLast; r++) {     // bersihkan blok lama
            const row = ws.getRow(r);
            for (let c = 1; c <= COLS; c++) { row.getCell(c).value = null; row.getCell(c).style = {}; }
            if (r > first) row.height = undefined;
        }

        const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
        const put = (r, c, v, style) => { const cell = ws.getRow(r).getCell(c); cell.value = v; cell.style = cloneStyle(style[c - 1]); };

        // baris saldo awal = sehari sebelum periode, supaya transaksi hari pertama tidak hilang
        const prev = new Date(dateOf(opts.start).getTime() - 864e5);
        put(first, 1, prev, firstStyle); put(first, 2, 'Saldo Awal', firstStyle); put(first, 3, info.supplier || null, firstStyle);
        put(first, 4, null, firstStyle); put(first, 5, null, firstStyle); put(first, 6, round4(Number(opts.saldoAwal) || 0), firstStyle); put(first, 7, 'Saldo Awal', firstStyle);
        if (firstHeight) ws.getRow(first).height = firstHeight;

        let bal = round4(Number(opts.saldoAwal) || 0), totalIn = 0, totalOut = 0;
        const negative = [];
        days.forEach((day, i) => {
            const r = first + 1 + i;
            const p = (opts.purchases || {})[day], out = (opts.sales || {})[day] || 0;
            const inn = p ? p.qty : 0;
            bal = round4(bal + inn - out); totalIn = round4(totalIn + inn); totalOut = round4(totalOut + out);
            if (bal < 0) negative.push(day);
            put(r, 1, dateOf(day), normal);
            put(r, 2, null, normal);
            put(r, 3, (p && p.vendors.length ? p.vendors.join(', ') : info.supplier) || null, normal);
            put(r, 4, inn ? inn : null, normal);
            put(r, 5, out ? out : null, normal);
            put(r, 6, { formula: `F${r - 1}+D${r}-E${r}`, result: bal }, normal);
            put(r, 7, null, normal);
        });
        return { sheet: ws.name, rows: days.length, totalIn, totalOut, endBalance: bal, negative };
    }

    // Identitas perusahaan ditulis ke sel nilai (kolom B) di sebelah label kolom A pada blok atas sheet.
    // Field kosong tidak menimpa isi yang sudah ada. Return: jumlah sel yang ditulis.
    const COMPANY_LABELS = [['nama perusahaan', 'nama'], ['nppbkc', 'nppbkc'], ['npwp', 'npwp'], ['alamat', 'alamat']];
    function applyCompany(ws, company) {
        const hdr = findHeaderRow(ws);
        if (!hdr || !company) return 0;
        let n = 0;
        for (let r = 1; r < hdr; r++) {
            const label = cellText(ws.getCell(r, 1).value).trim().toLowerCase();
            const hit = COMPANY_LABELS.find(([prefix]) => label.startsWith(prefix));
            const value = hit && String(company[hit[1]] || '').trim();
            if (value) { ws.getCell(r, 2).value = value; n++; }
        }
        return n;
    }

    // plan: { start, end, company?, sheets: { [name]: { saldoAwal, purchases, sales } } }
    function fillWorkbook(wb, plan) {
        const reports = [];
        for (const ws of wb.worksheets) {
            applyCompany(ws, plan.company);
            const p = plan.sheets[ws.name] || {};
            reports.push(fillSheet(ws, { start: plan.start, end: plan.end, saldoAwal: p.saldoAwal, purchases: p.purchases, sales: p.sales }));
        }
        wb.calcProperties = Object.assign(wb.calcProperties || {}, { fullCalcOnLoad: true });
        return reports;
    }

    return {
        parseDisplayDate, isoFromEpoch, daysBetween, parseIsiMl, guessBottlesPerUnit, lineUnits,
        collectReceipts, summarizeArticles, purchasesForSheet,
        itemSkus, addSale, parseSkuSpec, salesForSheet,
        tokens, matchScore, bestSheet,
        findHeaderRow, readSheetInfo, applyCompany, fillSheet, fillWorkbook, round4
    };
});
