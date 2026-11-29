import { Redirect } from 'expo-router';

/** The setup list lives on Home until it is done. */
export default function SetupRoute() {
  return <Redirect href="/(creator)/(tabs)" />;
}
