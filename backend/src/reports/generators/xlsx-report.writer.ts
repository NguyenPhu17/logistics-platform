import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import * as fs from 'fs';
import { ReportDefinition, ReportRow } from './report-dataset.types';

@Injectable()
export class XlsxReportWriter {
  async write(
    outputPath: string,
    definition: ReportDefinition,
    batches: AsyncIterable<ReportRow[]>,
  ): Promise<number> {
    const writeStream = fs.createWriteStream(outputPath);
    const streamClosed = new Promise<void>((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('close', resolve);
      writeStream.on('error', reject);
    });

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: writeStream,
      useStyles: true,
      useSharedStrings: false,
    });

    try {
      const worksheet = workbook.addWorksheet(definition.sheetName, {
        views: [{ state: 'frozen', ySplit: 4 }],
      });

      const lastColIndex = Math.max(1, definition.columns.length);

      worksheet.columns = definition.columns.map((column) => ({
        key: column.key,
        width: column.width,
      }));

      const titleRow = worksheet.addRow([definition.title]);
      titleRow.height = 26;
      titleRow.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
      titleRow.alignment = { vertical: 'middle', horizontal: 'left' };
      if (lastColIndex > 1) {
        worksheet.mergeCells(1, 1, 1, lastColIndex);
      }
      titleRow.commit();

      const subtitleRow = worksheet.addRow([definition.subtitle]);
      subtitleRow.height = 18;
      subtitleRow.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
      subtitleRow.alignment = { vertical: 'middle', horizontal: 'left' };
      if (lastColIndex > 1) {
        worksheet.mergeCells(2, 1, 2, lastColIndex);
      }
      subtitleRow.commit();

      const spacerRow = worksheet.addRow([]);
      spacerRow.height = 8;
      spacerRow.commit();

      const headerRow = worksheet.addRow(
        definition.columns.map((column) => column.header),
      );
      headerRow.height = 22;
      headerRow.eachCell((cell, colNumber) => {
        const col = definition.columns[colNumber - 1];
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1E293B' },
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: col?.align ?? 'left',
          wrapText: true,
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
      headerRow.commit();

      let totalRows = 0;

      for await (const batch of batches) {
        for (const record of batch) {
          totalRows += 1;
          const values = definition.columns.map((column) => {
            const val = record[column.key];
            if (val === undefined || val === null) {
              return '';
            }
            return val;
          });

          const row = worksheet.addRow(values);
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const col = definition.columns[colNumber - 1];
            cell.font = { size: 10, color: { argb: 'FF0F172A' } };
            cell.alignment = {
              vertical: 'middle',
              horizontal: col?.align ?? 'left',
            };
            if (totalRows % 2 === 0) {
              cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFF8FAFC' },
              };
            }
          });
          row.commit();
        }
      }

      const summaryRow = worksheet.addRow([`Tổng số dòng: ${totalRows}`]);
      summaryRow.height = 20;
      summaryRow.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
      summaryRow.alignment = { vertical: 'middle', horizontal: 'left' };
      if (lastColIndex > 1) {
        worksheet.mergeCells(summaryRow.number, 1, summaryRow.number, lastColIndex);
      }
      summaryRow.commit();

      worksheet.commit();
      await workbook.commit();
      await streamClosed;

      return totalRows;
    } catch (error) {
      writeStream.destroy(
        error instanceof Error ? error : new Error(String(error)),
      );
      await streamClosed.catch(() => undefined);
      throw error;
    }
  }
}
