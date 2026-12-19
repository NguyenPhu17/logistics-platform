import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function ProductsPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/products')} />;
}
