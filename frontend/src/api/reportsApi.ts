import axios from 'axios';
import type {
  ApiErrorResponse,
  CreateReportPayload,
  PaginatedResponse,
  QueryReportsParams,
  ReportJob,
} from '../types';
import { httpClient } from './httpClient';

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\r\n"]/g, '')
    .replace(/[/\\]/g, '_');
  return cleaned.length > 0 ? cleaned : 'report';
}

function parseContentDispositionFileName(headerValue: unknown): string | null {
  if (typeof headerValue !== 'string' || headerValue.trim().length === 0) {
    return null;
  }

  const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return sanitizeFileName(decodeURIComponent(utf8Match[1].trim()));
    } catch {
      return sanitizeFileName(utf8Match[1].trim());
    }
  }

  const asciiMatch = /filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i.exec(headerValue);
  const matched = asciiMatch?.[1] ?? asciiMatch?.[2];
  if (matched) {
    return sanitizeFileName(matched);
  }

  return null;
}

async function parseBlobErrorMessage(blob: Blob): Promise<string | null> {
  const contentType = blob.type.toLowerCase();
  if (
    contentType &&
    !contentType.includes('application/json') &&
    !contentType.includes('text/')
  ) {
    return null;
  }

  try {
    const text = (await blob.text()).trim();
    if (!text) {
      return null;
    }

    const parsed = JSON.parse(text) as Partial<ApiErrorResponse>;
    if (Array.isArray(parsed.message)) {
      const joined = parsed.message
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .join(' · ');
      if (joined) {
        return joined;
      }
    } else if (typeof parsed.message === 'string' && parsed.message.trim().length > 0) {
      return parsed.message.trim();
    }

    if (typeof parsed.error === 'string' && parsed.error.trim().length > 0) {
      return parsed.error.trim();
    }

    return null;
  } catch {
    return null;
  }
}

export const reportsApi = {
  async createReport(payload: CreateReportPayload): Promise<ReportJob> {
    const { data } = await httpClient.post<ReportJob>('/reports', payload);
    return data;
  },

  async getReports(params: QueryReportsParams = {}): Promise<PaginatedResponse<ReportJob>> {
    const cleanParams: Record<string, string | number> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.status) {
      cleanParams.status = params.status;
    }
    if (params.type) {
      cleanParams.type = params.type;
    }
    if (params.format) {
      cleanParams.format = params.format;
    }
    if (params.requestedBy) {
      cleanParams.requestedBy = params.requestedBy;
    }

    const { data } = await httpClient.get<PaginatedResponse<ReportJob>>('/reports', {
      params: cleanParams,
    });
    return data;
  },

  async getReportById(id: string): Promise<ReportJob> {
    const { data } = await httpClient.get<ReportJob>(`/reports/${id}`);
    return data;
  },

  async downloadReport(id: string, fallbackFileName?: string | null): Promise<string> {
    try {
      const response = await httpClient.get<Blob>(`/reports/${id}/download`, {
        responseType: 'blob',
      });

      const dispositionHeader =
        response.headers['content-disposition'] ?? response.headers['Content-Disposition'];
      const resolvedFileName =
        parseContentDispositionFileName(dispositionHeader) ??
        sanitizeFileName(fallbackFileName || `report-${id}`);

      const objectUrl = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = resolvedFileName;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      window.setTimeout(() => {
        window.URL.revokeObjectURL(objectUrl);
      }, 1000);

      return resolvedFileName;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
        const parsedMessage = await parseBlobErrorMessage(error.response.data);
        if (parsedMessage) {
          throw new Error(parsedMessage);
        }
      }
      throw error;
    }
  },
};
