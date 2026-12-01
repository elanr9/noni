// The old accounts form. Its place is taken by the guide; older links land there.
import { Redirect } from 'expo-router';

export default function AccountSetupRedirect() {
  return <Redirect href="/(creator)/setup/accounts" />;
}
