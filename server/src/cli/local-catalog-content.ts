import {
  descriptionPlainText,
  parseProductDescription,
  type ProductDescriptionDocument,
} from '../catalog/product-description.js';

export type CatalogSourceFacts = {
  name: string;
  category: string;
  sourceCode: string;
  facts?: string[];
  specifications?: Array<{ label: string; value: string }>;
  care?: string;
  editorialNote?: string;
};

const text = (value: string) => [{ type: 'text' as const, text: value }];
const paragraph = (value: string) => ({ type: 'paragraph' as const, content: text(value) });
const heading = (value: string) => ({
  type: 'heading' as const,
  attrs: { level: 3 as const },
  content: text(value),
});
const roomByCategory: Record<string, string> = {
  'Sofa băng': 'phòng khách',
  'Sofa góc': 'phòng khách',
  Armchair: 'góc ngồi và phòng khách',
  'Ghế ăn': 'phòng ăn',
  'Bàn ăn': 'phòng ăn',
  'Bàn nước': 'khu vực tiếp khách',
  Giường: 'phòng ngủ',
  'Tủ tivi': 'phòng khách',
  'Tủ đầu giường': 'không gian bên cạnh giường ngủ',
  'Bàn làm việc': 'góc làm việc',
  'Kệ trưng bày': 'khu vực lưu trữ và trưng bày',
  'Tủ ly': 'phòng ăn',
  'Tủ rượu': 'phòng ăn',
  'Tủ cabinet': 'phòng khách và khu vực lưu trữ',
};

function meaningfulSpecs(source: CatalogSourceFacts): Array<{ label: string; value: string }> {
  const entries: Array<{ label: string; value: string }> = [];
  for (const spec of source.specifications ?? []) {
    const label = spec.label.trim().replace(/:$/, '');
    const value = spec.value.trim();
    if (
      label &&
      value &&
      label.length <= 120 &&
      value.length <= 120 &&
      !/^(bảo hành|giao hàng|giá|tồn kho|sản phẩm bao gồm)$/i.test(label)
    )
      entries.push({ label, value });
  }
  // Older, owner-reviewed source rows have free-form facts rather than labeled fields.
  for (const fact of source.facts ?? []) {
    for (const piece of fact.split(';').map((part) => part.trim())) {
      if (!piece || /trang không nêu|tên và giá xác minh|trang xác nhận tên/i.test(piece)) continue;
      const dimensions = /^(Dài|Rộng|Cao)\s+([\d.,]+\s*(?:mm|cm|m))$/i.exec(piece);
      if (dimensions)
        entries.push({
          label: dimensions[1]![0]!.toLocaleUpperCase('vi') + dimensions[1]!.slice(1).toLocaleLowerCase('vi'),
          value: dimensions[2]!,
        });
      else if (/^Màu\s+/i.test(piece))
        entries.push({ label: 'Màu sắc', value: piece.replace(/^Màu\s+/i, '') });
      else if (/^Kích thước tên mẫu\s+/i.test(piece))
        entries.push({
          label: 'Kích thước ghi trong tên mẫu',
          value: piece.replace(/^Kích thước tên mẫu\s+/i, ''),
        });
      else if (/^(Vải|Da|Gỗ|Chân|Khung)/i.test(piece) && piece.length <= 120)
        entries.push({ label: 'Vật liệu/hoàn thiện theo nguồn', value: piece });
      else if (/\d+(?:[,.]\d+)?\s*chỗ/i.test(piece))
        entries.push({ label: 'Số chỗ theo tên/mô tả', value: piece });
    }
  }
  const unique = new Map<string, { label: string; value: string }>();
  for (const spec of entries) {
    if (!unique.has(spec.label.toLocaleLowerCase('vi'))) unique.set(spec.label.toLocaleLowerCase('vi'), spec);
  }
  return [...unique.values()].slice(0, 20);
}

