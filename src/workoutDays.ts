export function localDayKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function workoutStreak(days: ReadonlySet<string>, today: Date) {
  const date = new Date(today);
  if (!days.has(localDayKey(date))) date.setDate(date.getDate() - 1);
  let streak = 0;
  while (days.has(localDayKey(date))) {
    streak += 1;
    date.setDate(date.getDate() - 1);
  }
  return streak;
}
