/** 画廊详情缓存 + pToken 按需拉取（对应 EhViewer 的 SpiderQueen 流程） */

import { settings } from './store.js';
import { fetchPage } from './api.js';
import { parseGalleryDetail, parsePreviewSet, galleryDetailUrl, siteHost } from './parsers.js';

const cache = new Map(); // gid -> detail(+ previewMap/previewPerPage/groups)
const MAX_CACHE = 30;

export function getCachedGallery(gid) {
  return cache.get(Number(gid)) || null;
}

export function putCachedGallery(detail) {
  cache.set(Number(detail.gid), detail);
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return detail;
}

function indexDetail(d) {
  d.groups = new Map([[0, d.previews || []]]);
  d.previewMap = new Map((d.previews || []).map((t) => [t.pos, t]));
  d.previewPerPage = (d.previews || []).length;
  return d;
}

/**
 * 拉取并缓存画廊详情。force=true 强制刷新。
 */
export async function loadGallery(gid, token, { force = false } = {}) {
  gid = Number(gid);
  const existing = cache.get(gid);
  if (!force && existing && existing.token === token && existing.groups) return existing;
  const site = settings.site;
  const url = galleryDetailUrl(site, gid, token, 0, false);
  const html = await fetchPage(url, { referer: siteHost(site) + '/' });
  const d = parseGalleryDetail(html);
  d.gid = gid;
  d.token = token;
  d.site = site;
  d.loadedAt = Date.now();
  indexDetail(d);
  putCachedGallery(d);
  return d;
}

/**
 * 拉取详情页的第 groupIndex 组预览（?p=groupIndex），把其中的 pToken 并入缓存。
 */
export async function loadPreviewGroup(gid, token, groupIndex = 0) {
  gid = Number(gid);
  const d = cache.get(gid);
  const site = (d && d.site) || settings.site;
  const url = galleryDetailUrl(site, gid, token, groupIndex, false);
  const html = await fetchPage(url, { referer: siteHost(site) + '/' });
  const parsed = parsePreviewSet(html);
  if (d) {
    d.groups.set(groupIndex, parsed.previews);
    for (const t of parsed.previews) d.previewMap.set(t.pos, t);
    if (parsed.previewPages > 0) d.previewPages = parsed.previewPages;
    if (groupIndex === 0 && parsed.previews.length) d.previewPerPage = d.previewPerPage || parsed.previews.length;
    if (!d.previewPerPage && parsed.previews.length) {
      d.previewPerPage = Math.max(...parsed.previews.map((t) => t.pos)) + 1 > 0 ? parsed.previews.length : 0;
    }
  }
  return parsed;
}

/**
 * 取第 pageIndex 页（0 起）的 pToken / 预览条目；缓存没有就按需拉详情分页。
 * @returns {Promise<{pos:number,page:number,pToken:string,pageUrl:string}|null>}
 */
export async function tokenForPage(gid, token, pageIndex) {
  gid = Number(gid);
  const d = cache.get(gid);
  if (!d) return null;
  let tile = d.previewMap.get(pageIndex);
  if (tile) return tile;

  const totalGroups = Math.max(1, d.previewPages || 1);
  let per = d.previewPerPage || 0;
  let group = per > 0 ? Math.floor(pageIndex / per) : 0;

  for (let attempt = 0; attempt < 4; attempt++) {
    group = Math.max(0, Math.min(group, totalGroups - 1));
    if (d.groups.has(group)) {
      // 已拉过但仍未命中，说明这组没有该页
    } else {
      await loadPreviewGroup(gid, token, group);
    }
    tile = d.previewMap.get(pageIndex);
    if (tile) return tile;
    if (!per && d.previewPerPage > 0) {
      per = d.previewPerPage;
      group = Math.floor(pageIndex / per);
      continue;
    }
    // 该组里的最大页小于目标页 → 往下一组找；否则回退一组
    const tiles = d.groups.get(group) || [];
    const maxPos = tiles.length ? tiles[tiles.length - 1].pos : -1;
    if (maxPos >= 0 && maxPos < pageIndex) group += 1;
    else if (group > 0) group -= 1;
    else break;
    if (group < 0 || group >= totalGroups) break;
  }
  // 兜底：逐组扫描（最多 12 组）
  for (let g = 0; g < Math.min(totalGroups, 12); g++) {
    if (!d.groups.has(g)) {
      try { await loadPreviewGroup(gid, token, g); } catch (_) { continue; }
    }
    tile = d.previewMap.get(pageIndex);
    if (tile) return tile;
  }
  return null;
}
