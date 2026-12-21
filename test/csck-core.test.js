// Cek cepat logika CSCK-5. Jalankan: npm i --no-save exceljs && node test/csck-core.test.js
// Memakai template sintetis (bukan file perusahaan), jadi aman disimpan di repo.
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const C = require('../csck-core.js');

// ---- tanggal (Spanyol / Inggris / Indonesia / numerik) ----
assert.equal(C.parseDisplayDate('jue., 29 oct. 2026 12:40'), '2026-10-29');
assert.equal(C.parseDisplayDate('jueves, 29 de octubre de 2026'), '2026-10-29');
assert.equal(C.parseDisplayDate('Thu, Oct 29, 2026 12:40'), '2026-10-29');
assert.equal(C.parseDisplayDate('Kam, 29 Okt 2026 12:40'), '2026-10-29');
assert.equal(C.parseDisplayDate('2 mar. 2026'), '2026-03-02');
assert.equal(C.parseDisplayDate('29/10/2026'), '2026-10-29');
assert.equal(C.parseDisplayDate('31 feb 2026'), null);   // tanggal mustahil
assert.equal(C.parseDisplayDate('bukan tanggal'), null);
assert.equal(C.parseDisplayDate(null), null);

// ---- kemasan -> botol ----
const art = { descr: 'Anggur 750ml', unit: 'L', listFormat: [{ id: 'f1', quantityFormat: 9 }] }; // 1 karton = 9 L = 12 botol
assert.deepEqual(C.lineUnits({ idFormat: 'f1', quantityFormat: 1 }, art), { units: 9, formatKnown: true });
assert.deepEqual(C.lineUnits({ idFormat: 'zz', quantityFormat: 2, quantity: 18 }, art), { units: 18, formatKnown: false });
assert.deepEqual(C.lineUnits({ idFormat: null, quantity: 24 }, art), { units: 24, formatKnown: true });
assert.equal(C.guessBottlesPerUnit('ud', 750), 1);
assert.ok(Math.abs(C.guessBottlesPerUnit('L', 750) - 1000 / 750) < 1e-9);
assert.equal(C.parseIsiMl('620 ml'), 620);
assert.equal(C.parseIsiMl('0,75 L'), 750);

// ---- pembelian diterima ----
const order = {
    data: Date.UTC(2026, 0, 5, 1), // 5 Jan 2026 09:00 WITA
    listComandes: [
        { status: 2, descr: 'PT A', dateReceptionFlat: 'lun., 12 ene. 2026 10:00', listComponents: [{ idVendorComponent: 'a1', idFormat: 'f1', quantityFormat: 2 }] },
        { status: 1, descr: 'PT B', dateReceptionFlat: null, listComponents: [{ idVendorComponent: 'a1', idFormat: 'f1', quantityFormat: 5 }] },   // belum diterima
        { status: 2, descr: 'PT C', dateReceptionFlat: 'rusak', listComponents: [{ idVendorComponent: 'a1', idFormat: 'f1', quantityFormat: 1 }] },    // tanggal tak terbaca -> tanggal pesanan
        { status: 2, descr: 'PT D', dateReceptionFlat: '3 feb. 2026', listComponents: [{ idVendorComponent: 'a1', idFormat: 'f1', quantityFormat: 1 }] } // di luar periode
    ]
};
const { lines, notes } = C.collectReceipts([order], { a1: art }, { start: '2026-01-01', end: '2026-01-31' });
assert.equal(lines.length, 2);
assert.equal(notes.pending, 1);
assert.equal(notes.approxDate, 1);
assert.deepEqual(lines.map(l => l.date).sort(), ['2026-01-05', '2026-01-12']);
const purch = C.purchasesForSheet(lines, { a1: { sheet: 'S', factor: 1000 / 750 } }, 'S');
assert.equal(purch['2026-01-12'].qty, 24);                  // 2 karton x 9 L x 1.3333 = 24 botol (bukan 23.99999)
assert.deepEqual(purch['2026-01-12'].vendors, ['PT A']);
assert.deepEqual(C.purchasesForSheet(lines, { a1: { sheet: 'S', factor: 1 } }, 'LAIN'), {});

// ---- penjualan iSeller ----
const sales = {}, names = {};
assert.equal(C.addSale(sales, names, { order_date: '2026-01-02 19:30:00' }, { sku: 'ABC', product_name: 'Wine Glass', quantity: 2 }), true);
assert.equal(C.addSale(sales, names, { order_date: '2026-01-02 20:00:00' }, { sku: 'abc', quantity: 3 }), true);
assert.equal(C.addSale(sales, names, { order_date: '2026-01-02' }, { product_name: 'Tanpa SKU', quantity: 1 }), false);
assert.deepEqual(C.parseSkuSpec('abc=0.2, xyz'), [{ sku: 'abc', factor: 0.2 }, { sku: 'xyz', factor: 1 }]);
assert.throws(() => C.parseSkuSpec('abc=banyak'), /Format SKU salah/);
assert.deepEqual(C.salesForSheet(sales, C.parseSkuSpec('abc=0.2')), { '2026-01-02': 1 });
assert.equal(names.abc, 'Wine Glass');

