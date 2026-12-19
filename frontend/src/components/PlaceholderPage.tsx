import { ArrowUpRight, CheckCircle2, Clock } from 'lucide-react';
import { env } from '../lib/env';
import type { NavItem } from '../types';

interface PlaceholderPageProps {
  item: NavItem;
}

export function PlaceholderPage({ item }: PlaceholderPageProps) {
  const Icon = item.icon;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">{item.title}</h2>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">{item.description}</p>
            </div>
          </div>

          <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sẽ triển khai ở {item.plannedTask}</span>
          </span>
        </div>

        <div className="mt-6 grid gap-6 border-t border-slate-100 pt-6 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Chức năng dự kiến
            </h3>
            <ul className="mt-3 space-y-2.5">
              {item.plannedFeatures.map((feature) => (
                <li key={feature} className="flex items-start gap-2.5 text-sm text-slate-700">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              API dự kiến tích hợp
            </h3>
            <ul className="mt-3 space-y-2">
              {item.endpoints.map((endpoint) => (
                <li
                  key={endpoint}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
                >
                  <span className="truncate">{endpoint}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-400">
              API Base URL: <span className="font-mono text-slate-500">{env.apiBaseUrl}</span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
