import { ArrowLeft, FileQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
        <FileQuestion className="h-7 w-7" aria-hidden="true" />
      </div>
      <p className="mt-5 text-sm font-semibold uppercase tracking-wider text-blue-600">404</p>
      <h2 className="mt-1 text-xl font-semibold text-slate-900">Không tìm thấy trang</h2>
      <p className="mt-2 text-sm text-slate-500">
        Đường dẫn bạn truy cập không tồn tại hoặc đã được thay đổi.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Quay về Tổng quan</span>
      </Link>
    </div>
  );
}
