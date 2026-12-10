export const demoBundleKey = 'portfolio-furniture-20261023-v1';
export const demoMarker = `[demo-seed:${demoBundleKey}`;

export interface DemoCategorySpec {
  key: string;
  name: string;
  parentKey?: string;
}

export interface DemoProductSpec {
  key: string;
  name: string;
  code: string;
  slug: string;
  categoryKey: string;
  description: string;
  basePriceVnd: bigint;
  variantOne: { material: string; color: string; size: string };
  variantTwo: { material: string; color: string; size: string };
}

export interface DemoCartSpec {
  customerKey: string;
  lines: Array<{ sku: string; quantity: string }>;
}

export const demoCategories: DemoCategorySpec[] = [
  { key: 'living-room', name: 'Phòng khách (Demo 2026)' },
  { key: 'living-sofa', name: 'Sofa và ghế bành (Demo 2026)', parentKey: 'living-room' },
  { key: 'living-table', name: 'Bàn trà và kệ (Demo 2026)', parentKey: 'living-room' },
  { key: 'bedroom', name: 'Phòng ngủ (Demo 2026)' },
  { key: 'bedroom-bed', name: 'Giường ngủ (Demo 2026)', parentKey: 'bedroom' },
  { key: 'bedroom-storage', name: 'Tủ và tab đầu giường (Demo 2026)', parentKey: 'bedroom' },
  { key: 'dining-room', name: 'Phòng ăn (Demo 2026)' },
  { key: 'dining-furniture', name: 'Bàn và ghế ăn (Demo 2026)', parentKey: 'dining-room' },
  { key: 'workspace', name: 'Không gian làm việc (Demo 2026)' },
  { key: 'workspace-furniture', name: 'Bàn và kệ làm việc (Demo 2026)', parentKey: 'workspace' },
];

