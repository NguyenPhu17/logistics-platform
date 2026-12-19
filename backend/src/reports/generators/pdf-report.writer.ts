import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import PDFDocument from 'pdfkit';
import { ReportDefinition, ReportRow } from './report-dataset.types';

const FONT_CANDIDATES = [
  {
    regular: '/usr/share/fonts/google-noto/NotoSans-Regular.ttf',
    bold: '/usr/share/fonts/google-noto/NotoSans-Bold.ttf',
  },
  {
    regular: '/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf',
    bold: '/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf',
  },
  {
    regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  },
];

@Injectable()
export class PdfReportWriter {
  private readonly fontPair: { regular: string; bold: string } | null;

  constructor() {
    this.fontPair = this.detectUnicodeFontPair();
  }

  async write(
    outputPath: string,
    definition: ReportDefinition,
    batches: AsyncIterable<ReportRow[]>,
  ): Promise<number> {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 28,
      bufferPages: false,
      autoFirstPage: true,
    });

    const writeStream = fs.createWriteStream(outputPath);

    const streamDone = new Promise<void>((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
      doc.on('error', reject);
    });

    doc.pipe(writeStream);

    const regularFont = this.fontPair ? 'ReportRegular' : 'Helvetica';
    const boldFont = this.fontPair ? 'ReportBold' : 'Helvetica-Bold';
    if (this.fontPair) {
      doc.registerFont(regularFont, this.fontPair.regular);
      doc.registerFont(boldFont, this.fontPair.bold);
    }

    const pageLeft = doc.page.margins.left;
    const contentWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const pageBottom = doc.page.height - doc.page.margins.bottom;

    const totalWeight = definition.columns.reduce(
      (sum, col) => sum + col.pdfWeight,
      0,
    );
    const columnWidths = definition.columns.map(
      (col) => (col.pdfWeight / totalWeight) * contentWidth,
    );

    const cellPadX = 3;
    const cellPadY = 3;
    const headerHeight = 22;

    let currentY = this.drawDocumentHeader(
      doc,
      definition,
      boldFont,
      regularFont,
      pageLeft,
      contentWidth,
    );
    currentY = this.drawTableHeader(
      doc,
      definition,
      columnWidths,
      boldFont,
      pageLeft,
      currentY,
      contentWidth,
      headerHeight,
      cellPadX,
    );

    let totalRows = 0;

    try {
      for await (const batch of batches) {
        for (const record of batch) {
          const texts = definition.columns.map((column) =>
            this.formatCell(record[column.key]),
          );

          doc.font(regularFont).fontSize(6.5);
          let maxHeight = 14;
          for (let i = 0; i < texts.length; i += 1) {
            const h = doc.heightOfString(texts[i], {
              width: Math.max(8, columnWidths[i] - cellPadX * 2),
              lineBreak: true,
            });
            if (h + cellPadY * 2 > maxHeight) {
              maxHeight = h + cellPadY * 2;
            }
          }
          const rowHeight = Math.min(maxHeight, 56);

          if (currentY + rowHeight > pageBottom - 18) {
            doc.addPage();
            currentY = doc.page.margins.top;
            currentY = this.drawTableHeader(
              doc,
              definition,
              columnWidths,
              boldFont,
              pageLeft,
              currentY,
              contentWidth,
              headerHeight,
              cellPadX,
            );
          }

          if (totalRows % 2 === 1) {
            doc
              .save()
              .fillColor('#F8FAFC')
              .rect(pageLeft, currentY, contentWidth, rowHeight)
              .fill()
              .restore();
          }

          doc.font(regularFont).fontSize(6.5).fillColor('#0F172A');
          let x = pageLeft;
          for (let i = 0; i < texts.length; i += 1) {
            const col = definition.columns[i];
            const width = columnWidths[i];
            doc.text(texts[i], x + cellPadX, currentY + cellPadY, {
              width: Math.max(8, width - cellPadX * 2),
              height: rowHeight - cellPadY * 2,
              align: col.align ?? 'left',
              ellipsis: true,
            });
            x += width;
          }

          doc
            .save()
            .strokeColor('#E2E8F0')
            .lineWidth(0.5)
            .moveTo(pageLeft, currentY + rowHeight)
            .lineTo(pageLeft + contentWidth, currentY + rowHeight)
            .stroke()
            .restore();

          currentY += rowHeight;
          totalRows += 1;
        }
      }

      if (currentY + 24 > pageBottom) {
        doc.addPage();
        currentY = doc.page.margins.top;
      }

      doc
        .font(boldFont)
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(`Tổng số dòng: ${totalRows}`, pageLeft, currentY + 8, {
          width: contentWidth,
          align: 'left',
        });

      doc.end();
      await streamDone;
      return totalRows;
    } catch (error) {
      writeStream.destroy(
        error instanceof Error ? error : new Error(String(error)),
      );
      await streamDone.catch(() => undefined);
      throw error;
    }
  }

  private drawDocumentHeader(
    doc: PDFKit.PDFDocument,
    definition: ReportDefinition,
    boldFont: string,
    regularFont: string,
    x: number,
    width: number,
  ): number {
    const startY = doc.page.margins.top;

    doc
      .font(boldFont)
      .fontSize(14)
      .fillColor('#0F172A')
      .text(definition.title, x, startY, { width, align: 'left' });

    doc
      .font(regularFont)
      .fontSize(8)
      .fillColor('#475569')
      .text(definition.subtitle, x, startY + 20, { width, align: 'left' });

    return startY + 38;
  }

  private drawTableHeader(
    doc: PDFKit.PDFDocument,
    definition: ReportDefinition,
    columnWidths: number[],
    boldFont: string,
    startX: number,
    startY: number,
    contentWidth: number,
    headerHeight: number,
    cellPadX: number,
  ): number {
    doc
      .save()
      .fillColor('#1E293B')
      .rect(startX, startY, contentWidth, headerHeight)
      .fill()
      .restore();

    doc.font(boldFont).fontSize(6.5).fillColor('#FFFFFF');

    let x = startX;
    for (let i = 0; i < definition.columns.length; i += 1) {
      const col = definition.columns[i];
      const width = columnWidths[i];
      doc.text(col.header, x + cellPadX, startY + 6, {
        width: Math.max(8, width - cellPadX * 2),
        align: col.align ?? 'left',
        ellipsis: true,
      });
      x += width;
    }

    return startY + headerHeight;
  }

  private formatCell(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }
    return String(value);
  }

  private detectUnicodeFontPair(): { regular: string; bold: string } | null {
    const envRegular = process.env.REPORT_PDF_FONT_REGULAR?.trim();
    const envBold = process.env.REPORT_PDF_FONT_BOLD?.trim();
    if (
      envRegular &&
      envBold &&
      fs.existsSync(envRegular) &&
      fs.existsSync(envBold)
    ) {
      return { regular: envRegular, bold: envBold };
    }

    for (const pair of FONT_CANDIDATES) {
      if (fs.existsSync(pair.regular) && fs.existsSync(pair.bold)) {
        return pair;
      }
    }

    return null;
  }
}
