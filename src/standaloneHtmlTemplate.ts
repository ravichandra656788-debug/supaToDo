export type Category = 'Work' | 'Personal' | 'Study';
export type Priority = 'Low' | 'Medium' | 'High';

export const ALLOWED_CATEGORIES: readonly Category[] = ['Work', 'Personal', 'Study'];
export const ALLOWED_PRIORITIES: readonly Priority[] = ['Low', 'Medium', 'High'];
export const MAX_TITLE_LENGTH = 200;