export const demoProducts: DemoProductSpec[] = [
  {
    key: 'product-01',
    name: 'Sofa góc L An Nhiên',
    code: 'DEMO26-NT-001',
    slug: 'demo-sofa-goc-l-an-nhien',
    categoryKey: 'living-sofa',
    description: 'Sofa góc chữ L bọc vải dệt, phù hợp phòng khách gia đình. Đệm ngồi tháo rời để vệ sinh.',
    basePriceVnd: 18_900_000n,
    variantOne: { material: 'Vải bố', color: 'Be cát', size: 'Góc trái, 2.6 m' },
    variantTwo: { material: 'Vải bố', color: 'Xanh rêu', size: 'Góc phải, 2.6 m' },
  },
  {
    key: 'product-02',
    name: 'Sofa văng Mộc Lam',
    code: 'DEMO26-NT-002',
    slug: 'demo-sofa-vang-moc-lam',
    categoryKey: 'living-sofa',
    description: 'Sofa văng ba chỗ với khung gỗ tự nhiên và chân cao dễ vệ sinh sàn.',
    basePriceVnd: 13_500_000n,
    variantOne: { material: 'Vải linen', color: 'Xám sáng', size: '2 chỗ' },
    variantTwo: { material: 'Vải linen', color: 'Nâu đất', size: '3 chỗ' },
  },
  {
    key: 'product-03',
    name: 'Ghế bành Lá Non',
    code: 'DEMO26-NT-003',
    slug: 'demo-ghe-banh-la-non',
    categoryKey: 'living-sofa',
    description: 'Ghế bành tựa lưng cong, đệm bọc vải và tay vịn gỗ bo tròn.',
    basePriceVnd: 6_200_000n,
    variantOne: { material: 'Vải dệt', color: 'Xanh olive', size: 'Rộng 78 cm' },
    variantTwo: { material: 'Vải dệt', color: 'Kem', size: 'Rộng 78 cm' },
  },
  {
    key: 'product-04',
    name: 'Ghế đôn Tròn Mây',
    code: 'DEMO26-NT-004',
    slug: 'demo-ghe-don-tron-may',
    categoryKey: 'living-sofa',
    description: 'Ghế đôn nhỏ gọn bọc vải, dùng làm chỗ ngồi phụ hoặc kê chân.',
    basePriceVnd: 2_450_000n,
    variantOne: { material: 'Vải bố', color: 'Ghi nhạt', size: 'Đường kính 42 cm' },
    variantTwo: { material: 'Mây đan', color: 'Màu tự nhiên', size: 'Đường kính 42 cm' },
  },
  {
    key: 'product-05',
    name: 'Bàn trà Gỗ Sồi Mây',
    code: 'DEMO26-NT-005',
    slug: 'demo-ban-tra-go-soi-may',
    categoryKey: 'living-table',
    description: 'Bàn trà mặt gỗ sồi hoàn thiện dầu lau, có ngăn mở để cất tạp chí và điều khiển.',
    basePriceVnd: 4_850_000n,
    variantOne: { material: 'Gỗ sồi', color: 'Sồi sáng', size: 'Dài 110 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Nâu mật ong', size: 'Dài 110 cm' },
  },
  {
    key: 'product-06',
    name: 'Kệ tivi Thanh Gỗ',
    code: 'DEMO26-NT-006',
    slug: 'demo-ke-tivi-thanh-go',
    categoryKey: 'living-table',
    description: 'Kệ tivi thấp có lỗ đi dây phía sau và hai khoang cánh mở.',
    basePriceVnd: 7_900_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Nâu sáng', size: 'Dài 160 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Óc chó', size: 'Dài 180 cm' },
  },
  {
    key: 'product-07',
    name: 'Bàn cạnh Khe Nắng',
    code: 'DEMO26-NT-007',
    slug: 'demo-ban-canh-khe-nang',
    categoryKey: 'living-table',
    description: 'Bàn cạnh sofa mặt tròn, chân gỗ vững và gọn cho căn hộ nhỏ.',
    basePriceVnd: 2_150_000n,
    variantOne: { material: 'Gỗ sồi', color: 'Sồi tự nhiên', size: 'Đường kính 45 cm' },
    variantTwo: { material: 'Gỗ sồi', color: 'Nâu trầm', size: 'Đường kính 50 cm' },
  },
  {
    key: 'product-08',
    name: 'Giường ngủ Mây Sáng',
    code: 'DEMO26-NT-008',
    slug: 'demo-giuong-ngu-may-sang',
    categoryKey: 'bedroom-bed',
    description: 'Giường khung gỗ chắc chắn, đầu giường nan thoáng và khoảng trống dễ lau dưới gầm.',
    basePriceVnd: 12_800_000n,
    variantOne: { material: 'Gỗ sồi', color: 'Sồi sáng', size: '1.6 × 2 m' },
    variantTwo: { material: 'Gỗ sồi', color: 'Nâu tự nhiên', size: '1.8 × 2 m' },
  },
  {
    key: 'product-09',
    name: 'Giường bọc vải Nguyệt',
    code: 'DEMO26-NT-009',
    slug: 'demo-giuong-boc-vai-nguyet',
    categoryKey: 'bedroom-bed',
    description: 'Giường bọc vải đầu giường đệm mềm, thiết kế thanh gọn cho phòng ngủ hiện đại.',
    basePriceVnd: 15_600_000n,
    variantOne: { material: 'Vải linen', color: 'Ghi ấm', size: '1.6 × 2 m' },
    variantTwo: { material: 'Vải linen', color: 'Be', size: '1.8 × 2 m' },
  },
  {
    key: 'product-10',
    name: 'Giường đơn Gió Nhẹ',
    code: 'DEMO26-NT-010',
    slug: 'demo-giuong-don-gio-nhe',
    categoryKey: 'bedroom-bed',
    description: 'Giường đơn khung gỗ có thanh đỡ chắc chắn, phù hợp phòng ngủ phụ hoặc phòng trẻ.',
    basePriceVnd: 8_200_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Trắng gỗ', size: '1.2 × 2 m' },
    variantTwo: { material: 'Gỗ cao su', color: 'Nâu sáng', size: '1.4 × 2 m' },
  },
  {
    key: 'product-11',
    name: 'Tab đầu giường Nếp',
    code: 'DEMO26-NT-011',
    slug: 'demo-tab-dau-giuong-nep',
    categoryKey: 'bedroom-storage',
    description: 'Tab đầu giường một ngăn kéo ray trượt và khoang dưới để sách.',
    basePriceVnd: 2_950_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Nâu nhạt', size: 'Rộng 45 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Trắng kem', size: 'Rộng 50 cm' },
  },
  {
    key: 'product-12',
    name: 'Tủ quần áo Cánh Lam',
    code: 'DEMO26-NT-012',
    slug: 'demo-tu-quan-ao-canh-lam',
    categoryKey: 'bedroom-storage',
    description: 'Tủ quần áo hai cánh có thanh treo và ngăn xếp đồ, hoàn thiện bề mặt dễ lau.',
    basePriceVnd: 14_900_000n,
    variantOne: { material: 'Gỗ công nghiệp', color: 'Sồi sáng', size: 'Rộng 120 cm' },
    variantTwo: { material: 'Gỗ công nghiệp', color: 'Trắng ngà', size: 'Rộng 160 cm' },
  },
  {
    key: 'product-13',
    name: 'Tủ ngăn kéo Mộc Bản',
    code: 'DEMO26-NT-013',
    slug: 'demo-tu-ngan-keo-moc-ban',
    categoryKey: 'bedroom-storage',
    description: 'Tủ thấp bốn ngăn kéo để quần áo gấp, phụ kiện hoặc khăn trải giường.',
    basePriceVnd: 6_750_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Nâu mật ong', size: '4 ngăn' },
    variantTwo: { material: 'Gỗ cao su', color: 'Sồi sáng', size: '5 ngăn' },
  },
  {
    key: 'product-14',
    name: 'Bàn ăn Bốn Mùa',
    code: 'DEMO26-NT-014',
    slug: 'demo-ban-an-bon-mua',
    categoryKey: 'dining-furniture',
    description: 'Bàn ăn mặt chữ nhật bo cạnh, phù hợp bữa ăn gia đình và dễ phối ghế gỗ.',
    basePriceVnd: 8_900_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Nâu sáng', size: '4 người, dài 120 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Óc chó', size: '6 người, dài 150 cm' },
  },
  {
    key: 'product-15',
    name: 'Bàn ăn Gỗ Sồi Hạ',
    code: 'DEMO26-NT-015',
    slug: 'demo-ban-an-go-soi-ha',
    categoryKey: 'dining-furniture',
    description: 'Bàn ăn gỗ sồi vân tự nhiên, chân bàn thuôn và kết cấu lắp ráp chắc chắn.',
    basePriceVnd: 12_700_000n,
    variantOne: { material: 'Gỗ sồi', color: 'Sồi tự nhiên', size: '4 người, dài 130 cm' },
    variantTwo: { material: 'Gỗ sồi', color: 'Nâu trầm', size: '6 người, dài 160 cm' },
  },
  {
    key: 'product-16',
    name: 'Ghế ăn Lưng Cong',
    code: 'DEMO26-NT-016',
    slug: 'demo-ghe-an-lung-cong',
    categoryKey: 'dining-furniture',
    description: 'Ghế ăn lưng cong ôm nhẹ, mặt ngồi gỗ bo cạnh và chân ghế có giằng.',
    basePriceVnd: 2_350_000n,
    variantOne: { material: 'Gỗ tần bì', color: 'Gỗ tự nhiên', size: 'Cao mặt ngồi 45 cm' },
    variantTwo: { material: 'Gỗ tần bì', color: 'Nâu đậm', size: 'Cao mặt ngồi 45 cm' },
  },
  {
    key: 'product-17',
    name: 'Ghế ăn Nắng Mai',
    code: 'DEMO26-NT-017',
    slug: 'demo-ghe-an-nang-mai',
    categoryKey: 'dining-furniture',
    description: 'Ghế ăn thanh mảnh, tựa lưng nan gỗ và mặt ghế có thể lau sạch nhanh.',
    basePriceVnd: 1_950_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Sồi sáng', size: 'Cao mặt ngồi 45 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Nâu hạt dẻ', size: 'Cao mặt ngồi 45 cm' },
  },
  {
    key: 'product-18',
    name: 'Bàn làm việc Nhịp Nhà',
    code: 'DEMO26-NT-018',
    slug: 'demo-ban-lam-viec-nhip-nha',
    categoryKey: 'workspace-furniture',
    description: 'Bàn làm việc có ngăn kéo gọn, lỗ đi dây và mặt bàn đủ rộng cho máy tính cá nhân.',
    basePriceVnd: 5_650_000n,
    variantOne: { material: 'Gỗ cao su', color: 'Sồi sáng', size: 'Dài 120 cm' },
    variantTwo: { material: 'Gỗ cao su', color: 'Nâu sáng', size: 'Dài 140 cm' },
  },
  {
    key: 'product-19',
    name: 'Bàn làm việc Gọn Gàng',
    code: 'DEMO26-NT-019',
    slug: 'demo-ban-lam-viec-gon-gang',
    categoryKey: 'workspace-furniture',
    description: 'Bàn làm việc tối giản có kệ nâng màn hình và khoảng để chân thoáng.',
    basePriceVnd: 4_450_000n,
    variantOne: { material: 'Gỗ công nghiệp', color: 'Trắng sồi', size: 'Dài 100 cm' },
    variantTwo: { material: 'Gỗ công nghiệp', color: 'Nâu gỗ', size: 'Dài 120 cm' },
  },
  {
    key: 'product-20',
    name: 'Kệ sách Ô Cửa',
    code: 'DEMO26-NT-020',
    slug: 'demo-ke-sach-o-cua',
    categoryKey: 'workspace-furniture',
    description: 'Kệ sách nhiều ô mở, có thể đặt sát tường phòng làm việc hoặc phòng sinh hoạt.',
    basePriceVnd: 3_850_000n,
    variantOne: { material: 'Gỗ công nghiệp', color: 'Trắng', size: '5 ngăn' },
    variantTwo: { material: 'Gỗ công nghiệp', color: 'Sồi sáng', size: '8 ngăn' },
  },
];

