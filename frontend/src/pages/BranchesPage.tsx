import { PlaceholderPage } from '../components';
import { getNavItemOrThrow } from '../routes/navigation';

export function BranchesPage() {
  return <PlaceholderPage item={getNavItemOrThrow('/branches')} />;
}
