import { Redirect, useLocalSearchParams } from 'expo-router';

import { useAuth } from '../../components/providers/AuthProvider';
import { UserProfileScreen } from '../../components/screens/UserProfileScreen';

export default function UserRoute() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { user } = useAuth();
  // Your own name opens your own profile tab.
  if (!uid || uid === user?.uid) return <Redirect href="/profile" />;
  return <UserProfileScreen key={uid} uid={uid} />;
}
