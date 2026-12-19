import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function DashboardPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/')} />;
}