export const demoCustomers = Array.from({ length: 10 }, (_, index) => {
  const number = index + 1;
  return {
    key: `customer-${String(number).padStart(2, '0')}`,
    email: `demo+webselling-furniture-customer${String(number).padStart(2, '0')}@example.com`,
    displayName: [
      'Nguyễn Minh An',
      'Trần Thu Hà',
      'Lê Gia Bảo',
      'Phạm Ngọc Mai',
      'Võ Quốc Huy',
      'Đặng Khánh Linh',
      'Bùi Thành Nam',
      'Đỗ Yến Nhi',
      'Hoàng Tuấn Kiệt',
      'Nguyễn Bảo Trâm',
    ][index]!,
    isActive: number !== 9 && number !== 10,
  };
});

export const demoStaff = [
  {
    key: 'staff-01',
    email: 'demo+webselling-furniture-staff01@example.com',
    displayName: 'Lê Thanh Tùng',
    isActive: true,
  },
  {
    key: 'staff-02',
    email: 'demo+webselling-furniture-staff02@example.com',
    displayName: 'Phạm Mỹ Duyên',
    isActive: true,
  },
  {
    key: 'staff-03',
    email: 'demo+webselling-furniture-staff03@example.com',
    displayName: 'Trần Đức Long',
    isActive: false,
  },
];

