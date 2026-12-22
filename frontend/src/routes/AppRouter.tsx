import { Loader2 } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../components';
import { AppLayout } from '../layouts/AppLayout';

const BranchesPage = lazy(() =>
  import('../pages/BranchesPage').then((module) => ({ default: module.BranchesPage })),
);
const DashboardPage = lazy(() =>
  import('../pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
const DeliveryOrdersPage = lazy(() =>
  import('../pages/DeliveryOrdersPage').then((module) => ({
    default: module.DeliveryOrdersPage,
  })),
);
const InventoryPage = lazy(() =>
  import('../pages/InventoryPage').then((module) => ({ default: module.InventoryPage })),
);
const LoginPage = lazy(() =>
  import('../pages/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const NotFoundPage = lazy(() =>
  import('../pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
);
const ProductsPage = lazy(() =>
  import('../pages/ProductsPage').then((module) => ({ default: module.ProductsPage })),
);
const ReportsPage = lazy(() =>
  import('../pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const UsersPage = lazy(() =>
  import('../pages/UsersPage').then((module) => ({ default: module.UsersPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
      <Loader2 className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
      <span>Đang tải trang...</span>
    </div>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="delivery-orders" element={<DeliveryOrdersPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route
              path="branches"
              element={
                <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_MANAGER']}>
                  <BranchesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="reports"
              element={
                <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_MANAGER']}>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="users"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <UsersPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
