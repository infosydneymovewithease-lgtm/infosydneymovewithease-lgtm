import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { getTodayHoliday, getUpcomingHolidays, isHolidayTableStale } from '../data/holidays'
import { scheduledTimeLabel } from '../utils/orderTime'
import { storageStepUpdates } from '../utils/storage'
import { MOCK_ANNOUNCEMENTS } from '../data/mockData'
import { AlertTriangle, Bell, ChevronRight, Clock, CheckCircle, Loader, LogOut, History, Package, CloudSun } from 'lucide-react'
import { fetchWeather } from '../utils/weather'
import { materialsText, MATERIAL_ITEMS, 出车带货 } from '../utils/materials'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
dayjs.locale('zh-cn')

const STATUS_CONFIG = {
  '待确认': { color: 'bg-amber-100 text-amber-700', icon: <Clock size={12} /> },
  '已派单': { color: 'bg-indigo-100 text-indigo-700', icon: <Bell size={12} /> },
  '师傅已确认': { color: 'bg-red-100 text-red-700',    icon: <CheckCircle size={12} /> },
  '进行中': { color: 'bg-green-100 text-green-700', icon: <Loader size={12} /> },
  '已完成': { color: 'bg-gray-100 text-gray-500',   icon: <CheckCircle size={12} /> },
}

const TYPE_BADGE = {
  '搬家':    { label: '🚚 搬家',   cls: 'bg-blue-50 text-blue-600' },
  'IKEA':    { label: '🛒 IKEA',  cls: 'bg-yellow-50 text-yellow-700' },
  '清洁':    { label: '🧹 清洁',   cls: 'bg-teal-50 text-teal-600' },
  '清洁服务': { label: '🧹 清洁',  cls: 'bg-teal-50 text-teal-600' },
  '家具组装': { label: '🔧 组装',  cls: 'bg-orange-50 text-orange-600' },
  '寄存':    { label: '📦 寄存',   cls: 'bg-purple-50 text-purple-600' },
  '其他':    { label: '📋 其他',   cls: 'bg-gray-100 text-gray-500' },
}