// ---- pencocokan nama ----
const infos = [{ name: 'Beer Bintang Large', merek: 'Bintang', isi: '620 ml' }, { name: 'Beer Bintang Small', merek: 'Bintang', isi: '330 ML' }, { name: 'White Wine Chardonay', merek: 'Hatten', isi: '750ml' }];
assert.equal(C.bestSheet('Bintang Pilsener 620ml', infos), 'Beer Bintang Large');
assert.equal(C.bestSheet('Hatten Chardonnay 750 ml', infos), 'White Wine Chardonay');
assert.equal(C.bestSheet('Bintang', infos), null);          // seri antar sheet -> jangan menebak
assert.equal(C.bestSheet('Nasi Goreng', infos), null);

// ---- isi template (header di baris berbeda per sheet) ----
const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
function addTemplateSheet(wb, name, hdr) {
    const ws = wb.addWorksheet(name);
    ws.getCell(`A${Math.max(hdr - 1, 1)}`).value = hdr > 2 ? 'JUDUL FORMULIR' : null;
    if (hdr > 4) {
        [['Nama Perusahaan   :', 'LAMA'], ['NPPBKC             :', null], ['NPWP               :', null], ['Alamat Perusahaan :', null]].forEach(([l, v], i) => { ws.getCell(i + 1, 1).value = l; ws.getCell(i + 1, 2).value = v; });
    }
    if (hdr > 4) { ws.getCell(`F${hdr - 4}`).value = 'Merek :'; ws.getCell(`G${hdr - 4}`).value = 'Bintang'; ws.getCell(`F${hdr - 3}`).value = 'Isi :'; ws.getCell(`G${hdr - 3}`).value = '620 ml'; }
    ['Tanggal', 'Deskripsi', 'Nama Pemasok', 'Pemasukan (+)', 'Pengeluaran (-)', 'Saldo', 'Keterangan'].forEach((t, i) => { ws.getCell(hdr, i + 1).value = t; });
    ws.getCell(hdr + 1, 4).value = 'Kemasan / Botol';
    for (let r = hdr + 2; r <= hdr + 12; r++) for (let c = 1; c <= 7; c++) { const cell = ws.getCell(r, c); cell.border = border; cell.alignment = { horizontal: 'center' }; }
    ws.getCell(hdr + 2, 2).value = 'Saldo Awal'; ws.getCell(hdr + 2, 3).value = 'Pemasok Bawaan';
    ws.getCell(hdr + 5, 4).value = 99; // sisa data lama yang harus hilang
    ws.getCell(hdr + 5, 1).numFmt = 'dd/mm/yyyy';
    ws.getCell(hdr + 3, 1).numFmt = 'dd/mm/yyyy';
    return ws;
}

