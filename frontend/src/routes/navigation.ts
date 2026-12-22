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
  },
  {
    path: '/inventory',
    label: 'Tồn kho & Lô hàng',
    title: 'Tồn kho & Lô hàng',
    subtitle: 'Quản lý lô hàng FEFO, nhập xuất điều chỉnh và sổ cái biến động tồn kho.',
    icon: Boxes,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
  },
  {
    path: '/delivery-orders',
    label: 'Đơn giao hàng',
    title: 'Điều phối Đơn giao hàng',
    subtitle: 'Quản lý vòng đời đơn giao hàng theo State Machine và cập nhật real-time.',
    icon: Truck,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
  },
  {
    path: '/products',
    label: 'Sản phẩm',
    title: 'Danh mục Sản phẩm',
    subtitle: 'Quản lý SKU, đơn vị tính và ngưỡng cảnh báo tồn kho tối thiểu.',
    icon: Package,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER', 'DISPATCHER'],
  },
  {
    path: '/branches',
    label: 'Chi nhánh',
    title: 'Quản lý Chi nhánh kho',
    subtitle: 'Quản trị mạng lưới kho hàng, mã chi nhánh và phạm vi dữ liệu.',
    icon: Building2,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
  },
  {
    path: '/reports',
    label: 'Báo cáo',
    title: 'Báo cáo & Xuất dữ liệu',
    subtitle: 'Khởi tạo và tải báo cáo Excel / PDF xử lý nền qua RabbitMQ.',
    icon: BarChart3,
    allowedRoles: ['ADMIN', 'WAREHOUSE_MANAGER'],
  },
  {
    path: '/users',
    label: 'Người dùng',
    title: 'Quản lý Người dùng',
    subtitle: 'Quản trị tài khoản nhân viên, vai trò (RBAC) và chi nhánh trực thuộc.',
    icon: Users,
    allowedRoles: ['ADMIN'],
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
