import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PageSizes, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ExportRow } from './document-data';

export type PrintableDocument = {
  kind?: 'sales-slip' | 'report';
  title: string;
  subtitle: string;
  notes: string[];
  details: ExportRow[];
  columns: ExportRow;
  groups: ExportRow[];
  totals: ExportRow[];
};

const margin = 40;
const fontSize = 10;
const lineHeight = 15;
const pageWidth = PageSizes.A4[0];
const pageHeight = PageSizes.A4[1];
const contentWidth = pageWidth - margin * 2;
const columnWidths = [contentWidth * 0.44, contentWidth * 0.13, contentWidth * 0.2, contentWidth * 0.23];
const columnStarts = columnWidths.map(
  (_, index) => margin + columnWidths.slice(0, index).reduce((sum, width) => sum + width, 0),
);

function displayNumber(value: string): string {
  return /^-?\d+$/u.test(value) ? value.replace(/\B(?=(\d{3})+(?!\d))/gu, '.') : value;
}

function wrap(text: string, font: PDFFont, width: number, size = fontSize): string[] {
  const words = text.replace(/[\r\n\t]+/gu, ' ').split(/\s+/u);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    for (const char of word) {
      if (font.widthOfTextAtSize(current + char, size) > width && current) {
        lines.push(current);
        current = '';
      }
      current += char;
    }
  }
  if (current || !lines.length) lines.push(current);
  return lines;
}

