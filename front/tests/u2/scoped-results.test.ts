import { describe, expect, it } from 'vitest';
import { scopedResult } from '../../src/scoped-results';

describe('申込一覧の表示範囲', () => {
  it('取得済みの同じ公演の結果を表示する', () => {
    expect(scopedResult({ path: '/events/one', data: ['one'] }, '/events/one')).toEqual(['one']);
  });
  it('次の公演の取得が失敗しても前の公演の結果は表示しない', () => {
    expect(scopedResult({ path: '/events/one', data: ['one'] }, '/events/two')).toBeUndefined();
  });
  it('本人一覧から運営一覧へ本人の予約を引き継がない', () => {
    expect(scopedResult({ path: '/me/reservations', data: ['mine'] }, '/bands/b/events/e/reservations')).toBeUndefined();
  });
  it('取得前の状態を空の一覧と区別する', () => {
    expect(scopedResult(undefined, '/me/reservations')).toBeUndefined();
    expect(scopedResult({ path: '/me/reservations', data: [] }, '/me/reservations')).toEqual([]);
  });
});
