export interface ReportJobMessage {
  jobId: string;
}

export type ReportJobHandler = (message: ReportJobMessage) => Promise<void>;

export interface ConsumeReportJobsOptions {
  prefetch?: number;
}
