import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCatalogueSha256,
  downloadDecision19ProvinceCataloguePdf,
  parseDecision19ProvinceAppendix,
} from '../../src/shipping/locality-import.js';

const officialAppendixFixture = `
Phụ lục I
DANH MỤC VÀ MÃ SỐ CÁC ĐƠN VỊ HÀNH CHÍNH CẤP TỈNH
STT Mã số Tên tỉnh, thành phố
1 01 Thành phố Hà Nội
2 04 Tỉnh Cao Bằng
3 08 Tỉnh Tuyên Quang
4 11 Tỉnh Điện Biên
5 12 Tỉnh Lai Châu
6 14 Tỉnh Sơn La
7 15 Tỉnh Lào Cai
8 19 Tỉnh Thái Nguyên
9 20 Tỉnh Lạng Sơn
10 22 Tỉnh Quảng Ninh
11 24 Tỉnh Bắc Ninh
12 25 Tỉnh Phú Thọ
13 31 Thành phố Hải Phòng
14 33 Tỉnh Hưng Yên
15 37 Tỉnh Ninh Bình
16 38 Tỉnh Thanh Hóa
17 40 Tỉnh Nghệ An
18 42 Tỉnh Hà Tĩnh
19 44 Tỉnh Quảng Trị
20 46 Thành phố Huế
21 48 Thành phố Đà Nẵng
22 51 Tỉnh Quảng Ngãi
23 52 Tỉnh Gia Lai
24 56 Tỉnh Khánh Hòa
25 66 Tỉnh Đắk Lắk
26 68 Tỉnh Lâm Đồng
27 75 Tỉnh Đồng Nai
28 79 Thành phố Hồ Chí Minh
29 80 Tỉnh Tây Ninh
30 82 Tỉnh Đồng Tháp
31 86 Tỉnh Vĩnh Long
32 91 Tỉnh An Giang
33 92 Thành phố Cần Thơ
34 96 Tỉnh Cà Mau
Phụ lục II
DANH MỤC VÀ MÃ SỐ CÁC ĐƠN VỊ HÀNH CHÍNH CẤP XÃ
00004 Phường Ba Đình`;

test('Decision 19 parser keeps the exact two-digit provincial codes and the full Appendix I names', () => {
  const entries = parseDecision19ProvinceAppendix(officialAppendixFixture);

  assert.equal(entries.length, 34);
  assert.deepEqual(entries[0], {
    sourceLocalityCode: '01',
    name: 'Thành phố Hà Nội',
    level: 'PROVINCE',
  });
  assert.deepEqual(entries.at(-1), {
    sourceLocalityCode: '96',
    name: 'Tỉnh Cà Mau',
    level: 'PROVINCE',
  });
  assert.equal(
    entries.some((entry) => entry.sourceLocalityCode === '00004'),
    false,
    'Appendix II commune codes must not enter the province/city address catalogue.',
  );
  assert.equal(new Set(entries.map((entry) => entry.sourceLocalityCode)).size, 34);
});

test('Decision 19 parser rejects missing, duplicate or malformed provincial rows', () => {
  const incomplete = officialAppendixFixture.replace('34 96 Tỉnh Cà Mau\n', '');
  assert.throws(() => parseDecision19ProvinceAppendix(incomplete), /34|coverage|complete/i);

  const duplicate = officialAppendixFixture.replace('34 96 Tỉnh Cà Mau', '34 01 Tỉnh Cà Mau');
  assert.throws(() => parseDecision19ProvinceAppendix(duplicate), /duplicate|unique|trùng/i);

  const malformed = officialAppendixFixture.replace('1 01 Thành phố Hà Nội', '1 1 Thành phố Hà Nội');
  assert.throws(
    () => parseDecision19ProvinceAppendix(malformed),
    /34|coverage|code|two digit|format|STT|liên tục/i,
  );
});

test('official source downloader fails closed on HTTP errors and non-PDF response bodies', async () => {
  await assert.rejects(
    downloadDecision19ProvinceCataloguePdf(async () => new Response('unavailable', { status: 503 })),
    /HTTP 503/,
  );
  await assert.rejects(
    downloadDecision19ProvinceCataloguePdf(
      async () =>
        new Response('not a PDF', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    ),
    /does not return PDF|PDF/i,
  );
});

test('catalogue SHA-256 is a deterministic local file fingerprint', () => {
  assert.equal(
    computeCatalogueSha256(Buffer.from('decision-19-fixture')),
    '9faaf32bacd6b62157e58b0899900055415f3ff09ffdab6c4327080bdee18e66',
  );
});
