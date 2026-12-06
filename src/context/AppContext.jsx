import { createContext, useContext, useState, useEffect, useRef } from 'react'
import { generateOrderId } from '../data/mockData'
import { supabase } from '../lib/supabase'
import { isLegalOrderTransition } from '../data/orderStatus'
import { isDepositPaid } from '../utils/orderHelpers'
import { sydneyToday } from '../utils/date'

const AppContext = createContext(null)

// 写库失败时的去重提示（避免短时间多次失败弹一堆 alert）
let _lastBgErrorAt = 0
function notifyBgError(opLabel, error) {
  console.error(`[Supabase] ${opLabel || 'write'} failed:`, error)
  const now = Date.now()
  if (now - _lastBgErrorAt < 3000) return  // 3 秒内只提示一次
  _lastBgErrorAt = now
  // Why alert 不是 toast：项目没装 toast 库，alert 至少能阻断让用户立刻看见
  // How: 关键操作（确认/派单/创单）已经走 async+throw 路径不会到这里；
  //      这里兜底的是 updateOrder/updateOrderStatus/updateStorageOrder 等次要写
  if (typeof window !== 'undefined' && window.alert) {
    window.alert(`⚠️ ${opLabel || '操作'}未保存到服务器\n${error?.message || '网络错误'}\n请刷新页面后重试`)
  }
}

// 后台写：UI 已乐观更新，DB 写失败时不静默 — 弹窗提示用户操作未持久化
function bg(queryBuilder, opLabel) {
  queryBuilder.then(({ error }) => {
    if (error) notifyBgError(opLabel, error)
  })
}

// Schema-known columns for orders table — strips extra form fields before insert/update
const ORDER_COLUMNS = new Set([
  'id','createdAt','status','serviceType','customerName','customerPhone','wechat',
  'date','startTime','endTime','fromAddress','toAddress','vehicle','quote',
  // 客服设定的"跟客户约定的实际到场/开工时间"（7/13 加列，区别于时段 startTime 和师傅计时 workStartedAt）
  'actualStartTime','actualEndTime',
  'finalAmount','paymentMethod','depositPaid','depositStatus','depositScreenshot',
  'deposit','distanceKm','remoteSurcharge','heavyItemFee','heavyFee','heavyItems','heavyDescription','stairFee','quoteNote',
  'requestedMaterials','items','notes','source','assignedTo','assignedWorkers',
  'dispatchedAt','confirmedAt','confirmChecks','csNote','createdBy','createdByName',
  'ikeaOrderNo','storeLocation','rubbishDisposal','riskItems','photos','hasVideo',
  'paymentStatus','collectedBy','completedAt',
  // 师傅端工作计时上云（6/2 加列）— 计时状态存订单行，靠 realtime 同步给同组师傅
  // workStatus: idle|running|paused|stopped；workStartedAt/EndedAt 是真实开工/收工时间
  // workStartedBy: 第一个按开始的师傅 id（并发提示用，7/13 加列）
  'workStatus','workStartedAt','workEndedAt','workAccumulatedSec','workRunStartedAt','workStartedBy',
  // 2026-12-02 转账凭证（数组，最后一条是当前的）。⚠️ 不在白名单里就写不进库
  'transferProof',
  // 核对备注（11-02）—— 和师傅写的 workerNote 分开两栏
  'reconcileNote',
  // 师傅补填实际收工时间的留痕（10/11 加列）—— 补的时间是回忆出来的不是打卡打出来的，
  // 对账时必须能分辨，否则下个月没人知道该不该信这个数
  'endFixReason','endFixNote','endFixBy','endFixAt','endFixHoursLate',
  'materials','materialsCost',
  'fragileItems','fragileDescription','fragileEstimatedFee',
  'customer_code','workerNote','orderNo',
  // 师傅交单时写入的费用明细 + 工时（5/7 加列，但白名单一直没收录，导致 completeOrder 走 pickOrder 后这些字段被过滤）
  'billedHours','overtimeFee','timeFee','returnFee','highwayFee','parkingFee',
  'suppliesFee','fuelFee','discountAmount','gst','hourlyRate',
  // 客服端编辑已完成订单的审计字段
  'editedAt','editedBy','editReason',
  // B2B 企业客户联动（5/18 加）— isB2BOrder 标记企业月结单跳过定金，b2bCompanyId 关联 b2bCustomers
  'isB2BOrder','b2bCompanyId','b2bCompanyName',
])

// 运营配置的空壳。四张配置表的 RPC（list_config）读不到时用它兜底。
const EMPTY_CONFIG = {
  channelAccounts: [],
  shiftConfigs:    [],
  breakWindows:    [],
  staffSchedules:  [],
}

const STORAGE_COLUMNS = new Set([
  'id','status','customerName','customerPhone','wechat','moveInDate','moveOutDate',
  'actualMoveOutDate','boxes','furniture','items','location','deposit','depositStatus',
  'depositScreenshot','paymentStatus','notes','requestedMaterials','photos','hasVideo',
  'assignedTo','assignedWorkers','dispatchedAt','confirmedAt','confirmChecks','csNote',
  'workerStatus','arrivedAt','movingFee','completedAt','createdAt',
  // 2026-12-01 中途取走几件的变更记录。⚠️ 不在白名单里就写不进库
  'quantityChanges',
  // 取件信息 — 占用同一时段容量池，slot 函数会读这几列
  'vehicle','date','startTime','endTime','fromAddress','deliveryAddress',
  'needsPickup','needsReturn','source','createdBy','createdByName',
  'weeklyFee','totalFee','weeks','orderNo',
  // 师傅交单时写入的运输部分账单（结构和 orders 表完全对齐）
  'billedHours','timeFee','returnFee','stairFee','overtimeFee','heavyFee','heavyItems',
  'highwayFee','parkingFee','suppliesFee','fuelFee','discountAmount','gst',
  'hourlyRate','finalAmount','paymentMethod','workerNote',
  // 客服端「编辑账单」审计字段
  'editedAt','editedBy','editReason',
  // B2B 企业客户联动（5/18 加）
  'isB2BOrder','b2bCompanyId','b2bCompanyName',
])

function pickOrder(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => ORDER_COLUMNS.has(k)))
}

function pickStorage(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => STORAGE_COLUMNS.has(k)))
}

// 企业客户表列白名单（7/13 迁库）
const B2B_COLUMNS = new Set([
  'id','companyName','contactName','phone','wechat','address','abn','level',
  'paymentMode','monthlyOrders','specialPricing','pricing','status','notes','createdAt',
])
function pickB2B(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => B2B_COLUMNS.has(k)))
}