(async () => {
    const wb = new ExcelJS.Workbook();
    addTemplateSheet(wb, 'Beer Bintang Large', 6);
    addTemplateSheet(wb, 'Tanpa Blok Atas', 1);
    const plan = {
        start: '2026-01-01', end: '2026-01-05',
        company: { nama: 'PT Contoh', nppbkc: 'NPPBKC-123', npwp: '00.000.000.0-000.000', alamat: '' },
        sheets: {
            'Beer Bintang Large': { saldoAwal: 10, purchases: { '2026-01-03': { qty: 24, vendors: ['PT A', 'PT B'] } }, sales: { '2026-01-01': 4, '2026-01-02': 4, '2026-01-04': 20 } },
            'Tanpa Blok Atas': { saldoAwal: 0, purchases: {}, sales: {} }
        }
    };
    const reps = C.fillWorkbook(wb, plan);
    assert.equal(reps[0].rows, 5);
    assert.equal(reps[0].totalIn, 24);
    assert.equal(reps[0].totalOut, 28);
    assert.equal(reps[0].endBalance, 6);                    // 10 -4 -4 +24 -20 = 6
    assert.deepEqual(reps[0].negative, []);

    // round-trip lewat file, lalu baca ulang
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    const ws = back.getWorksheet('Beer Bintang Large'), first = 8;
    const day = r => ws.getCell(r, 1).value.toISOString().slice(0, 10);
    assert.equal(ws.getCell('B1').value, 'PT Contoh');                // identitas ditulis ke sebelah label
    assert.equal(ws.getCell('B2').value, 'NPPBKC-123');
    assert.equal(ws.getCell('B3').value, '00.000.000.0-000.000');
    assert.equal(ws.getCell('B4').value, null);                       // field kosong tidak menulis apa pun
    assert.equal(back.getWorksheet('Tanpa Blok Atas').getCell('B1').value, 'Deskripsi'); // header di baris 1: tidak ada blok atas, judul kolom tidak tertimpa identitas
    assert.equal(ws.getCell('A6').value, 'Tanggal');                  // header tidak tersentuh
    assert.equal(ws.getCell('G2').value, 'Bintang');
    assert.equal(day(first), '2025-12-31');                           // saldo awal = sehari sebelum periode
    assert.equal(ws.getCell(first, 2).value, 'Saldo Awal');
    assert.equal(ws.getCell(first, 6).value, 10);
    assert.equal(ws.getCell(first, 7).value, 'Saldo Awal');
    assert.equal(day(first + 1), '2026-01-01');
    assert.equal(day(first + 5), '2026-01-05');
    assert.equal(ws.getCell(first + 3, 4).value, 24);                 // pemasukan 3 Jan
    assert.equal(ws.getCell(first + 3, 3).value, 'PT A, PT B');       // pemasok hari itu
    assert.equal(ws.getCell(first + 1, 3).value, 'Pemasok Bawaan');   // hari lain: pemasok bawaan template
    assert.equal(ws.getCell(first + 4, 5).value, 20);                 // pengeluaran 4 Jan
    assert.equal(ws.getCell(first + 1, 4).value, null);               // nol -> kosong
    const f = ws.getCell(first + 4, 6).value;
    assert.equal(f.formula, `F${first + 3}+D${first + 4}-E${first + 4}`);
    assert.equal(f.result, 6);
    assert.equal(ws.getCell(first + 5, 6).value.result, 6);
    assert.equal(ws.getCell(first + 5, 4).border.left.style, 'thin'); // gaya baris data tersalin
    assert.equal(ws.getCell(first + 5, 1).numFmt, 'dd/mm/yyyy');
    assert.equal(ws.getCell(first + 6, 1).value, null);               // sisa baris template dibersihkan
    assert.equal(ws.getCell(first + 6, 4).value, null);
    assert.equal(ws.getCell(first + 7, 4).value, null);               // sel "99" lama sudah hilang
    const leftoverBorder = ws.getCell(first + 7, 1).border;           // border sisa ikut dihapus
    assert.ok(!leftoverBorder || !leftoverBorder.left);

    const ws2 = back.getWorksheet('Tanpa Blok Atas');                // header di baris 1
    assert.equal(ws2.getCell('A1').value, 'Tanggal');
    assert.equal(ws2.getCell('B3').value, 'Saldo Awal');
    assert.equal(ws2.getCell('A4').value.toISOString().slice(0, 10), '2026-01-01');

    const wbC = new ExcelJS.Workbook(); const wsC = addTemplateSheet(wbC, 'C', 6);
    assert.equal(C.applyCompany(wsC, { nama: '', npwp: 'N1' }), 1);
    assert.equal(wsC.getCell('B1').value, 'LAMA');                    // nama kosong -> isi lama dipertahankan
    assert.equal(wsC.getCell('B3').value, 'N1');

    // saldo negatif terdeteksi
    const wb2 = new ExcelJS.Workbook(); addTemplateSheet(wb2, 'X', 6);
    const neg = C.fillSheet(wb2.getWorksheet('X'), { start: '2026-01-01', end: '2026-01-03', saldoAwal: 1, purchases: {}, sales: { '2026-01-02': 5 } });
    assert.deepEqual(neg.negative, ['2026-01-02', '2026-01-03']);

    // sheet tanpa header -> pesan jelas
    const wb3 = new ExcelJS.Workbook(); wb3.addWorksheet('Kosong');
    assert.throws(() => C.fillSheet(wb3.getWorksheet('Kosong'), { start: '2026-01-01', end: '2026-01-02' }), /header "Tanggal" tidak ditemukan/);

    // ---- template bawaan (csck-template.xlsx) harus tetap bersih: tanpa identitas & data stok ----
    const tpl = new ExcelJS.Workbook();
    await tpl.xlsx.readFile(require('node:path').join(__dirname, '..', 'csck-template.xlsx'));
    assert.ok(tpl.worksheets.length >= 1);
    for (const sh of tpl.worksheets) {
        const info = C.readSheetInfo(sh), first = info.hdrRow + 2;
        assert.ok(info.hdrRow, `${sh.name}: header tidak ditemukan`);
        assert.ok(info.supplier, `${sh.name}: pemasok bawaan kosong`);
        for (let r = 1; r < info.hdrRow; r++) {                      // sel identitas kosong
            if (/^(nama perusahaan|nppbkc|npwp|alamat)/i.test(String(sh.getCell(r, 1).value || '').trim())) assert.equal(sh.getCell(r, 2).value, null, `${sh.name}: identitas terisi`);
        }
        assert.ok(sh.rowCount <= first + 1, `${sh.name}: ada baris data lama (${sh.rowCount} baris)`);
        for (let r = first; r <= first + 1; r++) for (const c of [1, 4, 5, 6]) assert.equal(sh.getCell(r, c).value, null, `${sh.name}: sel data terisi`);
    }

    console.log('csck-core: semua cek lolos');
})().catch(e => { console.error('GAGAL:', e); process.exit(1); });
