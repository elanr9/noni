import { BlocksLoader } from './Blocked';
import { CampaignSheet } from './CampaignSheet';
import { InviteSheet } from './InviteSheet';
import { NotificationsSheet } from './NotificationsSheet';
import { SwitchToast } from './SwitchToast';

/** Mount once inside CompanyProvider; the provider drives the first three, and the invite sheet checks for itself. */
export function CompanyOverlays() {
  return (
    <>
      <CampaignSheet />
      <NotificationsSheet />
      <SwitchToast />
      <InviteSheet />
      <BlocksLoader />
    </>
  );
}
