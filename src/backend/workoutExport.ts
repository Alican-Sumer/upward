import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { exportWorkoutHistory } from '../workoutHistory';

export async function exportWorkoutHistoryFile(userId: string) {
  const data = await exportWorkoutHistory(userId);
  const contents = JSON.stringify(data, null, 2);
  const date = new Date().toISOString().slice(0, 10);
  const fileName = `upward-workouts-${date}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([contents], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(contents);
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Workout export cannot be shared on this device.');
  }
  await Sharing.shareAsync(file.uri, {
    dialogTitle: 'Export workout history',
    mimeType: 'application/json',
  });
}
