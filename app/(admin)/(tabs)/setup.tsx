import { Redirect } from 'expo-router';

/** The setup list lives on the first tab until it is done (ManagerSetup); old links to this route land there. */
export default function SetupRoute() {
  return <Redirect href="/(admin)/(tabs)" />;
}
