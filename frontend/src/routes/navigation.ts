import {
  BarChart3,
  Boxes,
  Building2,
  LayoutDashboard,
  Package,
  Truck,
  Users,
} from 'lucide-react';
import type { NavItem } from '../types';

export const NAV_ITEMS: NavItem[] = [
  {
    path: '/',
    label: 'Tổng quan',
    title: 'Tổng quan vận hành',
    subtitle: 'Theo dõi nhanh tồn kho, cảnh báo lô hết hạn và tình hình giao hàng.',
    icon: LayoutDashboard,
    end: true,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
    plannedTask: 'Task 08 · Task 11',
    description:
      'Trang tổng quan hợp nhất chỉ số tồn kho theo chi nhánh, cảnh báo sắp hết hàng và tiến độ đơn giao hàng theo thời gian thực.',
    plannedFeatures: [
      'Thẻ chỉ số tổng tồn kho, lô sắp hết hạn và đơn đang giao',
      'Cập nhật trạng thái tức thời qua Socket.IO namespace /realtime',
      'Lối tắt nhanh tới các tác vụ nhập kho, tạo đơn và xuất báo cáo',
    ],
    endpoints: ['GET /api/v1/inventory/summary', 'GET /api/v1/delivery-orders'],
  },
  {
    path: '/inventory',
    label: 'Tồn kho & Lô hàng',
    title: 'Tồn kho & Lô hàng',
    subtitle: 'Quản lý lô hàng FEFO, nhập xuất điều chỉnh và sổ cái biến động tồn kho.',
    icon: Boxes,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
    plannedTask: 'Task 08',
    description:
      'Theo dõi tồn thực tế, tồn giữ chỗ và khả dụng theo chi nhánh × sản phẩm × lô hàng, kèm lịch sử sổ cái bất biến.',
    plannedFeatures: [
      'Tổng hợp tồn kho và cảnh báo dưới ngưỡng min_stock_threshold',
      'Quản lý danh sách lô hàng theo hạn sử dụng (FEFO)',
      'Thao tác nhập kho, xuất kho, điều chỉnh kiểm kê chống âm kho',
      'Tra cứu lịch sử nhập – xuất – hoàn – điều chỉnh (stock_movements)',
    ],
    endpoints: [
      'GET /api/v1/inventory/summary',
      'GET /api/v1/batches',
      'POST /api/v1/inventory/import',
      'POST /api/v1/inventory/export',
      'POST /api/v1/inventory/adjust',
      'GET /api/v1/inventory/movements',
    ],
  },
  {
    path: '/delivery-orders',
    label: 'Đơn giao hàng',
    title: 'Điều phối Đơn giao hàng',
    subtitle: 'Quản lý vòng đời đơn giao hàng theo State Machine và cập nhật real-time.',
    icon: Truck,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
    plannedTask: 'Task 11',
    description:
      'Tạo đơn giao hàng tự động phân bổ FEFO hoặc chọn lô chỉ định, gán nhân viên và theo dõi lịch sử chuyển trạng thái.',
    plannedFeatures: [
      'Danh sách & bộ lọc đơn theo chi nhánh, trạng thái, người phụ trách',
      'Tạo đơn mới giữ chỗ tồn kho (PENDING) và gán điều phối viên',
      'Chuyển trạng thái hợp lệ (PICKING, SHIPPING, DELIVERED, FAILED)',
      'Timeline lịch sử trạng thái và đồng bộ real-time qua Socket.IO',
    ],
    endpoints: [
      'GET /api/v1/delivery-orders',
      'POST /api/v1/delivery-orders',
      'PATCH /api/v1/delivery-orders/:id/assign',
      'PATCH /api/v1/delivery-orders/:id/status',
      'GET /api/v1/delivery-orders/:id/history',
    ],
  },
  {
    path: '/products',
    label: 'Sản phẩm',
    title: 'Danh mục Sản phẩm',
    subtitle: 'Quản lý SKU, đơn vị tính và ngưỡng cảnh báo tồn kho tối thiểu.',
    icon: Package,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
    plannedTask: 'Task 06',
    description:
      'Danh mục sản phẩm dùng chung toàn hệ thống, định danh duy nhất bằng mã SKU và kiểm soát trạng thái kích hoạt.',
    plannedFeatures: [
      'Tìm kiếm nhanh theo mã SKU hoặc tên sản phẩm có phân trang',
      'Thêm mới, cập nhật thông tin và ngưỡng cảnh báo tồn tối thiểu',
      'Ngừng kích hoạt sản phẩm không còn kinh doanh',
    ],
    endpoints: [
      'GET /api/v1/products',
      'POST /api/v1/products',
      'PATCH /api/v1/products/:id',
      'DELETE /api/v1/products/:id',
    ],
  },
  {
    path: '/branches',
    label: 'Chi nhánh',
    title: 'Quản lý Chi nhánh kho',
    subtitle: 'Quản trị mạng lưới kho hàng, mã chi nhánh và phạm vi dữ liệu.',
    icon: Building2,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
    plannedTask: 'Task 06',
    description:
      'Khai báo và theo dõi trạng thái hoạt động của từng chi nhánh kho, làm cơ sở phân quyền và cô lập dữ liệu tồn kho.',
    plannedFeatures: [
      'Danh sách chi nhánh kho kèm mã định danh, địa chỉ và liên hệ',
      'Tạo mới và cập nhật chi nhánh (quyền ADMIN)',
      'Bật / tắt trạng thái hoạt động của từng chi nhánh',
    ],
    endpoints: [
      'GET /api/v1/branches',
      'POST /api/v1/branches',
      'PATCH /api/v1/branches/:id',
    ],
  },
  {
    path: '/reports',
    label: 'Báo cáo',
    title: 'Báo cáo & Xuất dữ liệu',
    subtitle: 'Khởi tạo và tải báo cáo Excel / PDF xử lý nền qua RabbitMQ.',
    icon: BarChart3,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
    plannedTask: 'Task 13',
    description:
      'Gửi yêu cầu xuất báo cáo tồn kho, sổ cái, đơn giao hàng và lô sắp hết hạn không chặn luồng thao tác người dùng.',
    plannedFeatures: [
      'Chọn loại báo cáo, định dạng XLSX / PDF và bộ lọc chi nhánh, thời gian',
      'Theo dõi tiến trình job PENDING → PROCESSING → COMPLETED theo thời gian thực',
      'Tải xuống file báo cáo ngay khi hoàn tất',
    ],
    endpoints: [
      'POST /api/v1/reports',
      'GET /api/v1/reports',
      'GET /api/v1/reports/:id/download',
    ],
  },
  {
    path: '/users',
    label: 'Người dùng',
    title: 'Quản lý Người dùng',
    subtitle: 'Quản trị tài khoản nhân viên, vai trò (RBAC) và chi nhánh trực thuộc.',
    icon: Users,
    allowedRoles: ['ADMIN'],
    plannedTask: 'Task 05',
    description:
      'Khu vực dành cho ADMIN để tạo tài khoản, gán vai trò ADMIN / WAREHOUSE_MANAGER / DISPATCHER và khóa/mở khóa người dùng.',
    plannedFeatures: [
      'Lọc tài khoản theo chi nhánh, vai trò và trạng thái hoạt động',
      'Tạo mới tài khoản nhân viên và gán chi nhánh trực thuộc',
      'Cập nhật phân quyền hoặc khóa/mở khóa phiên đăng nhập',
    ],
    endpoints: [
      'GET /api/v1/users',
      'POST /api/v1/users',
      'PATCH /api/v1/users/:id',
    ],
  },
];

export function findNavItemByPath(pathname: string): NavItem | undefined {
  if (pathname === '/') {
    return NAV_ITEMS.find((item) => item.path === '/');
  }
  return NAV_ITEMS.find(
    (item) => item.path !== '/' && (pathname === item.path || pathname.startsWith(`${item.path}/`)),
  );
}

export function getNavItemOrThrow(pathname: string): NavItem {
  const item = findNavItemByPath(pathname);
  if (!item) {
    throw new Error(`Missing navigation metadata for path: ${pathname}`);
  }
  return item;
}
