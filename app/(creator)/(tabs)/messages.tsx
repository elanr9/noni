import { CreatorInbox } from '../../../components/creator/v2/CreatorInbox';
import { NoCompanyYet } from '../../../components/marketplace/NoCompanyYet';
import { useAuth } from '../../../lib/auth';
import { useCompany } from '../../../lib/company-context';

/** Messages tab (creator): the team thread, manager DMs and channels. */
export default function CreatorMessagesScreen() {
  const { profile } = useAuth();
  const { noCampaign } = useCompany();
  if (profile && noCampaign) {
    return <NoCompanyYet />;
  }
  return <CreatorInbox />;
}
