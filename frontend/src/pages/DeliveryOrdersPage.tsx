import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function DeliveryOrdersPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/delivery-orders')} />;
}