export function AppProvider({ children }) {
  const [loading, setLoading] = useState(true)
  // ⚠️ 2026-11-20。经理在国内打开后台，一边是永远转圈的「加载中...」，
  //    一边是每日对账显示「这一天没有订单」—— 而库里那天明明有 4 单已完成。
  //    两个症状是同一个根：
  //      ① Promise.all 六个请求【一个超时都没有】，supabase-js 本身也不带默认超时。
  //         有一个卡住不回，setLoading(false) 永远执行不到 → 一直转圈。
  //      ② supabase-js 失败时【不抛异常】，返回 {data:null, error}。
  //         data 是 null 就跳过 setOrders，catch 也不触发 ——
  //         结果是空白后台，和「今天真的没单」长得一模一样，没有任何提示。
  //    对客服来说最危险的就是②：她会以为单子丢了，可能去重建。
  //    所以：订单/寄存/员工这三样是命根子，取不到就【明说取不到】，不许装没有。
  const [loadError, setLoadError] = useState(null)
  const [dataAt, setDataAt] = useState(Date.now())   // 数据拉到的时刻，页面上显示新鲜度用
  const [reloadKey, setReloadKey] = useState(0)

  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('user')
    return saved ? JSON.parse(saved) : null
  })

  // Supabase-backed state — starts empty, populated on mount
  // 运营配置（2026-10-11 第 3 步）。四张配置表一次 RPC 取回。
  // 迁移没跑时保持这个空壳 —— 读不到配置不能让整个后台白屏。
  const [config, setConfig] = useState(EMPTY_CONFIG)
  const [orders, setOrders] = useState([])
  const [storageOrders, setStorageOrders] = useState([])
  const [staff, setStaff] = useState([])
  const [staffRates, setStaffRates] = useState([])   // 2026-10-11 工资费率（带生效日期）

  // localStorage-backed state (Phase 2 will migrate these)
  // 企业客户改由数据库做单一数据源（7/13 迁库）；空数组起步，mount 时从 DB 加载
  const [b2bCustomers, setB2bCustomers] = useState([])

  const [secondhandItems, setSecondhandItems] = useState(() => {
    const saved = localStorage.getItem('secondhandItems')
    return saved ? JSON.parse(saved) : []
  })

  const [secondhandLeads, setSecondhandLeads] = useState(() => {
    const saved = localStorage.getItem('secondhandLeads')
    return saved ? JSON.parse(saved) : []
  })

  const [secondhandListings, setSecondhandListings] = useState(() => {
    const saved = localStorage.getItem('secondhandListings')
    return saved ? JSON.parse(saved) : []
  })

  const [appSettings, setAppSettings] = useState(() => {
    const saved = localStorage.getItem('appSettings')
    return saved ? JSON.parse(saved) : {
      companyName: '迁喜搬家 / Move With Ease',
      phone: '', email: '', abn: '', address: '', website: '',
    }
  })

  // Per-order timer state — localStorage key 形如 timerState_<orderId>
  // Why: 旧版用单个全局 timerState key，会让订单 A 的"已结束"状态污染到订单 B
  // How to apply: 师傅端进 WorkPage 时只读对应 orderId 的 timer，离开时清掉对应 key
  function getTimerState(orderId) {
    if (!orderId) return null
    try {
      const raw = localStorage.getItem(`timerState_${orderId}`)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }
  function setTimerState(orderId, state) {
    if (!orderId) return
    if (state) localStorage.setItem(`timerState_${orderId}`, JSON.stringify(state))
    else localStorage.removeItem(`timerState_${orderId}`)
  }
  function clearAllTimerStates() {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith('timerState_')) keys.push(k)
    }
    keys.forEach(k => localStorage.removeItem(k))
  }

  // One-time cleanup of old localStorage order/staff data (v3 → v4 → v5)
  // v5: clean up old global timerState key (now per-order)
  useEffect(() => {
    if (localStorage.getItem('appVersion') !== 'v5') {
      localStorage.removeItem('orders')
      localStorage.removeItem('storageOrders')
      localStorage.removeItem('staff')
      localStorage.removeItem('timerState')  // 旧的全局 key，已被 per-order 替换
      localStorage.setItem('appVersion', 'v5')
    }
  }, [])

  // ── 切回这个标签页时重新拉一次（2026-12-01）────────────
  // ⚠️ 这一段必须放在【组件体】里，不能放进下面那个挂载 useEffect 内部。
  //    我第一次就插错了位置 —— useRef/useEffect 套在另一个 useEffect 里，
  //    React 直接抛 #321（Invalid hook call），寄存详情页整页白屏。
  //    构建不报错，无头测试也没抓到（那个页面要登录，测试只测到了跳转登录页）。
  // ⚠️ 老板 11/27 开着对账页，到 11/28 还显示「缺结束」，而库里 18:06 就写进去了。
  //    根因：orders 只在 App 挂载时拉一次，之后全靠 realtime 推。
  //    而 realtime 有一道保护 —— 超过 1MB 的消息会被砍成空壳，我们直接丢掉
  //    （11/10 寄存拍照那个坑）。丢掉就意味着这次更新页面收不到。
  //
  //    数据一直是对的，错的是屏幕。但这比数据错更麻烦 ——
  //    他会按旧数字点「确认当日收入」，那是要写进 daily_close 的。
  //
  // ⚠️ 节流 30 秒。老板标签页开十几个，来回切很频繁，
  //    每切一次都查一遍库没必要。
  const 上次拉 = useRef(0)
  async function reloadOrders({ force = false } = {}) {
    if (!force && Date.now() - 上次拉.current < 30000) return
    上次拉.current = Date.now()
    try {
      const [o1, o2] = await Promise.all([
        supabase.from('orders').select('*').order('created_at', { ascending: false }),
        supabase.from('storage_orders').select('*').order('created_at', { ascending: false }),
      ])
      if (o1.data) setOrders(o1.data)
      if (o2.data) setStorageOrders(o2.data)
      setDataAt(Date.now())
    } catch (e) {
      console.warn('[刷新] 没拉到：', e.message)   // 静默失败 —— 切个标签页不该弹错误
    }
  }

  useEffect(() => {
    const 回来了 = () => { if (document.visibilityState === 'visible') reloadOrders() }
    window.addEventListener('focus', 回来了)
    document.addEventListener('visibilitychange', 回来了)
    return () => {
      window.removeEventListener('focus', 回来了)
      document.removeEventListener('visibilitychange', 回来了)
    }
  }, [])


  // Fetch all Supabase data on mount + subscribe to realtime changes
  useEffect(() => {
    async function init() {
      setLoading(true)
      setLoadError(null)
      // 超时兜底：到点就当这一项失败，让 Promise.all 能继续往下走。
      // 20 秒是给国内网络留的余量 —— 小洁那边正常也要三五秒。
      const 超时秒 = 20
      const 限时 = (p, 名) => Promise.race([
        p,
        new Promise(r => setTimeout(
          () => r({ data: null, error: { message: `${名}：${超时秒} 秒没回应` } }), 超时秒 * 1000)),
      ])
      try {
        const [ordersRes, storageRes, staffRes, ratesRes, b2bRes, configRes] = await Promise.all([
          限时(supabase.from('orders').select('*').order('created_at', { ascending: false }), '订单'),
          限时(supabase.from('storage_orders').select('*').order('created_at', { ascending: false }), '寄存订单'),
          // S1-D: staff 表已锁，必须通过 list_staff RPC 读取（不含密码）
          限时(supabase.rpc('list_staff'), '员工'),
          限时(supabase.rpc('list_staff_rates'), '工资费率'),   // 2026-10-11 费率入库；迁移未跑时会报错，下面容错
          限时(supabase.from('b2b_customers').select('*').order('created_at', { ascending: false }), '企业客户'),
          限时(supabase.rpc('list_config'), '运营配置'),        // 2026-10-11 第 3 步四张配置表；同样容错
        ])

        // ⚠️ 这三样取不到就是【打不开后台】，不是「今天没单」。
        //    必须拦在这里报出来 —— 让人看见「连不上」，而不是看见一个空后台。
        const 没取到 = [
          !ordersRes?.data  && (ordersRes?.error?.message  || '订单读取失败'),
          !storageRes?.data && (storageRes?.error?.message || '寄存订单读取失败'),
          !staffRes?.data   && (staffRes?.error?.message   || '员工读取失败'),
        ].filter(Boolean)
        if (没取到.length > 0) {
          console.error('[Supabase] 初始加载失败：', 没取到)
          setLoadError(没取到)
          return                      // finally 里照样 setLoading(false)，走错误页
        }

        setOrders(ordersRes.data)
        setStorageOrders(storageRes.data)
        setStaff(staffRes.data)
        setDataAt(Date.now())
        // 费率：迁移还没跑时 RPC 不存在，这里静默失败 —— 工资计算会回退到代码里的旧名单
        if (ratesRes?.data) setStaffRates(ratesRes.data)
        else if (ratesRes?.error) console.warn('[staff_rate] 读取失败，工资回退旧逻辑：', ratesRes.error.message)

        // 运营配置（账号/班次/休息窗口/排班）：迁移未跑时 RPC 不存在，
        // 静默回退到 EMPTY_CONFIG —— 页面显示「配置未初始化」，不崩。
        if (configRes?.data) setConfig({ ...EMPTY_CONFIG, ...configRes.data })
        else if (configRes?.error) console.warn('[config] 读取失败，运营配置为空：', configRes.error.message)

        // 企业客户：DB 为准。DB 空且没报错时，一次性把本地 localStorage 里现有客户搬上云
        // （不丢老板已录入的合作客户）。
        // 8/6：去掉 MOCK 兜底。7/13 上线时第一个打开的浏览器 localStorage 是空的，
        // 兜底把两家示例公司写进了生产库，真名单从此再也迁不上来（分支只在表空时跑）。
        // 现在 localStorage 也没有就保持空，宁可让老板手动录，也不往生产库塞假数据。
        if (b2bRes.data && b2bRes.data.length > 0) {
          setB2bCustomers(b2bRes.data)
        } else if (!b2bRes.error) {
          const localRaw = localStorage.getItem('b2bCustomers')
          const seed = localRaw ? JSON.parse(localRaw) : []
          if (Array.isArray(seed) && seed.length > 0) {
            const { data: inserted } = await supabase.from('b2b_customers')
              .insert(seed.map(pickB2B)).select()
            setB2bCustomers(inserted || seed)
          }
        }
      } catch (err) {
        // ⚠️ 2026-11-20 本地实测补的：网络直接不通时 supabase-js 是【抛异常】，
        //    不是返回 {data:null}。只在上面那条路上设 loadError 的话，
        //    断网这种最常见的情况反而漏到这里 —— 照样是个空后台。
        console.error('[Supabase] Failed to load initial data', err)
        setLoadError([err?.message || String(err)])
      } finally {
        setLoading(false)
      }
    }
    init()

    // ⚠️ realtime 推回来的记录【可能是残缺的】。
    //    Supabase 对单条 realtime 消息有大小上限（默认 1MB），
    //    超了就把记录内容砍掉，只给一个壳。
    //    2026-11-10 寄存拍照就栽在这儿：照片以 base64 存进行里，
    //    三张就上兆 → 推回来的 n 没有 photos → 整行一换，
    //    界面上刚拍的照片 1~2 秒后自己消失。
    //    「后来又照了一张留下了」也对得上 —— 那次的行刚好没超限。
    //
    //    两道防护：
    //      ① 壳包直接丢掉（没有 id 就不是一条能用的记录）
    //      ② 用【合并】不用整行替换 —— 残缺的字段至少不会把本地的好数据抹掉
    const merge = (x, n) => ({ ...x, ...n })
    const usable = n => !!(n && n.id)

    const channel = supabase.channel('app-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, ({ eventType, new: n, old: o }) => {
        if (!usable(n) && eventType !== 'DELETE') return   // 壳包，丢掉
        if (eventType === 'INSERT') setOrders(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev])
        else if (eventType === 'UPDATE') setOrders(prev => prev.map(x => {
          if (x.id !== n.id) return x
          // 并发防护 7/13：已完成/已取消是终态，不被迟到的旧事件顶回进行中等非终态，
          // 保证同组师傅看到的最终状态一致（满足需求④）
          const TERMINAL = ['已完成', '已取消']
          if (TERMINAL.includes(x.status) && !TERMINAL.includes(n.status)) return x
          return merge(x, n)
        }))
        else if (eventType === 'DELETE') setOrders(prev => prev.filter(x => x.id !== o.id))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'storage_orders' }, ({ eventType, new: n, old: o }) => {
        if (!usable(n) && eventType !== 'DELETE') return   // 壳包，丢掉
        if (eventType === 'INSERT') setStorageOrders(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev])
        else if (eventType === 'UPDATE') setStorageOrders(prev => prev.map(x => x.id === n.id ? merge(x, n) : x))
        else if (eventType === 'DELETE') setStorageOrders(prev => prev.filter(x => x.id !== o.id))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'b2b_customers' }, ({ eventType, new: n, old: o }) => {
        if (!usable(n) && eventType !== 'DELETE') return   // 壳包，丢掉
        if (eventType === 'INSERT') setB2bCustomers(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev])
        else if (eventType === 'UPDATE') setB2bCustomers(prev => prev.map(x => x.id === n.id ? merge(x, n) : x))
        else if (eventType === 'DELETE') setB2bCustomers(prev => prev.filter(x => x.id !== o.id))
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
    // reloadKey：错误页上点「重新加载」时重跑一遍（不刷新整页，省得她重新登录）
  }, [reloadKey])

  // Persist user session and localStorage-backed state
  useEffect(() => {
    if (user) localStorage.setItem('user', JSON.stringify(user))
    else localStorage.removeItem('user')
  }, [user])

  // 企业客户不再持久化到 localStorage（DB 为单一数据源）。
  // 特意保留旧 localStorage 值不动，供 init() 首次迁库读取，迁完即弃用。
  useEffect(() => { localStorage.setItem('secondhandItems', JSON.stringify(secondhandItems)) }, [secondhandItems])
  useEffect(() => { localStorage.setItem('secondhandLeads', JSON.stringify(secondhandLeads)) }, [secondhandLeads])
  useEffect(() => { localStorage.setItem('secondhandListings', JSON.stringify(secondhandListings)) }, [secondhandListings])
  useEffect(() => { localStorage.setItem('appSettings', JSON.stringify(appSettings)) }, [appSettings])

  const worker = user?.role === 'worker' ? user : null
  const workers = staff.filter(s => s.role === 'worker')

  // S1-D: 登录走 RPC，不再让前端能直接 SELECT staff 表
  // RPC 用 SECURITY DEFINER 在数据库内部验证密码 + 返回不含密码字段的用户对象
  async function login(username, password) {
    // 老板 10-20：手机上登不上 —— iPhone 自动把首字母大写，打出来是 Phill。
    // 账号匹配区分大小写，所以怎么试都不对，而电脑上永远复现不了。
    // 两道兜底：去掉首尾空格（粘贴和自动填充常带）；
    //          原样登不上就再用小写试一次（全公司账号本来都是小写）。
    // ⚠️ 只放宽【账号】，密码一个字符都不动。
    const tries = [...new Set([String(username || '').trim(),
                               String(username || '').trim().toLowerCase()])]
    let data = null, error = null
    for (const u of tries) {
      const r = await supabase.rpc('login_staff', { p_username: u, p_password: password })
      if (r.error) { error = r.error; break }
      if (r.data) { data = r.data; break }
    }
    if (error) {
      console.error('[Supabase] login_staff failed:', error)
      return false
    }
    if (!data) return false  // 用户名或密码错误，RPC 返回 null
    setUser(data)
    if (data.role !== 'worker') {
      const today = sydneyToday()
      const key = `clockin_${data.id}_${today}`
      if (!localStorage.getItem(key)) localStorage.setItem(key, new Date().toISOString())
    }
    return data
  }

  function logout() {
    setUser(null)
    localStorage.removeItem('user')
    clearAllTimerStates()  // 切账号时清掉所有 per-order timer，避免下个登录用户继承
  }

  // 师傅确认派单 — async + throw 版，调用方必须 try/catch
  // Why: 之前 fire-and-forget 让师傅误以为确认成功，DB 实际没写
  async function confirmOrder(orderId) {
    const updates = { status: '师傅已确认', confirmedAt: new Date().toISOString() }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))
    const { error } = await supabase.from('orders').update(pickOrder(updates)).eq('id', orderId)
    if (error) {
      console.error('[Supabase] confirmOrder failed:', error)
      throw new Error(error.message || '确认失败，请刷新重试')
    }
  }

  // async + throw 版：调用方必须 await + try/catch，失败能给用户明确反馈
  // 师傅交单 = 终态权威写入：不管几个师傅、同一单被按开始/暂停/结束多少次，
  // 谁提交一次就必须落库。
  // 【历史坑】旧版用「进 FormPage 时锁的 version」当乐观锁闸门（.eq('version', 旧值)）。
  // 但 orders 有 bump_version 触发器，师傅自己的备注自动保存 / 计时写入都会把 version +1，
  // 导致提交时旧 version 对不上 → 匹配 0 行 → 状态和费用一个字都没写进去 → 还停「进行中」，
  // 要交两次才成（师傅越多越容易中招）。现去掉该闸门。
  // 【并发闸门 7/13】提交闸门从「≠已取消」收紧为「status 不在 已完成/已取消」：
  //   多师傅时，师傅 A 交完 → status 已完成；师傅 B 再交，闸门匹配 0 行 → 不覆盖 A 的账单，
  //   明确提示「已由他人提交」。旧版只拦已取消，B 会把 A 的账单盖掉且读回仍是已完成 → 静默覆盖。
  // 不会让「单人交两次」复发：单人第一次提交时 status 还是「进行中」，闸门放行。
  // 用 .select() 返回的行数判定是否真的写入（0 行 = 被闸门拦下），取代原来的额外读回。
  async function completeOrder(orderId, result) {
    const updates = { status: '已完成', ...result }
    const snapshot = orders.find(o => o.id === orderId)  // 失败时回滚用
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))

    const { data, error } = await supabase
      .from('orders')
      .update(pickOrder(updates))
      .eq('id', orderId)
      .neq('status', '已完成')   // 已完成不覆盖（防第二个师傅盖掉第一个的账单）
      .neq('status', '已取消')   // 客服已取消不覆盖
      .select('id')
    if (error) {
      console.error('[Supabase] completeOrder failed:', error)
      if (snapshot) setOrders(prev => prev.map(o => o.id === orderId ? snapshot : o))
      throw new Error(error.message || '提交失败，请重试')
    }

    // 匹配 0 行 = 被闸门拦下（单已是 已完成 或 已取消）。拉最新真实行同步本地（不回滚成旧的进行中，
    // 要反映真实终态：若别人已交完，本地就该显示那份已完成账单），再明确报错。
    if (!data || data.length === 0) {
      const { data: cur } = await supabase.from('orders').select('*').eq('id', orderId).single()
      if (cur) setOrders(prev => prev.map(o => o.id === orderId ? cur : o))
      throw new Error(cur?.status === '已取消'
        ? '此单已被客服取消，无法交单，请刷新页面'
        : '此单已由其他师傅提交完成，无需重复提交')
    }
  }

  // 【并发闸门 7/13】师傅开始计时 — 条件原子写，保证一个订单只有一个开始时间。
  // 只有「还没人开始（workStartedAt IS NULL）且未完成/未取消」才抢到第一个开始并置为进行中。
  // 抢不到（0 行）= 已有人开始 → 拉最新行同步本地，师傅直接加入已在跑的计时（不另起一个开始时间）。
  // 返回 { alreadyStarted } 供 UI 决定是否提示。
  async function startWork(orderId) {
    const now = new Date().toISOString()
    const patch = {
      workStatus: 'running',
      workStartedAt: now,
      workAccumulatedSec: 0,
      workRunStartedAt: now,
      workEndedAt: null,
      workStartedBy: user?.id || null,
      status: '进行中',
    }
    const { data, error } = await supabase
      .from('orders')
      .update(pickOrder(patch))
      .eq('id', orderId)
      .is('workStartedAt', null)   // 只有还没人开始才写
      .neq('status', '已完成')
      .neq('status', '已取消')
      .select('*')
    if (error) {
      console.error('[Supabase] startWork failed:', error)
      throw new Error(error.message || '开始失败，请重试')
    }
    if (data && data.length > 0) {
      // 抢到第一个开始 —— 用返回行更新本地
      setOrders(prev => prev.map(o => o.id === orderId ? data[0] : o))
      return { alreadyStarted: false }
    }
    // 已有人开始（或已完成/已取消）→ 拉最新行同步本地，加入已在跑的计时
    const { data: cur } = await supabase.from('orders').select('*').eq('id', orderId).single()
    if (cur) setOrders(prev => prev.map(o => o.id === orderId ? cur : o))
    return { alreadyStarted: true, status: cur?.status, startedBy: cur?.workStartedBy }
  }

  // 寄存订单师傅交单：状态进入「寄存中」（不是「已完成」—— 寄存中是物品仍在库的状态）
  //
  // ⚠️ 2026-11-17 加 paymentStatus: '已付'。老板定的规矩：
  //    钱是【先收】的，师傅到现场确认客人的寄存时长和金额，当场收齐 ——
  //    运输费 + 寄存费 − 已收定金，没有例外。
  //    所以「东西进仓」这一刻，钱就已经收了。
  //
  //    在这之前付款状态要另外有人手动去点，结果就是没人点：
  //    Ying Gao（M27815）、Chen（M27834）两单东西早在库里，
  //    状态还挂着「仅付定金」。一件已经发生的事，却靠人记得去标记一下。
  //
  //    老板选了【自动标】而不是【让师傅填实收金额】——
  //    代价是万一师傅真没收到，这个信号就丢了。他知道并接受。
  async function completeStorageOrder(orderId, result, expectedVersion) {
    const updates = {
      status: '寄存中', workerStatus: 'done', completedAt: new Date().toISOString(),
      paymentStatus: '已付',
      ...result,
    }
    setStorageOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))
    let query = supabase.from('storage_orders').update(pickStorage(updates)).eq('id', orderId)
    if (typeof expectedVersion === 'number') {
      query = query.eq('version', expectedVersion)
    }
    const { error, count } = await query.select('*', { count: 'exact', head: true })
    if (typeof expectedVersion === 'number' && count === 0 && !error) {
      throw new Error('寄存订单已被他人修改，请刷新页面后重新提交')
    }
    if (error) {
      console.error('[Supabase] completeStorageOrder failed:', error)
      throw new Error(error.message || '提交失败,请重试')
    }
  }

  function getMyOrders() {
    return orders.filter(o =>
      o.assignedTo === user?.id ||
      (Array.isArray(o.assignedWorkers) && o.assignedWorkers.includes(user?.id))
    )
  }

  function getMyStorageOrders() {
    return storageOrders.filter(o =>
      o.assignedTo === user?.id ||
      (Array.isArray(o.assignedWorkers) && o.assignedWorkers.includes(user?.id))
    )
  }

  // 创建订单 — async + throw 版
  // Why: 创单失败必须让用户知道，不能假装成功（之前 IkeaBooking 静默失败一周）
  async function createOrder(orderData) {
    const newOrder = {
      ...orderData,
      id: generateOrderId(),
      createdAt: new Date().toISOString(),
      createdBy: user?.id || 'unknown',
      createdByName: user?.name || '未知',
      status: orderData.status || '待确认',
      assignedTo: null,
      assignedWorkers: [],
    }
    setOrders(prev => [newOrder, ...prev])
    const { data, error } = await supabase.from('orders').insert(pickOrder(newOrder)).select().single()
    if (error) {
      console.error('[Supabase] createOrder failed:', error)
      // 回滚乐观更新，避免本地 state 留个数据库没有的"幽灵单"
      setOrders(prev => prev.filter(o => o.id !== newOrder.id))
      throw new Error(error.message || '创建订单失败，请重试')
    }
    // 用返回行替换本地乐观行 —— 带上触发器生成的 orderNo
    if (data) setOrders(prev => prev.map(o => o.id === newOrder.id ? data : o))
    return data || newOrder
  }

  // Atomic slot-checked order creation via Supabase RPC.
  // Throws with a user-readable message if the slot is full or on network error.
  async function createOrderWithSlotCheck(orderData) {
    const payload = pickOrder({
      ...orderData,
      // normalise stairsFee (JS name) → stairFee (DB column)
      stairFee:      orderData.stairFee ?? orderData.stairsFee ?? 0,
      createdAt:     new Date().toISOString(),
      createdBy:     user?.id || 'customer',
      createdByName: user?.name || '客户自助',
      status:        orderData.status || '待确认',
      assignedTo:    null,
      assignedWorkers: [],
    })

    const { data, error } = await supabase.rpc('create_order_with_slot_check', {
      p_order: payload,
    })

    if (error) throw new Error('网络错误，请稍后重试')
    if (!data?.success) {
      throw new Error(
        data?.error === 'slot_full' ? '该时段已满，请选择其他时段或联系客服'
        : data?.error === 'day_full' ? '该日期预约已满，请选择其他日期或联系客服'
        : data?.error || '提交失败，请重试'
      )
    }

    // Generate customer archive code and save to DB (fire-and-forget)
    const customerCode = 'C' + Math.floor(100000 + Math.random() * 900000)
    bg(supabase.from('orders').update({ customer_code: customerCode }).eq('id', data.order_id), '客户编码生成')

    // 取回触发器生成的 orderNo（RPC 内部已 INSERT，号已生成）
    let assignedOrderNo
    try {
      const { data: row } = await supabase.from('orders').select('*').eq('id', data.order_id).single()
      assignedOrderNo = row?.orderNo
    } catch { /* 取不到不影响下单，realtime 会补 */ }

    // Build local order object with the server-generated ID
    const newOrder = { ...payload, id: data.order_id, customer_code: customerCode, orderNo: assignedOrderNo }
    // Guard against realtime duplicate (subscription will also fire INSERT)
    setOrders(prev => prev.some(x => x.id === newOrder.id) ? prev : [newOrder, ...prev])
    return newOrder
  }

  function updateOrder(orderId, updates) {
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))
    bg(supabase.from('orders').update(pickOrder(updates)).eq('id', orderId), '更新订单')
  }

  // 师傅端工作计时上云 — 把计时状态写到订单行，靠 realtime 同步给同组所有师傅
  // Why: 旧版计时只存本地 localStorage，导致①同组师傅各跑各的不同步 ②重登录/清缓存丢失
  // How: 只在按钮（开始/暂停/继续/结束）时调用，不是每秒写；写失败 bg() 会弹窗提示
  // 师傅补填「实际收工时间」—— 把挂着没结束的单结掉，并留下补填痕迹。
  // 为什么写订单不写人：多人单三个人各填一个时间会打架，谁先补谁说了算。
  // 为什么要 await + throw：这是在修钱的数据，静默失败等于没修。
  async function finishWorkWithCorrection(orderId, { endedAt, reason, note }) {
    const order = orders.find(o => o.id === orderId)
    if (!order) throw new Error('订单不存在，请刷新重试')
    const startMs = new Date(order.workStartedAt).getTime()
    const endMs   = new Date(endedAt).getTime()
    const patch = {
      workStatus:         'stopped',
      workEndedAt:        new Date(endMs).toISOString(),
      workAccumulatedSec: Math.max(0, Math.round((endMs - startMs) / 1000)),
      workRunStartedAt:   null,
      endFixReason:       reason,
      endFixNote:         note || null,
      endFixBy:           user?.id || null,
      endFixAt:           new Date().toISOString(),
      endFixHoursLate:    Math.round(((Date.now() - startMs) / 3600000) * 10) / 10,
    }
    const { error } = await supabase.from('orders').update(pickOrder(patch)).eq('id', orderId)
    if (error) {
      console.error('[Supabase] finishWorkWithCorrection failed:', error)
      throw new Error(error.message || '补填失败，请重试')
    }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...patch } : o))
  }

  // ── 每日对账（2026-10-12 第 4 步）────────────────────────
  // 全部走数据库函数，不在前端直接 UPDATE orders。
  // 白名单和留痕都在 SQL 里，前端有 bug 也绕不过去。

  async function reconcileOrder(orderId, workDate, changes, reason) {
    const { data, error } = await supabase.rpc('reconcile_order', {
      p_order_id: orderId, p_work_date: workDate,
      p_changes: changes, p_reason: reason || null, p_changed_by: user?.id || null,
    })
    if (error) throw new Error(error.message || '补录失败，请重试')
    if (data?.order) setOrders(prev => prev.map(o => o.id === orderId ? data.order : o))
    return data
  }

  async function undoReconcile(logId) {
    const { data, error } = await supabase.rpc('undo_reconcile', {
      p_log_id: logId, p_undone_by: user?.id || null,
    })
    if (error) throw new Error(error.message || '撤销失败，请重试')
    const { data: row } = await supabase.from('orders').select('*').eq('id', data?.order_id || '').maybeSingle()
    if (row) setOrders(prev => prev.map(o => o.id === row.id ? row : o))
    return data
  }

  async function closeDay(workDate, note) {
    const { data, error } = await supabase.rpc('close_day', {
      p_work_date: workDate, p_by: user?.id || null, p_note: note || null,
    })
    if (error) throw new Error(error.message || '确认失败，请重试')
    return data
  }

  async function reopenDay(workDate) {
    const { error } = await supabase.rpc('reopen_day', { p_work_date: workDate })
    if (error) throw new Error(error.message || '撤销确认失败，请重试')
  }

  // 「我和师傅对过这一单了」—— 必须人勾，系统推断不出来
  async function markReconciled(orderId, workDate, note) {
    const { error } = await supabase.rpc('mark_reconciled', {
      p_order_id: orderId, p_work_date: workDate, p_by: user?.id || null, p_note: note || null,
    })
    if (error) throw new Error(error.message || '标记失败，请重试')
  }

  async function markAllReconciled(workDate) {
    const { data, error } = await supabase.rpc('mark_all_reconciled', {
      p_work_date: workDate, p_by: user?.id || null,
    })
    if (error) throw new Error(error.message || '批量核对失败，请重试')
    return data
  }

  async function unmarkReconciled(orderId) {
    const { error } = await supabase.rpc('unmark_reconciled', { p_order_id: orderId })
    if (error) throw new Error(error.message || '取消失败，请重试')
  }

  async function getReconcile(workDate) {
    const { data, error } = await supabase.rpc('get_reconcile', { p_work_date: workDate })
    if (error) { console.warn('[reconcile] 读取失败：', error.message); return { close: null, logs: [], checked: [] } }
    return { close: data?.close || null, logs: data?.logs || [], checked: data?.checked || [] }
  }

  // ── 客服工作台（2026-10-12 第 5 步）──────────────────────
  // 全是新表，前端直连。和对账不一样：那边改的是钱，必须走白名单 RPC；
  // 这边是客服填自己的日报，填错了改回来就是，不需要那层防护。

  async function getWorkday(workDate) {
    const { data, error } = await supabase.rpc('get_workday', { p_work_date: workDate })
    if (error) {
      console.warn('[workday] 读取失败：', error.message)
      return { logs: [], breaks: [], inquiries: [], posts: [], error: error.message }
    }
    return { logs: data?.logs || [], breaks: data?.breaks || [], inquiries: data?.inquiries || [], posts: data?.posts || [] }
  }

  async function upsertWorkLog(workDate, patch) {
    const row = { work_date: workDate, staff_id: user?.id, ...patch }
    const { error } = await supabase.from('daily_work_log').upsert(row, { onConflict: 'work_date,staff_id' })
    if (error) throw new Error(error.message || '保存失败，请重试')
  }

  async function startBreak(workDate, slotIndex) {
    const row = { work_date: workDate, staff_id: user?.id, slot_index: slotIndex,
                  started_at: new Date().toISOString() }
    const { error } = await supabase.from('break_record').upsert(row, { onConflict: 'work_date,staff_id,slot_index' })
    if (error) throw new Error(error.message || '开始休息失败，请重试')
  }

  async function endBreak(workDate, slotIndex, durationMin) {
    const { data: cur } = await supabase.from('break_record').select('*')
      .eq('work_date', workDate).eq('staff_id', user?.id).eq('slot_index', slotIndex).maybeSingle()
    if (!cur?.started_at) throw new Error('没有找到这一段的开始记录')
    const mins = Math.max(0, Math.round((Date.now() - new Date(cur.started_at).getTime()) / 60000))
    const { error } = await supabase.from('break_record')
      .update({ ended_at: new Date().toISOString(), minutes: mins, overtime: mins > (durationMin || 60) })
      .eq('id', cur.id)
    if (error) throw new Error(error.message || '结束休息失败，请重试')
  }

  // 走 RPC 而不是直接 upsert —— 函数里会记首次填写时间和修改次数，
  // 这两个是判断「有没有糊弄」的痕迹（老板 10-12 提的）
  async function saveInquiry(logDate, accountId, count) {
    const { error } = await supabase.rpc('save_inquiry', {
      p_log_date: logDate, p_account_id: accountId,
      p_count: Number(count) || 0, p_by: user?.id || null,
    })
    if (error) throw new Error(error.message || '登记失败，请重试')
  }

  async function getPolicyText() {
    const { data } = await supabase.from('policy_text').select('*')
    return Object.fromEntries((data || []).map(r => [r.key, r.content]))
  }

  // 老板 10-13：经理核对发现虚假错报要有出口。
  // 原因必填的校验在数据库函数里，不在这儿 —— 前端有 bug 也绕不过去。
  // 管理员补录留痕。老板 10-24 选的方案③：
  //   「我的日报」默认只能填今天，补填的正路是【退回重填】。
  //   但 10/23 卡死了：小洁没提交（退不了）、经理没打卡也没提交（也退不了），
  //   而经理又不能退自己的 —— 三条路全堵。
  //   所以只给 admin 开一个自由选日期的口子，每次必须写原因并写进 audit_log。
  //   ⚠️ 口子只开给老板一个人 —— 客服那边的「当下填写」一点没松。
  async function logBackfill(workDate, reason) {
    const { error } = await supabase.from('audit_log').insert({
      staff_id: user?.id || null,
      action: 'admin_backfill',
      target_type: 'daily_work_log',
      target_id: String(workDate),
      detail: { reason: String(reason || '').trim(), by_role: user?.role || null },
    })
    // 留痕失败不该挡住补录本身，但要让人看见
    if (error) throw new Error('留痕失败，没有进行补录：' + (error.message || '未知错误'))
  }

  async function returnWorkLog(workDate, staffId, reason) {
    const { error } = await supabase.rpc('return_work_log', {
      p_work_date: workDate, p_staff_id: staffId, p_by: user?.id || null, p_reason: reason })
    if (error) throw new Error(error.message || '退回失败，请重试')
  }

  // ── 内容排期（2026-10-14 第 7 步）────────────────────────
  // 老板要的：整月计划好每个号每天发几条，经理按格子生产，客服照着发。
  // 格子自动生成，一条内容可挂多个格子（朋友圈 7 条全是复用）。

  async function getContentRange(from, to) {
    const { data, error } = await supabase.rpc('get_content_range', { p_from: from, p_to: to })
    // ⚠️ 读失败【不能静默】。2026-10-20 经理值班时这里失败了，页面显示
    //    「这一周还没有格子」，而服务器上 15 个格子一个没少 ——
    //    等于拿一句假话引导她去点「生成本周格子」。
    //    返回空没错，错在没人知道这个空是「真没有」还是「没读到」。
    if (error) {
      console.warn('[content] 读取失败：', error.message)
      return { slots: [], items: [], rules: [], error: error.message }
    }
    return { slots: data?.slots || [], items: data?.items || [], rules: data?.rules || [] }
  }

  // ── 排班（2026-10-16）──────────────────────────────────
  // 老板：「我和经理可以对这个表格休息人员进行调整」
  async function getRoster(from, to) {
    const { data, error } = await supabase.rpc('get_roster', { p_from: from, p_to: to })
    if (error) { console.warn('[roster] 读取失败：', error.message); return { roster: [], holidays: [] } }
    return { roster: data?.roster || [], holidays: data?.holidays || [] }
  }

  async function generateRoster(from, to) {
    const { data, error } = await supabase.rpc('generate_roster', { p_from: from, p_to: to })
    if (error) throw new Error(error.message || '生成排班失败')
    return data
  }

  async function setRoster(date, staffId, shift, note) {
    const { data, error } = await supabase.rpc('set_roster', {
      p_date: date, p_staff_id: staffId, p_shift: shift, p_by: user?.id || null, p_note: note || null })
    if (error) throw new Error(error.message || '改排班失败')
    return data
  }

  async function listHolidays(from, to) {
    const { data, error } = await supabase.rpc('list_holidays', { p_from: from, p_to: to })
    if (error) { console.warn('[holiday] 读取失败：', error.message); return [] }
    return data || []
  }

  async function listContentPrompts() {
    const { data, error } = await supabase.rpc('list_content_prompts')
    if (error) { console.warn('[content] 提示词读取失败：', error.message); return [] }
    return data || []
  }

  async function generateWeekSlots(monday) {
    const { data, error } = await supabase.rpc('generate_week_slots', { p_monday: monday })
    if (error) throw new Error(error.message || '生成本周格子失败')
    return data
  }

  async function autolinkWeek(monday) {
    const { data, error } = await supabase.rpc('autolink_week', { p_monday: monday })
    if (error) throw new Error(error.message || '自动关联失败')
    return data
  }

  async function saveContentItem(id, patch) {
    if (id) {
      const { error } = await supabase.from('content_item')
        .update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
      if (error) throw new Error(error.message || '保存失败')
      return id
    }
    const { data, error } = await supabase.from('content_item')
      .insert({ ...patch, created_by: user?.id }).select('id').single()
    if (error) throw new Error(error.message || '新建失败')
    return data.id
  }

  // 删掉一条内容。老板 10-20：「我对这个文案不满意可以删除这个文案吗」
  // ⚠️ 安全的前提是两件事已经成立，别在别处改坏：
  //   ① content_slot.item_id 是 ON DELETE SET NULL —— 挂着它的格子会自动变回空，
  //      不会留下指向空内容的坏引用
  //   ② content_post 存的是【标题快照】，没有外键指向 content_item ——
  //      所以删内容不会伤到已发布的历史记录
  async function deleteContentItem(id) {
    const { error } = await supabase.from('content_item').delete().eq('id', id)
    if (error) throw new Error(error.message || '删除失败，请重试')
  }

  // 每周清掉已经发过的视频文件。老板 10-20：
  //   「下一周开始，另一个周一的时候，把前面的视频自动删除」
  //
  // 背景：图片压缩后一张 300KB，一年才 720MB；视频一条 10–30MB，
  //       一年 2GB —— 免费额度 1GB，爆的是视频不是图片。
  //
  // ⚠️ 只删【文件】，不删内容记录 —— 标题、正文、封面图、发布时间全留着。
  //    当初要求视频必须上传，理由是「微信群里的视频会过期」，
  //    那是【发布之前】的留底。发完之后这个理由就不成立了。
  //
  // ⚠️ 三道闸：① 这条内容挂的所有格子都在本周一之前
  //            ② 其中至少有一个真的发出去了
  //            ③ 没发过、没排过的一概不碰（那种删了就真没了）
  async function cleanupPostedVideos(beforeMonday) {
    const { data: slots } = await supabase.from('content_slot')
      .select('slot_date,item_id,posted_at,skipped_at').not('item_id', 'is', null)
    if (!slots?.length) return { files: 0, items: 0 }

    const byItem = new Map()
    for (const s of slots) {
      if (!byItem.has(s.item_id)) byItem.set(s.item_id, [])
      byItem.get(s.item_id).push(s)
    }
    const ids = [...byItem.entries()]
      .filter(([, ss]) => ss.every(x => x.slot_date < beforeMonday) && ss.some(x => x.posted_at))
      .map(([id]) => id)
    if (!ids.length) return { files: 0, items: 0 }

    const { data: items } = await supabase.from('content_item')
      .select('id,kind,materials,note').eq('kind', 'video').in('id', ids)
    const MARK = '/storage/v1/object/public/'
    const paths = []
    const touched = []
    for (const it of items || []) {
      const mats = Array.isArray(it.materials) ? it.materials : []
      if (!mats.length) continue
      for (const m of mats) {
        const u = String(m?.url || '')
        const i = u.indexOf(MARK)
        if (i < 0) continue                                  // base64 退路存的，没有文件可删
        const rest = u.slice(i + MARK.length).split('?')[0]   // bucket/path
        const slash = rest.indexOf('/')
        if (slash > 0) paths.push({ bucket: rest.slice(0, slash), path: rest.slice(slash + 1) })
      }
      touched.push(it)
    }
    if (!touched.length) return { files: 0, items: 0 }

    const byBucket = {}
    for (const p of paths) (byBucket[p.bucket] ||= []).push(p.path)
    let removed = 0
    for (const [bucket, list] of Object.entries(byBucket)) {
      const { error } = await supabase.storage.from(bucket).remove(list)
      if (error) { console.warn('[清理视频] 删文件失败：', error.message); return { files: 0, items: 0, error: error.message } }
      removed += list.length
    }
    for (const it of touched) {
      await supabase.from('content_item').update({
        materials: [],
        note: [it.note, `视频文件已按周清理（${beforeMonday} 之前已发布）`].filter(Boolean).join(' · '),
      }).eq('id', it.id)
    }
    return { files: removed, items: touched.length }
  }

  async function updateSlot(id, patch) {
    const { error } = await supabase.from('content_slot').update(patch).eq('id', id)
    if (error) throw new Error(error.message || '保存失败')
  }

  // 朋友圈同一条早晚各发一次。老板 10-21：「同一条内容就行」
  // ⚠️ 第二次【不】再写 content_post —— 那张表是内容维度不是点击维度，
  //    同一条记两遍，周月汇总的发布量会凭空翻倍。
  async function markSlotPosted2(slotId) {
    const { error } = await supabase.rpc('mark_slot_posted_2', {
      p_slot_id: slotId, p_by: user?.id || null })
    if (error) throw new Error(error.message || '标记失败，请重试')
  }

  // 发错了撤销。老板 10-20：「小红书发好了但是朋友圈是按错了」
  // ⚠️ 必须同时撤两处 —— 只清格子不删发布记录的话，
  //    日报和周月汇总里会一直多一条，而且永远对不上。
  //    这个在数据库函数里保证（unmark_slot_posted）。
  async function unmarkSlotPosted(slotId) {
    const { error } = await supabase.rpc('unmark_slot_posted', {
      p_slot_id: slotId, p_by: user?.id || null })
    if (error) throw new Error(error.message || '撤销失败，请重试')
  }

  // 一个动作写两处（content_slot + content_post），在数据库函数里保证 ——
  // 发完再去日报手填一遍，忙的时候一定漏一边，然后数字对不上，然后没人信这张表
  async function markSlotPosted(slotId, proofUrl, proofShots) {
    const { error } = await supabase.rpc('mark_slot_posted', {
      p_slot_id: slotId, p_by: user?.id || null,
      p_proof_url: proofUrl || null, p_proof_shots: proofShots || null })
    if (error) throw new Error(error.message || '标记失败')
  }

  async function skipSlot(slotId, reason) {
    const { error } = await supabase.rpc('skip_slot', { p_slot_id: slotId, p_reason: reason })
    if (error) throw new Error(error.message || '跳过失败')
  }

  // 我有哪几天的日报被退回了还没改 —— 只开这几天给客服编辑，
  // 不给自由翻页（那等于开了补填口子）
  async function pendingReturns(since) {
    const { data, error } = await supabase.rpc('pending_returns', {
      p_staff_id: user?.id || null, p_since: since })
    if (error) { console.warn('[worklog] 待处理退回读取失败：', error.message); return [] }
    return data || []
  }

  // 哪几天还没经理确认 / 还没日结 —— 经理早上一进来就该看见
  async function openDays(from, to) {
    const { data, error } = await supabase.rpc('open_days', { p_from: from, p_to: to })
    if (error) { console.warn('[worklog] 未闭环日期读取失败：', error.message); return [] }
    return data || []
  }

  async function listWorkLogReturns(from, to) {
    const { data, error } = await supabase.rpc('list_work_log_returns', { p_from: from, p_to: to })
    if (error) { console.warn('[worklog] 退回记录读取失败：', error.message); return [] }
    return data || []
  }

  async function confirmTeamDay(workDate, note) {
    const { error } = await supabase.rpc('confirm_team_day', {
      p_work_date: workDate, p_by: user?.id || null, p_note: note || null })
    if (error) throw new Error(error.message || '确认失败，请重试')
  }

  async function getTeamConfirm(workDate) {
    const { data } = await supabase.from('team_day_confirm').select('*').eq('work_date', workDate).maybeSingle()
    return data || null
  }

  async function channelUsage(id) {
    const { data } = await supabase.rpc('channel_account_usage', { p_id: id })
    return data || { inquiries: 0, people: 0, posts: 0 }
  }

  async function deleteChannelAccount(id, force = false) {
    const { error } = await supabase.rpc('delete_channel_account', { p_id: id, p_force: force })
    if (error) throw new Error(error.message || '删除失败，请重试')
    const { data } = await supabase.rpc('list_config')
    if (data) setConfig({ ...EMPTY_CONFIG, ...data })
  }

  async function addChannelAccount({ id, platform, name, positioning, status }) {
    const { error } = await supabase.rpc('add_channel_account', {
      p_id: id, p_platform: platform, p_name: name,
      p_positioning: positioning || null, p_status: status || 'planned' })
    if (error) throw new Error(error.message || '新增失败，请重试')
    const { data } = await supabase.rpc('list_config')
    if (data) setConfig({ ...EMPTY_CONFIG, ...data })
  }

  async function addPost(postDate, { accountId, kind, title }) {
    const { error } = await supabase.from('content_post').insert({
      post_date: postDate, account_id: accountId, kind, title, posted_by: user?.id })
    if (error) throw new Error(error.message || '添加失败，请重试')
  }

  async function deletePost(id) {
    const { error } = await supabase.from('content_post').delete().eq('id', id)
    if (error) throw new Error(error.message || '删除失败，请重试')
  }

  async function getInquiryWeek(from, to) {
    const { data, error } = await supabase.rpc('get_inquiry_week', { p_from: from, p_to: to })
    if (error) { console.warn('[inquiry week] 读取失败：', error.message); return [] }
    return data || []
  }

  // ── 周月汇总（2026-10-12 第 6 步）────────────────────────
  // 按时间窗口拉一段数据。不做成数据库视图 ——
  // 周/月/上周/上月每个窗口都要一套，改口径时两边都得改。

  async function getPeriodData(from, to) {
    const [logs, breaks, inq, posts, closes, confirms, checks, fixes, visits] = await Promise.all([
      supabase.from('daily_work_log').select('*').gte('work_date', from).lte('work_date', to),
      supabase.from('break_record').select('*').gte('work_date', from).lte('work_date', to),
      supabase.from('platform_inquiry').select('*').gte('log_date', from).lte('log_date', to),
      supabase.from('content_post').select('*').gte('post_date', from).lte('post_date', to),
      supabase.from('daily_close').select('*').gte('work_date', from).lte('work_date', to),
      // 下面三张是【管理工作】的痕迹。老板 10-12：
      // 「经理会监管核对…但我们这个表格应该可以让她的工作量体现出来」
      supabase.from('team_day_confirm').select('*').gte('work_date', from).lte('work_date', to),
      supabase.from('order_reconciled').select('*').gte('work_date', from).lte('work_date', to),
      supabase.from('reconcile_log').select('*').gte('work_date', from).lte('work_date', to),
      // 老板 2026-12-06：官网访问统计。见 utils/visitLog.js 和 SQL 54
      // ⚠️ 这张表【可能还不存在】（SQL 没跑的时候）—— 查不到就当空的，
      //    绝不能因为它让整份周月汇总打不开。
      supabase.from('site_visit').select('*').gte('visit_date', from).lte('visit_date', to),
    ])
    return {
      logs: logs.data || [], breaks: breaks.data || [],
      inquiries: inq.data || [], posts: posts.data || [], closes: closes.data || [],
      confirms: confirms.data || [], checks: checks.data || [], fixes: fixes.data || [],
      visits: visits?.data || [],
    }
  }

  async function getSummaryNote(period) {
    const { data } = await supabase.from('summary_note').select('*').eq('period', period).maybeSingle()
    return data || null
  }

  async function saveSummaryNote(period, content) {
    const { error } = await supabase.from('summary_note').upsert(
      { period, content, updated_by: user?.id, updated_at: new Date().toISOString() },
      { onConflict: 'period' })
    if (error) throw new Error(error.message || '保存失败，请重试')
  }

  // ── 运营配置的修改（2026-10-11 第 3 步）─────────────────────
  // 只开放两个真会动的：开新账号、改排班。
  // 班次和休息窗口改的频率极低（一年两次换季），先只读，要改跑 SQL。

  async function updateChannelAccount(id, patch) {
    const { error } = await supabase.from('channel_account').update(patch).eq('id', id)
    if (error) throw new Error(error.message || '保存失败，请重试')
    setConfig(c => ({ ...c,
      channelAccounts: c.channelAccounts.map(a => a.id === id ? { ...a, ...patch } : a) }))
  }

  async function updateStaffSchedule(staffId, weekday, isWorking) {
    const row = { staff_id: staffId, weekday, is_working: isWorking }
    const { error } = await supabase.from('staff_schedule').upsert(row, { onConflict: 'staff_id,weekday' })
    if (error) throw new Error(error.message || '保存失败，请重试')
    setConfig(c => {
      const rest = c.staffSchedules.filter(s => !(s.staff_id === staffId && s.weekday === weekday))
      return { ...c, staffSchedules: [...rest, { ...row, note: null }] }
    })
  }

  function updateOrderTimer(orderId, patch) {
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...patch } : o))
    bg(supabase.from('orders').update(pickOrder(patch)).eq('id', orderId), '工作计时同步')
  }

  // 【收工 10-31】点「结束」必须等服务器确认 —— async + throw，不走 bg()。
  //
  // 2026-10-31 Yo-yo 那单（QX2610075）：师傅端显示已完成，对账却是「10:00–缺结束」。
  // 原因就是收工走的 updateOrderTimer → bg()「发了不管」：
  // 界面先翻成「工作结束」，「填写账单」按钮立刻跳出来，
  // 网络抖一下 workEndedAt 没进库，师傅照样把账单交了，单子变已完成。
  //
  // 对比太刺眼：开始那一头是 7/13 做的并发闸门（条件原子写、等结果、抢不到会同步真实状态），
  // 结束这一头跟「备注」是同一个级别的次要写 —— 而收工时间是算工资的输入。
  //
  // ⚠️ 失败时【把本地状态退回去】。不退的话界面还显示「工作结束」，
  //    师傅照样能进账单页，等于什么都没堵住。
  async function stopWork(orderId, patch) {
    const snapshot = orders.find(o => o.id === orderId)
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...patch } : o))
    const { error } = await supabase.from('orders')
      .update(pickOrder(patch)).eq('id', orderId)
    if (error) {
      if (snapshot) setOrders(prev => prev.map(o => o.id === orderId ? snapshot : o))
      console.error('[Supabase] stopWork failed:', error)
      throw new Error(error.message || '收工时间没存上，请再点一次结束')
    }
  }

  // 派单 — async + throw 版
  // Why: 派单失败不能让客服误以为派出去了，导致漏单
  // 老板 10-15：「这个派单管理我感觉大家都没怎么用过似的」
  // 查数据：92–94% 的单都派了，而且间隔是双峰的 ——
  //   24% 在 2 分钟内（建完单顺手派，订单详情页）
  //   51% 隔了一天以上（批量派，这正是派单板的用法）
  // 但【两个页面写的是同一个字段】，分不出来用的哪一页。
  // audit_log 10-11 就建好了，理由写的是「今天不记以后永远没有今天的数据」，
  // 结果建完一直没接（0 条记录）。从派单这一处开始接上。
  async function dispatchOrder(orderId, workerIds, source = 'unknown') {
    const ids = Array.isArray(workerIds) ? workerIds : [workerIds]
    const updates = {
      assignedTo: ids[0],
      assignedWorkers: ids,
      status: '已派单',
      dispatchedAt: new Date().toISOString(),
    }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o))
    const { error } = await supabase.from('orders').update(pickOrder(updates)).eq('id', orderId)
    if (error) {
      console.error('[Supabase] dispatchOrder failed:', error)
      throw new Error(error.message || '派单失败，请重试')
    }
    // 写日志失败不能影响派单本身 —— fire and forget
    supabase.from('audit_log').insert({
      staff_id: user?.id || null, action: 'dispatch',
      target_type: 'order', target_id: String(orderId),
      detail: { source, workers: ids },
    }).then(({ error: e }) => { if (e) console.warn('[audit] 派单日志写入失败：', e.message) })
  }

  function updateOrderStatus(orderId, status) {
    // 合法转换校验 — 防止"已完成"被误改回"待确认"等非法转换
    const current = orders.find(o => o.id === orderId)
    const isAdmin = user?.role === 'admin'
    if (current && !isLegalOrderTransition(current.status, status, { isAdmin })) {
      console.warn(`[orderStatus] illegal transition: ${current.status} -> ${status}`)
      throw new Error(`状态转换不合法：${current.status} → ${status}`)
    }
    // ⚠️ 恢复已取消必须留痕。取消本身系统一个字都没记（orders 表没有取消相关字段），
    //    恢复再不记，这单的经历就彻底查不到了。
    if (current?.status === '已取消' && status !== '已取消') {
      supabase.from('audit_log').insert({
        staff_id: user?.id || null, action: 'restore_cancelled',
        target_type: 'order', target_id: String(orderId),
        detail: { orderNo: current.orderNo || null, from: '已取消', to: status },
      }).then(({ error: e }) => { if (e) console.warn('[audit] 恢复留痕失败：', e.message) })
    }
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status } : o))
    bg(supabase.from('orders').update(pickOrder({ status })).eq('id', orderId), '更新订单状态')
  }

  // 创建寄存订单 — async + throw 版
  // Why: 5/7-5/13 静默漏单一周事故的根因，绝不能再 fire-and-forget
  async function createStorageOrder(data) {
    const dateStr = sydneyToday().replace(/-/g, '')
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
    const newStorage = {
      ...data,
      id: `STG-${dateStr}-${rand}`,
      status: data.status || '待确认',
      createdAt: new Date().toISOString(),
    }
    setStorageOrders(prev => [newStorage, ...prev])
    const { data: inserted, error } = await supabase.from('storage_orders').insert(pickStorage(newStorage)).select().single()
    if (error) {
      console.error('[Supabase] createStorageOrder failed:', error)
      // 回滚乐观更新
      setStorageOrders(prev => prev.filter(o => o.id !== newStorage.id))
      throw new Error(error.message || '创建寄存订单失败，请重试')
    }
    // 用返回行替换本地乐观行 —— 带上触发器生成的 orderNo
    if (inserted) setStorageOrders(prev => prev.map(o => o.id === newStorage.id ? inserted : o))
    return inserted || newStorage
  }

  function updateStorageOrder(id, updates) {
    setStorageOrders(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s))
    bg(supabase.from('storage_orders').update(pickStorage(updates)).eq('id', id), '更新寄存订单')
  }

  /** 等结果的版本。凭证照片这种「存不进去就等于没拍」的东西必须用这个。 */
  async function updateStorageOrderAwait(id, updates) {
    setStorageOrders(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s))
    const { error } = await supabase.from('storage_orders')
      .update(pickStorage(updates)).eq('id', id)
    if (error) throw new Error(error.message || '保存失败，请重试')
  }

  function deleteOrder(id) {
    if ((id || '').startsWith('STG-')) {
      setStorageOrders(prev => prev.filter(o => o.id !== id))
      bg(supabase.from('storage_orders').delete().eq('id', id), '删除寄存订单')
    } else {
      setOrders(prev => prev.filter(o => o.id !== id))
      bg(supabase.from('orders').delete().eq('id', id), '删除订单')
    }
  }

  function createSecondhandLead(data) {
    const lead = {
      ...data,
      id: `SHL-${String(secondhandLeads.length + 1).padStart(4, '0')}`,
      status: '待评估',
      source: '官网自助提交',
      createdAt: new Date().toISOString(),
    }
    setSecondhandLeads(prev => [lead, ...prev])
    return lead
  }

  function updateSecondhandLead(id, updates) {
    setSecondhandLeads(prev => prev.map(l => l.id === id ? { ...l, ...updates } : l))
  }

  function createSecondhandItem(data) {
    const item = {
      ...data,
      id: `SH-${String(secondhandItems.length + 1).padStart(4, '0')}`,
      status: '在售',
      receivedDate: sydneyToday(),
      createdAt: new Date().toISOString(),
    }
    setSecondhandItems(prev => [item, ...prev])
    return item
  }

  function updateSecondhandItem(id, updates) {
    setSecondhandItems(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s))
  }

  function createSecondhandListing(data) {
    const listing = {
      ...data,
      id: `SHI-${String(secondhandListings.length + 1).padStart(4, '0')}`,
      status: data.status || '在售',
      createdAt: new Date().toISOString(),
    }
    setSecondhandListings(prev => [listing, ...prev])
    return listing
  }

  function updateSecondhandListing(id, updates) {
    setSecondhandListings(prev => prev.map(l => l.id === id ? { ...l, ...updates } : l))
  }

  function deleteSecondhandListing(id) {
    setSecondhandListings(prev => prev.filter(l => l.id !== id))
  }

  function createB2BCustomer(data) {
    // 从现有 id 最大编号 +1，避免删除后 length 复用导致主键撞车
    const maxNum = b2bCustomers.reduce((m, c) => {
      const n = parseInt(String(c.id).replace(/\D/g, ''), 10)
      return Number.isFinite(n) && n > m ? n : m
    }, 0)
    const next = {
      ...data,
      id: `B2B-${String(maxNum + 1).padStart(4, '0')}`,
      pricing: data.pricing || {},
      createdAt: sydneyToday(),
      status: data.status || '合作中',
    }
    setB2bCustomers(prev => prev.some(c => c.id === next.id) ? prev : [next, ...prev])
    bg(supabase.from('b2b_customers').insert(pickB2B(next)), '新增企业客户')
    return next
  }

  function updateB2BCustomer(id, updates) {
    setB2bCustomers(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c))
    bg(supabase.from('b2b_customers').update(pickB2B(updates)).eq('id', id), '更新企业客户')
  }

  // S1-D: staff 表已锁，走 RPC 而不是直接 insert/update
  // Note: 本地 setStaff 仍是乐观更新；RPC 失败会弹 alert（bg() 包装会处理）
  function addStaffMember(data) {
    const newStaff = { ...data, id: data.username, active: true, stars: 1, isDriver: !!(data.canDrive?.length) }
    setStaff(prev => [...prev, newStaff])
    // 同上：add_staff 也被 REVOKE 了，而且 PostgREST 里连签名都找不到了。
    // 仍然乐观更新是为了不改调用方，但失败必须让人看见。
    supabase.rpc('add_staff', { p_data: newStaff }).then(({ error }) => {
      if (error) {
        setStaff(prev => prev.filter(s => s.id !== newStaff.id))
        notifyBgError('添加员工（写权限 7/13 已收回，需在 Supabase 跑 SQL）', error)
      }
    })
  }

  // ⚠️ 2026-10-14：add_staff / update_staff 在 7/13 安全加固里被 REVOKE 了
  //    （supabase/migrations/2026_07_13_revoke_anon_staff_write.sql）。
  //    原来是乐观更新 + bg() 后台写：界面上名字已经改了、密码框也清空了，
  //    看着像成功，实际 permission denied，数据库一个字没动。
  //    老板 10-14 就是栽在这儿 —— 以为能从后台重设晨曦的密码。
  //    改成等结果：失败就把本地状态回滚，并明确说要去 Supabase 跑 SQL。
  async function updateStaffMember(id, updates) {
    const before = staff.find(s => s.id === id)
    setStaff(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s))
    const { error } = await supabase.rpc('update_staff', { p_id: id, p_updates: updates })
    if (error) {
      if (before) setStaff(prev => prev.map(s => s.id === id ? before : s))
      throw new Error(error.code === '42501'
        ? '改不了 —— 员工信息的写权限 7/13 已收回，只能在 Supabase 里跑 SQL 改'
        : (error.message || '更新员工信息失败'))
    }
  }

  function updateAppSettings(updates) {
    setAppSettings(prev => ({ ...prev, ...updates }))
  }

  function getCustomers() {
    const map = {}
    orders.forEach(o => {
      const phone = o.customerPhone
      if (!phone) return
      if (!map[phone]) {
        map[phone] = {
          phone,
          name: o.customerName,
          wechat: o.wechat || '',
          source: o.source || '',
          firstOrderDate: o.date,
          lastOrderDate: o.date,
          orderCount: 0,
          totalSpent: 0,
        }
      }
      map[phone].orderCount += 1
      map[phone].totalSpent += o.finalAmount || 0
      if (o.date > map[phone].lastOrderDate) map[phone].lastOrderDate = o.date
      if (o.date < map[phone].firstOrderDate) map[phone].firstOrderDate = o.date
    })
    return Object.values(map)
  }

  function exportOrdersCSV() {
    const headers = ['订单号','日期','时间','客户','电话','车型','出发地','目的地','报价','实收','定金状态','付款方式','状态','师傅','登记人','创建时间']
    const rows = orders.map(o => [
      o.orderNo || o.id,
      o.date || '',
      o.startTime || '',
      o.customerName || '',
      o.customerPhone || '',
      o.vehicle || '',
      (o.fromAddress || '').replace(/,/g, '，'),
      (o.toAddress || '').replace(/,/g, '，'),
      o.quote || '',
      o.finalAmount || '',
      isDepositPaid(o) ? '已收' : (o.depositStatus === 'pending' ? '待定' : '未收'),
      o.paymentMethod === 'cash' ? '现金' : o.paymentMethod === 'transfer' ? '转账' : '',
      o.status || '',
      o.assignedTo ? (staff.find(s => s.id === o.assignedTo)?.name || o.assignedTo) : '',
      o.createdByName || o.createdBy || '',
      o.createdAt ? o.createdAt.slice(0, 16).replace('T', ' ') : '',
    ])
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `订单记录_${new Date().toISOString().slice(0,10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // ⚠️ 连不上就明说连不上。以前这里什么都没有 ——
  //    取不到订单 = 一个空后台，客服会以为单子没了。
  if (loadError) {
    return (
      <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center',
                    justifyContent: 'center', background: '#FFF8F7', padding: 24, textAlign: 'center' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>📡</div>
        <p style={{ color: '#96394E', fontSize: 17, fontWeight: 700, marginBottom: 8 }}>连不上服务器</p>
        <p style={{ color: '#6b7280', fontSize: 13, lineHeight: 1.7, maxWidth: 360, marginBottom: 4 }}>
          后台数据没能读出来。<b>这不是「今天没有订单」—— 你的订单都还在。</b>
        </p>
        <p style={{ color: '#9ca3af', fontSize: 12, lineHeight: 1.7, maxWidth: 360, marginBottom: 18 }}>
          多半是网络不稳（国内要挂着梯子）。点下面重试一次，还不行就换个网络或者过几分钟再试。
        </p>
        <button onClick={() => setReloadKey(k => k + 1)}
          style={{ background: '#96394E', color: '#fff', border: 'none', borderRadius: 10,
                   padding: '11px 28px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
          重新加载
        </button>
        <div style={{ marginTop: 20, fontSize: 11, color: '#c4c7cc', maxWidth: 400 }}>
          {loadError.map((m, i) => <div key={i}>{m}</div>)}
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#FFF8F7' }}>
        <div style={{ width: 40, height: 40, border: '3px solid #f3e5e8', borderTopColor: '#96394E', borderRadius: '50%', marginBottom: 16, animation: 'spin 1s linear infinite' }} />
        <p style={{ color: '#96394E', fontSize: 14, fontWeight: 500 }}>加载中...</p>
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      </div>
    )
  }

  return (
    <AppContext.Provider value={{
      user, worker, login, logout,
      config, updateChannelAccount, updateStaffSchedule,
      reconcileOrder, undoReconcile, closeDay, reopenDay, getReconcile,
      markReconciled, unmarkReconciled, markAllReconciled,
      stopWork,
      getWorkday, upsertWorkLog, startBreak, endBreak, saveInquiry, addPost, deletePost, getInquiryWeek,
      getPeriodData, getSummaryNote, saveSummaryNote,
      getPolicyText, confirmTeamDay, getTeamConfirm, addChannelAccount, deleteChannelAccount, channelUsage,
      returnWorkLog, listWorkLogReturns, pendingReturns, openDays, logBackfill,
      getContentRange, generateWeekSlots, autolinkWeek, saveContentItem, deleteContentItem,
      unmarkSlotPosted, markSlotPosted2,
      cleanupPostedVideos,
      updateSlot, markSlotPosted, skipSlot, listContentPrompts,
      updateStorageOrderAwait,
      getRoster, generateRoster, setRoster, listHolidays,
      orders, confirmOrder, completeOrder, startWork, getMyOrders, finishWorkWithCorrection,
      createOrder, createOrderWithSlotCheck,
      updateOrder, updateOrderTimer, dispatchOrder, updateOrderStatus,
      storageOrders, createStorageOrder, updateStorageOrder, completeStorageOrder, deleteOrder,
      reloadOrders, dataAt,
      secondhandItems, createSecondhandItem, updateSecondhandItem,
      secondhandLeads, createSecondhandLead, updateSecondhandLead,
      secondhandListings, createSecondhandListing, updateSecondhandListing, deleteSecondhandListing,
      staffRates,
      b2bCustomers, createB2BCustomer, updateB2BCustomer,
      staff, addStaffMember, updateStaffMember,
      appSettings, updateAppSettings,
      getCustomers,
      getMyStorageOrders,
      workers,
      getTimerState, setTimerState,
      exportOrdersCSV,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  return useContext(AppContext)
}
