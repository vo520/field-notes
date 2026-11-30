import { describe, expect, it } from 'vitest';

import {
  isFreshReadingPosition,
  readReadingPositions,
  READING_POSITIONS_KEY,
  READING_POSITIONS_TTL,
} from '../src/lib/reading-positions';

const storageWith = (value: string | null) => ({
  getItem: (key: string) => (key === READING_POSITIONS_KEY ? value : null),
});

describe('阅读位置的共享口径', () => {
  it('30 天内、比例合法的记录才算有效', () => {
    const now = Date.now();
    expect(isFreshReadingPosition({ ratio: 0.42, at: now })).toBe(true);
    // 边界留 1 秒余量，避免 Date.now() 在断言之间跨毫秒造成偶发失败
    expect(isFreshReadingPosition({ ratio: 0, at: now - READING_POSITIONS_TTL + 1000 })).toBe(true);
    expect(isFreshReadingPosition({ ratio: 1, at: now - READING_POSITIONS_TTL + 2000 })).toBe(true);
    expect(isFreshReadingPosition({ ratio: 0.42, at: now - READING_POSITIONS_TTL - 1000 })).toBe(false);
    expect(isFreshReadingPosition({ ratio: 0.42, at: now + 60_000 })).toBe(false);
  });

  it('损坏、越界或非对象的记录不算有效', () => {
    for (const value of [
      null, undefined, 0, 'x', [], {},
      { ratio: -0.1, at: Date.now() },
      { ratio: 1.1, at: Date.now() },
      { ratio: Number.NaN, at: Date.now() },
      { ratio: 0.5, at: Number.NaN },
      { ratio: '0.5', at: Date.now() },
    ]) {
      expect(isFreshReadingPosition(value), JSON.stringify(value)).toBe(false);
    }
  });

  it('存储里的非法 JSON 与错误形状按无记录处理', () => {
    expect(readReadingPositions(storageWith('not json'))).toEqual({});
    expect(readReadingPositions(storageWith('[]'))).toEqual({});
    expect(readReadingPositions(storageWith('null'))).toEqual({});
    expect(readReadingPositions(storageWith(null))).toEqual({});
  });

  it('原样返回结构完整的表，由调用方逐条判断新鲜度', () => {
    const data = {
      '/articles/fresh/': { ratio: 0.3, at: Date.now() },
      '/articles/expired/': { ratio: 0.9, at: Date.now() - READING_POSITIONS_TTL - 1 },
    };
    expect(readReadingPositions(storageWith(JSON.stringify(data)))).toEqual(data);
    expect(isFreshReadingPosition(data['/articles/fresh/'])).toBe(true);
    expect(isFreshReadingPosition(data['/articles/expired/'])).toBe(false);
  });
});