export function buildLocalCatalogContent(
  source: CatalogSourceFacts,
  image: { url: string; altText: string },
): {
  shortDescription: string;
  highlights: string[];
  specifications: Array<{ label: string; value: string }>;
  descriptionContent: ProductDescriptionDocument;
  description: string;
} {
  const category = source.category;
  const room = roomByCategory[category];
  if (!room || !source.name.trim() || !/^3\*\d+$/.test(source.sourceCode)) {
    throw new Error(`Unsupported or incomplete source product: ${source.name}.`);
  }
  const specifications = meaningfulSpecs(source);
  const color = specifications.find(({ label }) => /màu/i.test(label));
  const material = specifications.find(({ label }) => /chất liệu|vật liệu/i.test(label));
  const dimensions = specifications.filter(({ label }) => /dài|rộng|cao|kích thước|đường kính/i.test(label));
  const outline = [color && `${color.label.toLowerCase()} ${color.value}`, material && material.value]
    .filter(Boolean)
    .join('; ');
  const intro = `${source.name} thuộc nhóm ${category}, được giới thiệu cho ${room}.${outline ? ` Thông tin nguồn ghi nhận ${outline}.` : ''}`;
  const shape = dimensions.length
    ? `Các số đo đã công bố gồm ${dimensions.map(({ label, value }) => `${label.toLowerCase()} ${value}`).join(', ')}. Hãy đối chiếu các số đo này với vị trí đặt dự kiến và lối đi xung quanh trước khi lựa chọn.`
    : `Trang nguồn chưa công bố đủ số đo tổng thể cho mẫu này. Hãy đo vị trí đặt dự kiến ở ${room} và kiểm tra kích thước thực tế trước khi lựa chọn.`;
  const details = specifications.length
    ? specifications.map(({ label, value }) => `${label}: ${value}`)
    : [`Loại sản phẩm: ${category}`];
  const careSource = source.care?.trim() ?? '';
  const careGuidance = [
    /ánh nắng trực tiếp/i.test(careSource) ? 'hạn chế nắng chiếu trực tiếp' : '',
    /ẩm thấp|nơi ẩm/i.test(careSource) ? 'tránh nơi ẩm' : '',
    /khăn mềm|khăn ẩm/i.test(careSource) ? 'lau bằng khăn mềm theo hướng dẫn vật liệu' : '',
    /giặt khô/i.test(careSource) ? 'chỉ giặt khô phần vải được chỉ định' : '',
  ].filter(Boolean);
  const nodes: ProductDescriptionDocument['content'] = [
    { type: 'heading', attrs: { level: 2 }, content: text(source.name) },
    paragraph(intro),
    ...(source.editorialNote?.trim() ? [paragraph(source.editorialNote.trim().slice(0, 650))] : []),
    heading('Đặc điểm đã đối chiếu'),
    {
      type: 'bulletList',
      content: details.map((line) => ({ type: 'listItem', content: [paragraph(line)] })),
    },
    paragraph(shape),
    { type: 'image', attrs: { src: image.url, alt: image.altText } },
    heading('Bố trí và sử dụng'),
    paragraph(
      `Khi sắp xếp ${category.toLocaleLowerCase('vi')} trong ${room}, hãy chừa khoảng trống phù hợp để di chuyển và sử dụng. Màu sắc trong ảnh có thể khác theo ánh sáng và màn hình hiển thị.`,
    ),
    ...(careGuidance.length
      ? [paragraph(`Lưu ý chăm sóc theo trang nguồn: ${careGuidance.join('; ')}.`)]
      : []),
    paragraph(
      'Giá bán, số lượng sẵn có và chính sách bảo hành của website này chưa được thiết lập cho mẫu trưng bày.',
    ),
  ];
  const descriptionContent = parseProductDescription({ type: 'doc', content: nodes });
  if (!descriptionContent) throw new Error(`Could not build description for ${source.name}.`);
  const editorialSentences =
    source.editorialNote
      ?.trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean) ?? [];
  const highlights = [...details, ...editorialSentences]
    .filter((line) => line.length <= 160)
    .filter((line, index, all) => all.indexOf(line) === index)
    .slice(0, 6);
  const shortDescription =
    `${source.name} — ${category.toLocaleLowerCase('vi')}${outline ? `; ${outline}` : ''}.` +
    (editorialSentences[0] ? ` ${editorialSentences[0]}` : '');
  return {
    shortDescription: shortDescription.slice(0, 500),
    highlights,
    specifications,
    descriptionContent,
    description: descriptionPlainText(descriptionContent),
  };
}
