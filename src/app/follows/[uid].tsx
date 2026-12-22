import { Redirect, useLocalSearchParams } from 'expo-router';

import { FollowsScreen } from '../../components/screens/FollowsScreen';

/** /follows/{uid}?tab=followers|following: one member's Followers or Following list. */
export default function FollowsRoute() {
  const { uid, tab } = useLocalSearchParams<{ uid: string; tab?: string }>();
  if (!uid) return <Redirect href="/profile" />;
  return <FollowsScreen key={uid} uid={uid} tab={tab === 'followers' ? 'followers' : 'following'} />;
}
