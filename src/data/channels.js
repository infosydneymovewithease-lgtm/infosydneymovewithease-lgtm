// 客户来源渠道 —— 唯一一份定义
//
// ⚠️ 2026-12-06 建。在这之前有【两套词】各写各的：
//
//   客户自助（MoveBooking 里的 URL 映射）      客服手填（NewOrder 的 SOURCES）
//     小红书落地页 / 小红书                ←→    小红书          （客户端分两个）
//     官网自助预约                        ←→    官网            （词不一样）
//     Google Business / FB / IG / 货车QR         无
//     无                                        转介绍 / 师傅内部介绍 / 商业合作 / 电话
//
//   现在没爆，是因为 549 单里 523 单都是客服手填「微信」。
//   一旦开始做访问统计（URL 带 ?source= 进来），立刻分裂成两行，
//   「本月小红书多少单」从第一天起就得写 source IN (...) 去凑 —— 数据进来就是脏的。
//
// ⚠️ 历史数据【不改】。归一化只发生在统计的时候（normalizeSource），
//    所以这个文件上线不会动任何一条已有订单。
//
// ⚠️ 标准名沿用历史里已经在用的那个，不另起炉灶：
//    「官网自助预约」已有 18 条，「官网」0 条 → 标准名用前者，零迁移。

export const CHANNELS = [
  { key: 'xiaohongshu', label: '小红书',          group: '内容获客',
    url: ['xiaohongshu', 'xiaohongshu_landing', 'xhs', 'red'],
    alias: ['小红书', '小红书落地页', '小红书 RED', 'RED', '红书'] },

  { key: 'wechat',      label: '微信',            group: '直接联系',
    url: ['wechat', 'weixin', 'wx'],
    alias: ['微信', '微信群', '朋友圈'] },

  { key: 'channels',    label: '视频号',          group: '内容获客',
    url: ['channels', 'shipinhao'],
    alias: ['视频号', '微信视频号'] },

  { key: 'douyin',      label: '抖音',            group: '内容获客',
    url: ['douyin'], alias: ['抖音'] },

  { key: 'tiktok',      label: 'TikTok',          group: '内容获客',
    url: ['tiktok'], alias: ['TikTok', 'tiktok'] },

  { key: 'gbp',         label: 'Google Business', group: '搜索',
    url: ['gbp', 'google', 'googlebusiness'],
    alias: ['Google Business', 'Google', '谷歌'] },

  { key: 'facebook',    label: 'Facebook',        group: '社交',
    url: ['facebook', 'fb'], alias: ['Facebook', 'FB'] },

  { key: 'instagram',   label: 'Instagram',       group: '社交',
    url: ['instagram', 'ig'], alias: ['Instagram', 'IG'] },

  { key: 'truck_qr',    label: '货车 QR 码',      group: '线下',
    url: ['truck_qr', 'truckqr'], alias: ['货车 QR 码', '货车QR码', '车身二维码'] },

  { key: 'website',     label: '官网自助预约',     group: '自助',
    url: ['website', 'web'],
    alias: ['官网自助预约', '官网', '网站'] },

  { key: 'referral',    label: '转介绍',          group: '口碑',
    url: ['referral'], alias: ['转介绍', '老客户介绍', '朋友介绍'] },

  { key: 'staff',       label: '师傅内部介绍',     group: '口碑',
    url: ['staff'], alias: ['师傅内部介绍', '内部介绍', '师傅介绍'] },

  { key: 'b2b',         label: '商业合作',        group: '企业',
    url: ['b2b', 'partner'], alias: ['商业合作', '企业客户预订', '企业'] },

  { key: 'phone',       label: '电话',            group: '直接联系',
    url: ['phone', 'tel'], alias: ['电话', '来电'] },

  { key: 'other',       label: '其他',            group: '其他',
    url: [], alias: ['其他', '未知'] },
]

/** 客服手填的按钮。顺序＝常用度，微信在最前 */
export const SOURCE_BUTTONS = [
  '微信', '小红书', '视频号', '官网自助预约', '转介绍',
  '师傅内部介绍', '商业合作', '电话', 'Google Business', '其他',
]

const byUrl = new Map()
const byAlias = new Map()
for (const c of CHANNELS) {
  for (const u of c.url) byUrl.set(u.toLowerCase(), c)
  for (const a of c.alias) byAlias.set(a.toLowerCase(), c)
  byAlias.set(c.label.toLowerCase(), c)
}

/** URL 上的 ?source=xxx → 标准渠道名。认不出的保留原文，不吞掉 */
export function sourceFromUrl(raw) {
  if (!raw) return null
  const c = byUrl.get(String(raw).trim().toLowerCase())
  return c ? c.label : `自定义: ${String(raw).trim().slice(0, 30)}`
}

/**
 * 任意历史值 → 标准渠道名。统计前都过这一道。
 * ⚠️ 认不出来的【原样返回】，不要塞进「其他」——
 *    那样会把客服手打的新词悄悄埋掉，等于永远发现不了词表该补了。
 */
export function normalizeSource(raw) {
  if (!raw) return '（没填）'
  const s = String(raw).trim()
  const c = byAlias.get(s.toLowerCase())
  if (c) return c.label
  const m = s.match(/^自定义[:：]\s*(.+)$/)
  if (m) {
    const inner = byUrl.get(m[1].trim().toLowerCase()) || byAlias.get(m[1].trim().toLowerCase())
    return inner ? inner.label : s
  }
  return s
}

/** 标准渠道名 → 大类（内容获客 / 搜索 / 口碑 …） */
export function groupOf(label) {
  const c = byAlias.get(String(label || '').trim().toLowerCase())
  return c ? c.group : '其他'
}

/** 一堆订单 → 按渠道聚合。统计页直接用这个 */
export function tallyBySource(rows, pick = o => o.source) {
  const m = new Map()
  for (const r of rows || []) {
    const k = normalizeSource(pick(r))
    const cur = m.get(k) || { label: k, group: groupOf(k), count: 0, amount: 0 }
    cur.count += 1
    cur.amount += Number(r.finalAmount ?? r.quote ?? 0) || 0
    m.set(k, cur)
  }
  return [...m.values()].sort((a, b) => b.count - a.count)
}
