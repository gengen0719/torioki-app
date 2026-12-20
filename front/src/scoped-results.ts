export interface ScopedResults<T> {
  path: string;
  data: T;
}

export function scopedResult<T>(result: ScopedResults<T> | undefined, path: string): T | undefined {
  return result?.path === path ? result.data : undefined;
}
