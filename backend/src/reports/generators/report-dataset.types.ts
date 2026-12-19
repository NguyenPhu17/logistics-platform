export interface ReportColumn {
  key: string;
  header: string;
  width: number;
  pdfWeight: number;
  align?: 'left' | 'right' | 'center';
}

export interface ReportDefinition {
  title: string;
  subtitle: string;
  sheetName: string;
  columns: ReportColumn[];
}

export type ReportCellValue = string | number | boolean | null;
export type ReportRow = Record<string, ReportCellValue>;
