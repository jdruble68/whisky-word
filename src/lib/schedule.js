export const PLAN_SCHEDULE = [
  { day: 1, reps: 3, slots: ['morning', 'midday', 'evening'] },
  { day: 2, reps: 3, slots: ['morning', 'midday', 'evening'] },
  { day: 3, reps: 2, slots: ['morning', 'evening'] },
  { day: 4, reps: 2, slots: ['morning', 'evening'] },
  { day: 5, reps: 1, slots: ['morning'] },
  { day: 6, reps: 1, slots: ['morning'] },
  { day: 7, reps: 1, slots: ['morning'] }
];

export const TOTAL_WEEK_REPS = PLAN_SCHEDULE.reduce((sum, item) => sum + item.reps, 0);

export function getScheduleForDay(day) {
  return PLAN_SCHEDULE.find((item) => item.day === Number(day)) || PLAN_SCHEDULE[0];
}

export function toFirstLetterHints(text) {
  if (!text) return '';
  return text.replace(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu, (word) => word[0]);
}