export function variantSku(product: DemoProductSpec, index: 1 | 2): string {
  return `${product.code}-V${index}`;
}

export function demoProductImage(product: DemoProductSpec) {
  return [
    {
      url: `http://localhost:5173/demo-furniture/${product.slug}.svg`,
      altText: `Minh họa demo nội thất: ${product.name}`,
    },
  ];
}

export const demoCarts: DemoCartSpec[] = [
  {
    customerKey: 'customer-01',
    lines: [
      { sku: 'DEMO26-NT-001-V1', quantity: '1' },
      { sku: 'DEMO26-NT-002-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-02',
    lines: [
      { sku: 'DEMO26-NT-003-V1', quantity: '1' },
      { sku: 'DEMO26-NT-004-V1', quantity: '1' },
      { sku: 'DEMO26-NT-006-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-03',
    lines: [
      { sku: 'DEMO26-NT-005-V1', quantity: '2' },
      { sku: 'DEMO26-NT-001-V2', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-04',
    lines: [
      { sku: 'DEMO26-NT-008-V1', quantity: '2' },
      { sku: 'DEMO26-NT-007-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-05',
    lines: [
      { sku: 'DEMO26-NT-012-V1', quantity: '2' },
      { sku: 'DEMO26-NT-011-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-06',
    lines: [
      { sku: 'DEMO26-NT-018-V1', quantity: '1' },
      { sku: 'DEMO26-NT-010-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-07',
    lines: [
      { sku: 'DEMO26-NT-017-V2', quantity: '1' },
      { sku: 'DEMO26-NT-016-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-08',
    lines: [
      { sku: 'DEMO26-NT-013-V1', quantity: '1' },
      { sku: 'DEMO26-NT-014-V1', quantity: '1' },
      { sku: 'DEMO26-NT-015-V1', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-09',
    lines: [
      { sku: 'DEMO26-NT-002-V2', quantity: '1' },
      { sku: 'DEMO26-NT-009-V2', quantity: '1' },
    ],
  },
  {
    customerKey: 'customer-10',
    lines: [
      { sku: 'DEMO26-NT-001-V2', quantity: '1' },
      { sku: 'DEMO26-NT-004-V2', quantity: '1' },
    ],
  },
];

export interface DemoVoucherLineSpec {
  sku: string;
  quantity: string;
}
export interface DemoVoucherSpec {
  key: string;
  status: 'POSTED' | 'DRAFT' | 'CANCELLED';
  lines: DemoVoucherLineSpec[];
}

export const demoReceipts: DemoVoucherSpec[] = [
  { key: 'receipt-01', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-003-V1', quantity: '2' }] },
  { key: 'receipt-02', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-004-V1', quantity: '1' }] },
  { key: 'receipt-03', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-009-V1', quantity: '2' }] },
  { key: 'receipt-04', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-014-V1', quantity: '1' }] },
  { key: 'receipt-05', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-016-V1', quantity: '2' }] },
  { key: 'receipt-06', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-018-V1', quantity: '1' }] },
  { key: 'receipt-07', status: 'DRAFT', lines: [{ sku: 'DEMO26-NT-001-V1', quantity: '1' }] },
  { key: 'receipt-08', status: 'DRAFT', lines: [{ sku: 'DEMO26-NT-002-V1', quantity: '1' }] },
  { key: 'receipt-09', status: 'CANCELLED', lines: [{ sku: 'DEMO26-NT-010-V1', quantity: '1' }] },
  { key: 'receipt-10', status: 'CANCELLED', lines: [{ sku: 'DEMO26-NT-015-V2', quantity: '1' }] },
];

export const demoIssues: DemoVoucherSpec[] = [
  {
    key: 'issue-01-stock-warning',
    status: 'POSTED',
    lines: [
      { sku: 'DEMO26-NT-005-V1', quantity: '5' },
      { sku: 'DEMO26-NT-008-V1', quantity: '5' },
      { sku: 'DEMO26-NT-012-V1', quantity: '5' },
    ],
  },
  { key: 'issue-02', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-002-V1', quantity: '1' }] },
  { key: 'issue-03', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-003-V1', quantity: '1' }] },
  { key: 'issue-04', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-009-V1', quantity: '1' }] },
  { key: 'issue-05', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-014-V1', quantity: '1' }] },
  { key: 'issue-06', status: 'POSTED', lines: [{ sku: 'DEMO26-NT-016-V1', quantity: '1' }] },
  { key: 'issue-07', status: 'DRAFT', lines: [{ sku: 'DEMO26-NT-006-V1', quantity: '1' }] },
  { key: 'issue-08', status: 'DRAFT', lines: [{ sku: 'DEMO26-NT-010-V1', quantity: '1' }] },
  { key: 'issue-09', status: 'CANCELLED', lines: [{ sku: 'DEMO26-NT-015-V1', quantity: '1' }] },
  { key: 'issue-10', status: 'CANCELLED', lines: [{ sku: 'DEMO26-NT-004-V2', quantity: '1' }] },
];
