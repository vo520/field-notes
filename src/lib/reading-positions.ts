/**
 * 阅读位置的唯一读写口径。
 *
 * 同一份 localStorage 数据有两个消费方：文章页写入并提示「继续阅读」，
 * 列表卡片显示已读百分比。此前卡片端只看 ratio、不看时间戳，
 * 过期数月的位置仍会在卡片上显示「已读 80%」，与文章页的 30 天有效期自相矛盾。
 */
export const READING_POSITIONS_KEY = 'site-reading-positions';
export const READING_POSITIONS_TTL = 30 * 24 * 60 * 60 * 1000;

export interface ReadingPosition {
  ratio: number;
  at: number;
}

export type ReadingPositionMap = Record<string, ReadingPosition>;

const MIN_RATIO = 0;
const MAX_RATIO = 1;

/** 只有结构完整、比例合法且未过期的记录才算有效 */
export function isFreshReadingPosition(value: unknown): value is ReadingPosition {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<ReadingPosition>;
  if (typeof entry.at !== 'number' || !Number.isFinite(entry.at)) return false;
  if (typeof entry.ratio !== 'number' || !Number.isFinite(entry.ratio)) return false;
  if (entry.ratio < MIN_RATIO || entry.ratio > MAX_RATIO) return false;
  return Date.now() - entry.at >= 0 && Date.now() - entry.at <= READING_POSITIONS_TTL;
}

/** 读取位置表；存储不可用或结构损坏时按「无记录」处理，不让页面交互中断 */
export function readReadingPositions(
  storage?: Pick<Storage, 'getItem'>,
): ReadingPositionMap {
  const source = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
  if (!source) return {};
  try {
    const raw: unknown = JSON.parse(source.getItem(READING_POSITIONS_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as ReadingPositionMap;
  } catch {
    return {};
  }
}
