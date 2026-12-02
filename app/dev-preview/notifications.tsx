// Dev only: notification rows with sample data.
import { View } from 'react-native';

import { NotificationRowV2 } from '../../components/shared/NotificationsSheet';
import type { CompanyNotification } from '../../lib/companies-api';
import { color } from '../../theme/v2';

const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
const base = { companyId: 'c', companyName: 'Inkbound AI', companyLogoPath: null, deepLink: '', readAt: null } as const;
const ROWS: (CompanyNotification & { photo?: string })[] = [
  { ...base, id: '1', event: 'marketplace_signed', title: 'Elan Romo signed his agreement!', body: 'Starting December 5. Click here to view his profile', createdAt: ago(80), photo: 'https://picsum.photos/seed/elan/120/120' },
  { ...base, id: '2', event: 'marketplace_accepted', title: 'Inkbound AI accepted you!', body: 'Sign your agreement, time to start earning!', createdAt: ago(81) },
  { ...base, id: '3', event: 'milestone', title: 'Maya Reyes hit 250k views!', body: 'The recruiting timeline nobody tells you about', createdAt: ago(60 * 26), readAt: ago(10), photo: 'https://picsum.photos/seed/maya/120/120' },
  { ...base, id: '4', event: 'due_today', title: 'Post due today', body: 'How to write a coach email that gets answered', createdAt: ago(60 * 30), readAt: ago(10) },
  { ...base, id: '5', event: 'marketplace_application', title: 'Aaliyah James applied to Inkbound AI!', body: 'Click here to view the application', createdAt: ago(60 * 50), readAt: ago(10) },
];

export default function Preview() {
  return (
    <View style={{ flex: 1, backgroundColor: color.card, padding: 20, paddingTop: 60 }}>
      {ROWS.map((n) => (
        <NotificationRowV2 key={n.id} n={n} photo={n.photo ?? null} company={null} onPress={() => undefined} />
      ))}
    </View>
  );
}
