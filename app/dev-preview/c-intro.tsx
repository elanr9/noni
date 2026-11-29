import { CreatorIntro } from '../../components/creator/v2/setup/CreatorIntro';

// Dev only: the welcome and how it works pages a new creator reads once.
export default function Preview() {
  return <CreatorIntro onDone={() => undefined} />;
}
