import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { exportWorkoutHistory, getWorkoutDataUser } from '../workoutHistory';

export async function exportWorkoutHistoryFile(userId: string) {
  if (getWorkoutDataUser() !== userId) throw new Error('The signed-in account changed.');
  const data = await exportWorkoutHistory(userId);
  if (getWorkoutDataUser() !== userId) throw new Error('The signed-in account changed.');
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
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Workout export cannot be shared on this device.');
  }
  if (getWorkoutDataUser() !== userId) throw new Error('The signed-in account changed.');
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  try {
    await file.write(contents);
    if (getWorkoutDataUser() !== userId) throw new Error('The signed-in account changed.');
    await Sharing.shareAsync(file.uri, {
      dialogTitle: 'Export workout history',
      mimeType: 'application/json',
    });
  } finally {
    if (file.exists) file.delete();
  }
}
