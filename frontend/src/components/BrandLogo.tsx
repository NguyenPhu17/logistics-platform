import { Layers } from 'lucide-react';

interface BrandLogoProps {
  collapsed?: boolean;
}

export function BrandLogo({ collapsed = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
        <Layers className="h-5 w-5" aria-hidden="true" />
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold tracking-tight text-white">LogiFlow</p>
          <p className="truncate text-[11px] text-slate-400">Kho vận đa chi nhánh</p>
        </div>
      )}
    </div>
  );
}