export default function Home() {
  const { worker, logout, getMyOrders, getMyStorageOrders, confirmOrder, updateStorageOrder } = useApp()

  // 一键确认寄存单 —— 和详情页步骤条共用 utils/storage.js 里那一份规则
  const confirmStorage = order => updateStorageOrder(order.id, storageStepUpdates(order, 'confirmed'))
  const navigate = useNavigate()
  // ⚠️ 2026-12-18 修白屏：today / sydneyTodayStr 必须在用到它们的行【之前】声明。
  //    12-05 那次我把「快到的假期」插在了 sydneyTodayStr 声明的上面 ——
  //    const 有暂时性死区（TDZ），提前访问直接抛
  //    「Cannot access 'm' before initialization」，整个师傅端白屏。
  //    ⚠️ build 和 eslint 都没报，因为语法完全合法，只有运行时才炸。
  const today = dayjs()
  const sydneyTodayStr = today.format('YYYY-MM-DD')
  const myOrders = getMyOrders()
  const myStorageOrders = getMyStorageOrders()

  const holiday = getTodayHoliday()
  // 老板 12-05：「还有你说的节日罚款提醒」
  // ⚠️ 只在当天弹太迟了 —— 师傅得提前知道那天要小心停车、那天算加班费。
  //    提前 7 天开始预告，当天那张红卡照旧。
  const 快到的假期 = getUpcomingHolidays(7).filter(h => h.date !== sydneyTodayStr)
  // ⚠️ 上一版的表只写到 2026，过期之后【悄无声息地】什么都不提醒。
  const 表要过期 = isHolidayTableStale()

  // 老板 12-05：「让喜喜每天抓取的天气信息加到师傅端」
  // ⚠️ 不走喜喜 —— 她在老板的 Mac 上，关机了师傅就没得看。详见 utils/weather.js
  const [weather, setWeather] = useState(null)
  useEffect(() => { let 活着 = true
    fetchWeather().then(d => { if (活着) setWeather(d) })
    return () => { 活着 = false } }, [])

  // 老板 12-05：「第二天师傅们第二天开的车型所需要带给客户的物资在首页体现出来」
  // ⚠️ 为什么今天也算进来：师傅早上出车前看的是【今天】要带什么。
  //    「第二天」是晚上看的视角，两个都要。今天的排前面。
  const 带货 = useMemo(
    () => 出车带货(myOrders, myStorageOrders, today.format('YYYY-MM-DD'),
                   (d, n) => dayjs(d).add(n, 'day').format('YYYY-MM-DD')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myOrders, myStorageOrders])

  // 师傅端只显示最近 7 天的已完成订单，超过 7 天自动归档（管理员后台仍可查全量）
  const recentCutoff = today.subtract(7, 'day').format('YYYY-MM-DD')
  const isRecent = o => (o.date || '') >= recentCutoff

  // 三个标签页分桶：未确认 / 进行中(待进行+进行中) / 已完成
  const unconfirmedOrders  = myOrders.filter(o => ['待确认', '已派单'].includes(o.status))
  // ⚠️ 2026-11-21：寄存单的桶改成「反着判断」。
  //    原来是白名单 ['待确认','已派单'] —— 可线上寄存单的起始状态至少三种
  //    （待确认 / 已收定金 / 已派单），「已收定金」那 5 单一旦派给师傅，
  //    三个页签里【一个都不出现】，师傅根本看不到这单。
  //    现在：不是终态、也不是已确认的，一律算「未确认」，保证每一单都有归属。
  const unconfirmedStorage = myStorageOrders.filter(o =>
    !['寄存中', '已取消'].includes(o.status) && o.status !== '已确认')
  const ongoingOrders      = myOrders.filter(o => ['师傅已确认', '进行中'].includes(o.status))
  const ongoingStorage     = myStorageOrders.filter(o => o.status === '已确认')
  const done               = myOrders.filter(o => o.status === '已完成' && isRecent(o))
  const doneStorage        = myStorageOrders.filter(o => o.status === '寄存中' && isRecent(o))

  const TABS = [
    { key: 'unconfirmed', label: '未确认', orders: unconfirmedOrders, storage: unconfirmedStorage },
    { key: 'ongoing',     label: '进行中', orders: ongoingOrders,     storage: ongoingStorage },
    { key: 'done',        label: '已完成', orders: done,              storage: doneStorage },
  ]
  const [activeTab, setActiveTab] = useState('unconfirmed')
  const current = TABS.find(t => t.key === activeTab) || TABS[0]

  const totalPending = unconfirmedOrders.length + unconfirmedStorage.length
    + ongoingOrders.length + ongoingStorage.length
  const totalDone    = done.length + doneStorage.length

  return (
    <div className="min-h-screen bg-gray-100 pb-8">

      {/* Header */}
      <div className="relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg, #6b1414 0%, #9b1c1c 50%, #c0392b 100%)' }}>
        <div className="absolute -top-8 -right-8 w-40 h-40 rounded-full opacity-10 bg-red-400" />
        <div className="absolute top-4 right-16 w-20 h-20 rounded-full opacity-10 bg-red-300" />

        <div className="relative max-w-5xl mx-auto px-5 pt-12 pb-8 md:pt-8 md:pb-10">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white overflow-hidden shadow-lg flex-shrink-0">
                <img src="/logo.jpg" alt="logo" className="w-full h-full object-contain p-0.5" />
              </div>
              <div>
                <p className="text-red-300 text-xs tracking-widest uppercase">Move With Ease</p>
                <p className="text-white text-xs opacity-60 mt-0.5">
                  {today.format('MM月DD日')} · {today.format('dddd')}
                </p>
              </div>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1.5 text-red-200 text-sm px-3 py-1.5 rounded-xl border border-red-700 hover:bg-red-900 transition-colors"
            >
              <LogOut size={14} />
              退出
            </button>
          </div>

          <div className="md:flex md:items-end md:justify-between">
            <div>
              <h1 className="text-white text-2xl md:text-3xl font-bold">
                你好，{worker?.name} 👋
              </h1>
              <p className="text-red-300 text-sm mt-1">
                今日待处理 <span className="text-white font-bold">{totalPending}</span> 单
              </p>
            </div>
            {/* Desktop stats */}
            <div className="hidden md:flex items-center gap-6 mt-4 md:mt-0">
              <Stat label="待处理" value={totalPending} />
              <Stat label="已完成" value={totalDone} />
              <Stat label="总计" value={myOrders.length + myStorageOrders.length} />
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-5xl mx-auto px-4 pt-4 space-y-4">

        {/* 今天是假期 —— 老板 12-05 修：
            ⚠️ Bank Holiday 只适用银行和部分金融机构，council 停车按【平日】算。
               那天弹「罚款双倍」是错误警告，而错误警告比没警告更糟 ——
               师傅会学会不信这个提示，真到圣诞节那天也不当回事。*/}
        {holiday && (
          <div className="rounded-xl p-4 flex items-start gap-3 shadow"
            style={holiday.bankOnly
              ? { background: 'linear-gradient(135deg, #78350f, #92400e)' }
              : { background: 'linear-gradient(135deg, #7f1d1d, #991b1b)' }}>
            <AlertTriangle size={22} className="text-red-200 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white text-base">
                {holiday.bankOnly ? '今天是银行假日' : '今天是公共假期'}
              </p>
              <p className="text-red-200 text-sm mt-0.5">{holiday.name}</p>
              <p className="text-white text-sm mt-1.5 font-semibold">
                {holiday.bankOnly
                  ? '只影响银行 —— 停车按平常算，不是双倍罚款'
                  : '⚠️ 停车罚款双倍！请务必合法停车'}
              </p>
            </div>
          </div>
        )}

        {/* 假期预告 —— 当天才说太迟了，师傅要提前安排 */}
        {快到的假期.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm px-4 py-3 flex items-start gap-2.5">
            <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
            <div className="flex-1 text-sm">
              {快到的假期.map(h => {
                const n = dayjs(h.date).diff(today.startOf('day'), 'day')
                return (
                  <p key={h.date} className="text-gray-700">
                    <span className="font-semibold">{n === 1 ? '明天' : `${n} 天后`}</span>
                    {" "}{h.name.split(' ')[0]}
                    <span className="text-gray-400 text-xs ml-1">（{h.date}）</span>
                    {!h.bankOnly && <span className="text-amber-700 text-xs ml-1">停车罚款双倍</span>}
                  </p>
                )
              })}
            </div>
          </div>
        )}

        {/* ⚠️ 假期表过期提醒 —— 这块存在的唯一理由：
            上一版只写到 2026，过期之后什么都不提醒，没人会发现。 */}
        {表要过期.stale && (
          <div className={`rounded-xl px-4 py-2.5 text-xs ${
            表要过期.urgent ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-500'}`}>
            {表要过期.urgent
              ? `⚠️ 假期表只到 ${表要过期.until} 年，已经过期 —— 现在不会再提醒任何假期了，叫人更新。`
              : `提醒：假期表只到 ${表要过期.until} 年底，该补下一年了。`}
          </div>
        )}

        {/* 喜喜提醒 · 天气 —— 老板 12-05
            ⚠️ 拿不到就整块不出现，绝不弹错 —— 天气是锦上添花，不能挡着师傅看订单 */}
        {weather?.days?.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center gap-2">
              <CloudSun size={16} className="text-sky-500" />
              <span className="font-bold text-gray-800 text-sm">喜喜提醒</span>
              <span className="text-xs text-gray-400">悉尼天气</span>
            </div>
            <div className="px-4 py-3 space-y-2">
              {/* 实况 —— 老板 12-05 问「这个天气是时时的吗」。
                  是，15 分钟一档，括号里写明是几点的数，不糊弄。*/}
              {weather.now && (
                <div className="flex items-center gap-2 text-sm pb-2 mb-1 border-b border-gray-100">
                  <span className="font-semibold text-gray-700 w-9">现在</span>
                  <span className="text-gray-500">{weather.now.sky}</span>
                  <span className="text-gray-900 font-bold">{weather.now.temp}°C</span>
                  {weather.now.rainNow && <span className="text-sky-600 font-semibold">正在下雨</span>}
                  <span className="flex-1" />
                  <span className="text-xs text-gray-300">{weather.now.at} 更新</span>
                </div>
              )}
              {weather.days.slice(0, 2).map(d => (
                <div key={d.date}>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold text-gray-700 w-9">{d.label}</span>
                    <span className="text-gray-500">{d.sky}</span>
                    <span className="text-gray-700 font-medium">{d.low}–{d.high}°C</span>
                    <span className={d.rain >= 60 ? 'text-sky-600 font-semibold' : 'text-gray-400'}>
                      降雨 {d.rain}%
                    </span>
                  </div>
                  {d.tips.map((tip, k) => (
                    <p key={k} className={`text-xs mt-1 ml-11 leading-relaxed ${
                      tip.level === 'warn' ? 'text-amber-700 font-medium' : 'text-gray-400'}`}>
                      {tip.level === 'warn' ? '⚠️ ' : '· '}{tip.text}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 出车要带的物资 —— 老板 12-05
            ⚠️ 没东西要带就整块不出现。每天一张空卡片，看三天师傅就学会无视这块了。 */}
        {带货.map(d => (
          <div key={d.date} className="bg-white rounded-xl shadow-sm overflow-hidden border-l-4 border-amber-400">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center gap-2 flex-wrap">
              <Package size={16} className="text-amber-500" />
              <span className="font-bold text-gray-800 text-sm">{d.label}要带的物资</span>
              <span className="flex-1" />
              <span className="text-xs text-gray-400">{d.orders.length} 单</span>
            </div>
            <div className="px-4 py-3">
              <div className="flex flex-wrap gap-2 mb-2.5">
                {MATERIAL_ITEMS.filter(i => d.total[i.key] > 0).map(i => (
                  <span key={i.key} className="bg-amber-50 text-amber-800 rounded-lg px-2.5 py-1 text-sm font-semibold">
                    {i.label} ×{d.total[i.key]}
                  </span>
                ))}
              </div>
              {/* ⚠️ 必须列到单号和客人 —— 汇总数字不够用。
                  师傅得知道哪箱给谁，不然到了现场会把 A 家的纸箱卸在 B 家。 */}
              <div className="space-y-1 border-t border-gray-100 pt-2">
                {d.orders.map(o => (
                  <button key={o.id}
                    onClick={() => navigate(o.是寄存 ? `/storage/${o.id}` : `/order/${o.id}`)}
                    className="w-full flex items-center gap-2 text-xs text-left py-0.5 hover:bg-gray-50 rounded">
                    <span className="text-gray-400 shrink-0">{o.orderNo || o.id.slice(-6)}</span>
                    <span className="text-gray-700 truncate max-w-[6rem]">{o.customerName}</span>
                    <span className="text-amber-700 flex-1 truncate">{materialsText(o.requestedMaterials)}</span>
                    <ChevronRight size={13} className="text-gray-300 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}

        {/* 公司通知 */}
        {MOCK_ANNOUNCEMENTS.length > 0 && (
          <div className="bg-white border-l-4 rounded-xl p-4 shadow-sm" style={{ borderColor: '#8B1A1A' }}>
            <div className="flex items-center gap-2 mb-2.5">
              <Bell size={15} style={{ color: '#8B1A1A' }} />
              <span className="font-semibold text-sm" style={{ color: '#8B1A1A' }}>公司通知</span>
            </div>
            {MOCK_ANNOUNCEMENTS.map(a => (
              <p key={a.id} className="text-gray-700 text-sm leading-relaxed">{a.text}</p>
            ))}
          </div>
        )}

        {/* 三个标签页：未确认 / 进行中 / 已完成 */}
        <div className="flex gap-1.5 bg-gray-200/60 p-1 rounded-xl">
          {TABS.map(t => {
            const cnt = t.orders.length + t.storage.length
            const on = activeTab === t.key
            return (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
                  on ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
                }`}
                style={on ? { color: '#8B1A1A' } : {}}
              >
                {t.label}
                {cnt > 0 && (
                  <span className={`ml-1.5 text-xs px-1.5 py-0.5 rounded-full font-bold ${
                    on ? 'bg-red-100 text-red-700' : 'bg-gray-300 text-gray-600'
                  }`}>
                    {cnt}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* 当前标签页列表（寄存单排前，搬家单排后）*/}
        {(current.orders.length + current.storage.length) === 0 ? (
          <div className="bg-white rounded-xl p-8 text-center text-gray-400 text-sm shadow-sm">
            {activeTab === 'unconfirmed' ? '暂无未确认订单'
              : activeTab === 'ongoing' ? '暂无进行中订单'
              : '最近 7 天暂无已完成订单'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {current.storage.map(order => (
              <StorageCard key={order.id} order={order}
                onClick={() => navigate(`/storage/${order.id}`)}
                onConfirm={activeTab === 'unconfirmed' ? confirmStorage : undefined} />
            ))}
            {current.orders.map(order => (
              <OrderCard key={order.id} order={order}
                onClick={() => navigate(`/order/${order.id}`)}
                onConfirm={activeTab === 'unconfirmed' ? confirmOrder : undefined} />
            ))}
          </div>
        )}

        {/* 历史订单入口 */}
        <button
          onClick={() => navigate('/worker/history')}
          className="w-full bg-white rounded-xl py-3 px-4 flex items-center justify-between shadow-sm hover:shadow-md transition-shadow active:opacity-70"
        >
          <span className="flex items-center gap-2 text-gray-700 font-semibold text-sm">
            <History size={16} className="text-gray-500" />
            历史订单（最近 7 天 · 含搜索/筛选）
          </span>
          <ChevronRight size={18} className="text-gray-300" />
        </button>
      </div>
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="text-center">
      <p className="text-white text-2xl font-bold">{value}</p>
      <p className="text-red-300 text-xs">{label}</p>
    </div>
  )
}

const STORAGE_STATUS_COLOR = {
  '待确认': 'bg-yellow-100 text-yellow-700',
  '已确认': 'bg-blue-100 text-blue-700',
  '已派单': 'bg-purple-100 text-purple-700',
  '寄存中': 'bg-gray-100 text-gray-500',
}

function StorageCard({ order, onClick, onConfirm }) {
  const color = STORAGE_STATUS_COLOR[order.status] || 'bg-gray-100 text-gray-500'
  // ⚠️ 2026-11-21 老板：「为什么不像搬家订单一样点击一下就进入下一个流程」。
  //    原来寄存卡片上【没有任何按钮】，师傅必须点进去、翻到步骤条才能确认收单，
  //    而旁边的搬家单卡片上就有一个红色「确认收单」。同一个人同一屏，两套操作。
  const needsConfirm = onConfirm && !['已确认', '寄存中', '已取消'].includes(order.status)

  return (
    <div className="w-full bg-white rounded-xl shadow-sm hover:shadow-md transition-shadow overflow-hidden flex">
      <button onClick={onClick} className="flex-1 min-w-0 p-4 text-left active:opacity-70">
        <div className="flex items-center gap-2 mb-1.5">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${color}`}>
            📦 {order.status}
          </span>
          <span className="text-gray-300 text-xs hidden sm:inline font-mono">{order.orderNo || order.id}</span>
        </div>
        <p className="text-gray-900 font-bold text-base truncate">{order.customerName}</p>
        <p className="text-gray-400 text-sm mt-0.5">入库：{order.moveInDate}</p>
        <p className="text-gray-400 text-xs mt-1">
          纸箱 {order.boxes}件{order.furniture > 0 ? `  家具 ${order.furniture}件` : ''}
        </p>
      </button>

      {needsConfirm ? (
        <button
          onClick={async () => {
            try { await onConfirm(order) }
            catch (err) { alert(err.message || '确认失败，请重试') }
          }}
          className="flex-shrink-0 w-16 flex flex-col items-center justify-center gap-1 text-white text-xs font-bold"
          /* ⚠️ 紫色，和搬家单的红色区分开（老板 11-21）。
             寄存板块本来就是紫色系：已派单徽章 purple、寄存费面板 violet。
             师傅一屏上同时有两种单，颜色一样很容易点错那一个。 */
          style={{ background: 'linear-gradient(135deg, #5b21b6, #7c3aed)' }}>
          <CheckCircle size={18} />
          <span>确认</span>
          <span>收单</span>
        </button>
      ) : (
        <button onClick={onClick} className="flex-shrink-0 flex items-center pr-3 text-gray-300 active:opacity-70">
          <ChevronRight size={20} />
        </button>
      )}
    </div>
  )
}

function OrderCard({ order, onClick, onConfirm }) {
  const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG['待确认']
  const typeBadge = TYPE_BADGE[order.serviceType]
  const needsConfirm = order.status === '已派单' && onConfirm

  return (
    <div className="w-full bg-white rounded-xl shadow-sm hover:shadow-md transition-shadow overflow-hidden flex">
      {/* Main tap area → navigate */}
      <button onClick={onClick} className="flex-1 min-w-0 p-4 text-left active:opacity-70">
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          {typeBadge && (
            <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${typeBadge.cls}`}>
              {typeBadge.label}
            </span>
          )}
          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full ${cfg.color}`}>
            {cfg.icon}&nbsp;{order.status}
          </span>
        </div>
        <p className="text-gray-900 font-bold text-base truncate">{order.customerName}</p>
        <p className="text-gray-400 text-sm mt-0.5 truncate">{order.fromAddress}</p>
        <div className="flex items-center gap-3 mt-2">
          {order.vehicle && (
            <span className="text-sm font-semibold px-2 py-0.5 rounded-md"
              style={{ color: '#8B1A1A', background: '#fef2f2' }}>
              {order.vehicle}
            </span>
          )}
          <span className={`text-xs ${scheduledTimeLabel(order).precise ? 'text-amber-600 font-semibold' : 'text-gray-400'}`}>
            {order.date} {scheduledTimeLabel(order).text}
          </span>
        </div>
      </button>

      {/* Right action */}
      {needsConfirm ? (
        <button
          onClick={async () => {
            try { await onConfirm(order.id) }
            catch (err) { alert(err.message || '确认失败，请重试') }
          }}
          className="flex-shrink-0 w-16 flex flex-col items-center justify-center gap-1 text-white text-xs font-bold"
          style={{ background: 'linear-gradient(135deg, #6b1414, #c0392b)' }}>
          <CheckCircle size={18} />
          <span>确认</span>
          <span>收单</span>
        </button>
      ) : (
        <button onClick={onClick} className="flex-shrink-0 flex items-center pr-3 text-gray-300 active:opacity-70">
          <ChevronRight size={20} />
        </button>
      )}
    </div>
  )
}
