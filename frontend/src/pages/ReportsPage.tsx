import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function ReportsPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/reports')} />;
}
