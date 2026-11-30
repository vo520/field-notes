import { z } from 'astro/zod';

/**
 * 站内路径约束。
 *
 * 单纯 startsWith('/') 会放行协议相对 URL（//evil.com/x）与反斜杠写法（/\evil.com），
 * 浏览器会把它们解析成外站（new URL('//evil.com/x', site) === 'https://evil.com/x'），
 * 于是「站内导航」实际变成任意外部跳转。
 * 正则要求斜杠后不能再跟斜杠或反斜杠。
 */
export const SITE_PATH_RE = /^\/(?![/\\])/;
// URL 解析器会静默剥离路径里的 ASCII 控制字符："/\t//evil.com" 经 new URL 后变成
// "//evil.com"（外站）。站内路径里绝不该出现这些字符，单独拦一道。
export const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/**
 * 纯函数版站内路径判定，供客户端脚本（如 /site-index.json 的加载器）复用，
 * 避免各处重写 startsWith('/') 而漏掉协议相对 URL 与控制字符。
 */
export const isSitePath = (value: unknown): value is string =>
  typeof value === 'string' && SITE_PATH_RE.test(value) && !CONTROL_CHARS_RE.test(value);

/** 站内路径（必须是 / 开头，且不是协议相对 URL、不含控制字符） */
export const sitePath = () => z.string()
  .regex(SITE_PATH_RE, '必须是以 / 开头的站内路径（不能是 // 或 /\\ 开头的外站地址）')
  .refine((value) => !CONTROL_CHARS_RE.test(value), '站内路径不能包含控制字符');