export async function createDocumentPdf(
  documentData: PrintableDocument,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });
  pdf.setTitle(documentData.title);
  pdf.setLanguage('vi-VN');
  pdf.setCreator('Nội thất — phiếu xuất từ dữ liệu hệ thống');
  const ink = rgb(0.14, 0.2, 0.18);
  const secondary = rgb(0.34, 0.4, 0.37);
  const rule = rgb(0.78, 0.84, 0.8);
  const headerFill = rgb(0.94, 0.96, 0.95);
  let page!: PDFPage;
  let y!: number;
  function newPage() {
    page = pdf.addPage(PageSizes.A4);
    y = pageHeight - margin;
    page.drawText(documentData.title, { x: margin, y, font, size: 17, color: ink });
    y -= 22;
    for (const line of wrap(documentData.subtitle, font, contentWidth, 9)) {
      page.drawText(line, { x: margin, y, font, size: 9, color: secondary });
      y -= 13;
    }
    page.drawLine({
      start: { x: margin, y: y - 2 },
      end: { x: pageWidth - margin, y: y - 2 },
      thickness: 1,
      color: rule,
    });
    y -= 20;
  }
  function ensure(height: number) {
    if (y - height < margin + 25) newPage();
  }
  function labelValue(label: string, value: string, emphasis = false) {
    const left = wrap(label, font, 275);
    const formatted = label.includes('(VND)') ? displayNumber(value) : value;
    const right = wrap(formatted, font, contentWidth - 295, emphasis ? 11 : fontSize);
    const height =
      Math.max(left.length, right.length) * lineHeight +
      (emphasis ? 12 : documentData.kind === 'sales-slip' ? 1 : 5);
    ensure(height);
    if (emphasis) {
      page.drawRectangle({
        x: margin,
        y: y - height + 9,
        width: contentWidth,
        height: height + 7,
        color: headerFill,
      });
    }
    left.forEach((line, index) =>
      page.drawText(line, {
        x: margin + (emphasis ? 10 : 0),
        y: y - index * lineHeight,
        font,
        size: emphasis ? 11 : fontSize,
        color: ink,
      }),
    );
    right.forEach((line, index) =>
      page.drawText(line, {
        x: pageWidth - margin - (emphasis ? 10 : 0) - font.widthOfTextAtSize(line, emphasis ? 11 : fontSize),
        y: y - index * lineHeight,
        font,
        size: emphasis ? 11 : fontSize,
        color: ink,
      }),
    );
    y -= height;
  }
  function drawNotes() {
    for (const note of documentData.notes) {
      const lines = wrap(note, font, contentWidth, 9);
      ensure(lines.length * 13 + 5);
      for (const line of lines) {
        page.drawText(line, { x: margin, y, font, size: 9, color: secondary });
        y -= 13;
      }
      y -= 5;
    }
  }
  function drawTotals() {
    for (const [label, value] of documentData.totals) {
      const emphasis = documentData.kind === 'sales-slip' && label === 'Tổng phải thu (VND)';
      if (emphasis) y -= 12;
      labelValue(label ?? '', value ?? '', emphasis);
    }
  }
  function rowLayout(cells: ExportRow, heading: boolean) {
    const name = cells[0] ?? '';
    const delimiter = documentData.kind === 'sales-slip' && !heading ? name.lastIndexOf(' / ') : -1;
    const product = delimiter < 0 ? name : name.slice(0, delimiter);
    const sku = delimiter < 0 ? '' : name.slice(delimiter + 3);
    const nameLines = wrap(product, font, columnWidths[0]! - 20, heading ? 9 : 10);
    const skuLines = sku ? wrap(sku, font, columnWidths[0]! - 20, 8.5) : [];
    const otherLines = [1, 2, 3].map((index) =>
      wrap(
        heading ? (cells[index] ?? '') : displayNumber(cells[index] ?? ''),
        font,
        columnWidths[index]! - 18,
        9,
      ),
    );
    const textHeight = Math.max(
      nameLines.length * 13 + skuLines.length * 12,
      ...otherLines.map((lines) => lines.length * 13),
    );
    return { nameLines, skuLines, otherLines, height: 14 + textHeight + (heading ? 7 : 8) };
  }
  function tableRow(cells: ExportRow, heading: boolean, layout = rowLayout(cells, heading)) {
    const top = y;
    if (heading) {
      page.drawRectangle({
        x: margin,
        y: top - layout.height,
        width: contentWidth,
        height: layout.height,
        color: headerFill,
      });
    }
    layout.nameLines.forEach((line, index) =>
      page.drawText(line, {
        x: columnStarts[0]! + 10,
        y: top - 14 - index * 13,
        font,
        size: heading ? 9 : 10,
        color: heading ? secondary : ink,
      }),
    );
    layout.skuLines.forEach((line, index) =>
      page.drawText(line, {
        x: columnStarts[0]! + 10,
        y: top - 14 - layout.nameLines.length * 13 - index * 12,
        font,
        size: 8.5,
        color: secondary,
      }),
    );
    layout.otherLines.forEach((lines, offset) => {
      const index = offset + 1;
      for (const [lineIndex, line] of lines.entries()) {
        const textWidth = font.widthOfTextAtSize(line, 9);
        const x =
          index === 1
            ? columnStarts[index]! + (columnWidths[index]! - textWidth) / 2
            : columnStarts[index]! + columnWidths[index]! - 10 - textWidth;
        page.drawText(line, {
          x,
          y: top - 14 - lineIndex * 13,
          font,
          size: 9,
          color: heading ? secondary : ink,
        });
      }
    });
    y -= layout.height;
    page.drawLine({
      start: { x: margin, y: y + 1 },
      end: { x: pageWidth - margin, y: y + 1 },
      thickness: heading ? 0.7 : 0.45,
      color: rule,
    });
  }
  function drawTable() {
    if (!documentData.groups.length) return;
    const heading = rowLayout(documentData.columns, true);
    const first = rowLayout(documentData.groups[0]!, false);
    ensure(heading.height + first.height);
    tableRow(documentData.columns, true, heading);
    for (const row of documentData.groups) {
      const layout = rowLayout(row, false);
      if (y - layout.height < margin + 25) {
        newPage();
        tableRow(documentData.columns, true, heading);
      }
      tableRow(row, false, layout);
    }
  }
  newPage();
  for (const [label, value] of documentData.details) labelValue(label ?? '', value ?? '');
  y -= 16;
  if (documentData.kind === 'sales-slip') {
    drawTable();
    y -= 18;
    drawTotals();
    y -= 12;
    drawNotes();
  } else {
    drawTotals();
    y -= 12;
    drawNotes();
    y -= 16;
    drawTable();
  }
  for (const [index, sheet] of pdf.getPages().entries()) {
    const text = `${index + 1} / ${pdf.getPageCount()}`;
    sheet.drawText(text, {
      x: pageWidth - margin - font.widthOfTextAtSize(text, 9),
      y: 22,
      font,
      size: 9,
      color: secondary,
    });
  }
  return pdf.save();
}

export async function loadPdfFont(): Promise<Uint8Array> {
  const response = await fetch(`${import.meta.env.BASE_URL}fonts/BeVietnamPro-Regular.ttf`);
  if (!response.ok) throw new Error('Không tải được phông chữ để tạo PDF.');
  return new Uint8Array(await response.arrayBuffer());
}
