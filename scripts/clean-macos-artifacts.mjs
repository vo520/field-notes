/**
 * 构建前清理 macOS 目录元数据文件。
 *
 * Astro 会把 public/ 原样拷贝到 dist/，Finder 自动生成的 .DS_Store
 * 会被一起复制进部署产物并发布到线上（暴露目录结构，且随每次本地浏览不断变动）。
 * .gitignore 只能挡住提交，挡不住构建复制，所以这里在 build 前主动清理。
 *
 * 用法：`node scripts/clean-macos-artifacts.mjs`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TARGET = path.resolve(ROOT, 'public');
const ARTIFACT_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

const removed = [];

const walk = (dir) => {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!ARTIFACT_NAMES.has(entry.name)) continue;
    try {
      fs.rmSync(full);
      removed.push(path.relative(ROOT, full));
    } catch {
      // 删不掉就跳过：不能因为一个元数据文件让整站构建失败
    }
  }
};

walk(TARGET);

if (removed.length > 0) {
  console.log(`[clean] 已清理 ${removed.length} 个系统元数据文件：${removed.join('、')}`);
}
