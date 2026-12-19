import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function InventoryPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/inventory')} />;
}
