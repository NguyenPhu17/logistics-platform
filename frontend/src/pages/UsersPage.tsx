import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function UsersPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/users')} />;
}
