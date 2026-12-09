import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom'
import { logVisit } from './utils/visitLog'
import { AppProvider, useApp } from './context/AppContext'
import ErrorBoundary from './components/ErrorBoundary'
import VersionWatch from './components/VersionWatch'
import { canOpen, homeFor } from './utils/roles'
import Login from './pages/Login'
import Home from './pages/Home'
import OrderDetail from './pages/OrderDetail'
import WorkPage from './pages/WorkPage'
import FormPage from './pages/FormPage'
import SummaryPage from './pages/SummaryPage'
import WorkerStorageDetail from './pages/WorkerStorageDetail'
import WorkerHistory from './pages/WorkerHistory'
import AdminLayout from './pages/admin/AdminLayout'
import Dashboard from './pages/admin/Dashboard'
import OrderList from './pages/admin/OrderList'
import NewOrder from './pages/admin/NewOrder'
import AdminOrderDetail from './pages/admin/AdminOrderDetail'
import CustomerList from './pages/admin/CustomerList'
import CustomerDetail from './pages/admin/CustomerDetail'
import BillRecords from './pages/admin/BillRecords'
import WageRecords from './pages/admin/WageRecords'
import DispatchBoard from './pages/admin/DispatchBoard'
import B2BList from './pages/admin/B2BList'
import B2BDetail from './pages/admin/B2BDetail'
import Settings from './pages/admin/Settings'
import Reconcile from './pages/admin/Reconcile'
import WorkLog from './pages/admin/WorkLog'
import TeamToday from './pages/admin/TeamToday'
import ContentSchedule from './pages/admin/ContentSchedule'
import ContentToday from './pages/admin/ContentToday'
import Roster from './pages/admin/Roster'
import Summary from './pages/admin/Summary'
import { FEATURES } from './config/features'
import StorageList from './pages/admin/StorageList'
import NewStorage from './pages/admin/NewStorage'
import StorageDetail from './pages/admin/StorageDetail'
import StorageLabels from './pages/admin/StorageLabels'
import SecondhandList from './pages/admin/SecondhandList'
import SecondhandDetail from './pages/admin/SecondhandDetail'
import CancelledOrders from './pages/admin/CancelledOrders'
import CleaningOrders from './pages/admin/CleaningOrders'
import VehicleManagement from './pages/admin/VehicleManagement'
import HelpPage from './pages/admin/HelpPage'
// Customer portal
import CustomerLayout from './pages/customer/CustomerLayout'
import CustomerHome from './pages/customer/CustomerHome'
import GuidePage from './pages/customer/GuidePage'
import ProfilePage from './pages/customer/ProfilePage'
import MoveBooking from './pages/customer/MoveBooking'
import MoveLandingPage from './pages/customer/MoveLandingPage'
import StorageBooking from './pages/customer/StorageBooking'
import IkeaBooking from './pages/customer/IkeaBooking'
// import CleanBooking from './pages/customer/CleanBooking'   // 2026-12-06 下架，路由见下
// import SecondhandHome from './pages/customer/SecondhandHome'   // 2026-12-06 下架，路由见下
// import SecondhandSubmit from './pages/customer/SecondhandSubmit'   // 2026-12-06 下架，路由见下
// import SecondhandStore from './pages/customer/SecondhandStore'   // 2026-12-06 下架，路由见下
import MyOrder from './pages/customer/MyOrder'
import SecondhandListingForm from './pages/admin/SecondhandListingForm'

/* ── Splash screen (shows once per session on customer routes) ── */
function SplashScreen({ onDone }) {
  const [fading, setFading] = useState(false)
  useEffect(() => {
    const t1 = setTimeout(() => setFading(true), 1800)
    const t2 = setTimeout(onDone, 2400)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [onDone])

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: '#FFF8F7',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      opacity: fading ? 0 : 1,
      transition: 'opacity 0.6s ease',
      pointerEvents: fading ? 'none' : 'all',
    }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 96, height: 96, borderRadius: 24,
          overflow: 'hidden', margin: '0 auto 20px',
          boxShadow: '0 8px 32px rgba(150,57,78,0.2)',
        }}>
          <img src="/logo.jpg" alt="logo"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <p style={{
          color: '#96394E', fontSize: 28, fontWeight: 800,
          letterSpacing: 3, marginBottom: 8,
        }}>迁喜搬家</p>
        <p style={{ color: '#B3475C', fontSize: 13 }}>Move With Ease · Sydney</p>
        <p style={{ color: '#9ca3af', fontSize: 11, marginTop: 36 }}>华人团队 · 专业放心</p>
      </div>
    </div>
  )
}

function WorkerRoute({ children }) {
  const { user } = useApp()
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== 'worker') return <Navigate to="/admin" replace />
  return children
}

function AdminRoute({ children }) {
  const { user } = useApp()
  const loc = useLocation()
  if (!user) return <Navigate to="/login" replace />
  if (user.role === 'worker') return <Navigate to="/worker" replace />
  // 白名单角色（运营）：只开放 ROLES.ops.only 里的那几页。
  // 放在这一道，整个后台所有地址一次挡完，不用每条路由包一层。
  if (!canOpen(loc.pathname, user.role)) return <Navigate to={homeFor(user.role)} replace />
  return children
}

// 老板 10-15：客户主档和工资结算不给经理。
// ⚠️ 只藏菜单是不够的 —— 直接在地址栏敲 /admin/wages 照样进得去。
//    藏菜单 ≠ 控制访问，权限必须在路由上也挡一道。
function AdminOnly({ children }) {
  const { user } = useApp()
  if (user?.role !== 'admin') return <Navigate to="/admin" replace />
  return children
}

// 官网访问统计 —— 老板 2026-12-06
// ⚠️ 为什么不挂在 CustomerLayout：它只包了首页/攻略/订单/我的四页，
//    /book/move 和 /book/storage【不在里面】（预订流程是独立全屏路由）——
//    而那两页恰恰是漏斗最关键的一环，漏了就等于没统计。
//    所以挂在路由层，一处覆盖全部。
//    员工、爬虫、重复访问的过滤在 utils/visitLog.js 里，SQL 那边还有一层路径白名单。
// 线下码的中转站 —— 老板 2026-12-09
//
// ⚠️ 为什么不让 QR 码直接指向目标页：
//    印在车身、工作服上的码【改不了】。今天指首页，下周报价器做好了想换，
//    车上那张已经贴死了。所以码里印中转地址，跳哪儿由这里说了算。
//
// ⚠️ 2026-05-09 生成过一版直接指首页的，七个月没贴，截图也丢了，
//    期间 0 单来自货车 QR —— 这次顺便把它做成改得动的。
const 线下码 = {
  truck:   { to: '/',  src: 'truck_qr',   label: '货车车身' },
  uniform: { to: '/',  src: 'uniform_qr', label: '工作服' },
  card:    { to: '/',  src: 'card_qr',    label: '名片' },
  box:     { to: '/',  src: 'box_qr',     label: '纸箱贴纸' },
}
// 报价器上线后，把上面的 to 改成 '/quote' 就行，车上的码不用动

function GoRedirect() {
  const { code } = useParams()
  const hit = 线下码[code]
  useEffect(() => {
    const src = hit?.src || code || 'offline_qr'
    try { sessionStorage.setItem('entry_source', src) } catch { /* 无痕 */ }
    logVisit('/go/' + (hit ? code : 'unknown'))
  }, [code, hit])
  // 认不出的码也不要 404 —— 印出去的东西收不回来，宁可回首页
  return <Navigate to={`${hit?.to || '/'}?source=${hit?.src || 'offline_qr'}`} replace />
}

function VisitTracker() {
  const { pathname } = useLocation()
  useEffect(() => { logVisit(pathname) }, [pathname])
  return null
}

function AppRoutes() {
  return (
    <>
    <VisitTracker />
    <Routes>
      {/* 线下码中转 —— 车身/工作服/名片/纸箱，印一次，目标随时改 */}
      <Route path="/go/:code" element={<GoRedirect />} />
      {/* ── Customer portal with bottom nav ── */}
      <Route element={<CustomerLayout />}>
        <Route path="/" element={<CustomerHome />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/my-order" element={<MyOrder />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      {/* ── Booking flows (no bottom nav — full screen) ── */}
      <Route path="/lp/move" element={<MoveLandingPage />} />
      <Route path="/book/move" element={<MoveBooking />} />
      <Route path="/book/storage" element={<StorageBooking />} />
      <Route path="/book/ikea" element={<IkeaBooking />} />
      {/* ⚠️ 2026-12-06 下架（老板）：
             清洁 —— 「现在还没有清洁服务呢，以后会考虑合作的，现在不行」
             二手 —— 「可以先下架吧」，但【优先级排在清洁前面】，是要做的

          光把首页入口去掉不够 —— 这两个地址可能已经被 Google 收录，
          有人搜「悉尼清洁」点进来照样能提交一个我们做不了的单。
          所以路由直接转回首页。

          ⚠️ 代码一行没删。重新上架＝把下面注释掉的四行放回来，外加：
             · 清洁：CleanBooking 的 handleSubmit 和寄存那条一样，
                     不 await 不 catch，失败了客人还是看到成功页 —— 开之前先修
             · 二手：secondhand_leads / secondhand_listings 两张表线上没建，
                     现在只写 localStorage，要先接数据库 */}
      <Route path="/book/clean" element={<Navigate to="/" replace />} />
      <Route path="/book/secondhand" element={<Navigate to="/" replace />} />
      <Route path="/book/secondhand/sell" element={<Navigate to="/" replace />} />
      <Route path="/book/secondhand/browse" element={<Navigate to="/" replace />} />
      {/* <Route path="/book/clean" element={<CleanBooking />} />
      <Route path="/book/secondhand" element={<SecondhandHome />} />
      <Route path="/book/secondhand/sell" element={<SecondhandSubmit />} />
      <Route path="/book/secondhand/browse" element={<SecondhandStore />} /> */}

      {/* ── Staff login ── */}
      <Route path="/login" element={<Login />} />

      {/* ── Worker routes ── */}
      <Route path="/worker" element={<WorkerRoute><Home /></WorkerRoute>} />
      <Route path="/order/:id" element={<WorkerRoute><OrderDetail /></WorkerRoute>} />
      <Route path="/order/:id/work" element={<WorkerRoute><WorkPage /></WorkerRoute>} />
      <Route path="/order/:id/form" element={<WorkerRoute><FormPage /></WorkerRoute>} />
      <Route path="/order/:id/summary" element={<WorkerRoute><SummaryPage /></WorkerRoute>} />
      <Route path="/storage/:id" element={<WorkerRoute><WorkerStorageDetail /></WorkerRoute>} />
      <Route path="/worker/history" element={<WorkerRoute><WorkerHistory /></WorkerRoute>} />

      {/* ── Admin routes ── */}
      <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<OrderList />} />
        <Route path="orders/new" element={<NewOrder />} />
        <Route path="orders/:id" element={<AdminOrderDetail />} />
        <Route path="customers" element={<AdminOnly><CustomerList /></AdminOnly>} />
        <Route path="customers/:phone" element={<AdminOnly><CustomerDetail /></AdminOnly>} />
        <Route path="bills" element={<BillRecords />} />
        <Route path="wages" element={<AdminOnly><WageRecords /></AdminOnly>} />
        <Route path="dispatch" element={<DispatchBoard />} />
        <Route path="b2b" element={<B2BList />} />
        <Route path="b2b/:id" element={<B2BDetail />} />
        {FEATURES.reconcile && <Route path="reconcile" element={<Reconcile />} />}
        {FEATURES.worklog && <Route path="worklog" element={<WorkLog />} />}
        {FEATURES.worklog && <Route path="team-today" element={<TeamToday />} />}
        {FEATURES.content && <Route path="content" element={<ContentSchedule />} />}
        {FEATURES.content && <Route path="content-today" element={<ContentToday />} />}
        {FEATURES.roster && <Route path="roster" element={<Roster />} />}
        {FEATURES.summary && <Route path="summary" element={<Summary />} />}
        <Route path="settings" element={<Settings />} />
        <Route path="storage" element={<StorageList />} />
        <Route path="storage/new" element={<NewStorage />} />
        <Route path="storage/:id" element={<StorageDetail />} />
        <Route path="storage/:id/labels" element={<StorageLabels />} />
        <Route path="secondhand" element={<SecondhandList />} />
        <Route path="secondhand/listing/new" element={<SecondhandListingForm />} />
        <Route path="secondhand/listing/:lid" element={<SecondhandListingForm />} />
        <Route path="secondhand/:id" element={<SecondhandDetail />} />
        <Route path="cleaning" element={<CleaningOrders />} />
        <Route path="cancelled" element={<CancelledOrders />} />
        <Route path="vehicles" element={<VehicleManagement />} />
        <Route path="help" element={<HelpPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}

export default function App() {
  const isStaffPath = ['/login', '/worker', '/order', '/admin', '/storage'].some(p =>
    window.location.pathname.startsWith(p)
  )
  const [splashDone, setSplashDone] = useState(
    () => sessionStorage.getItem('splashDone') === '1' || isStaffPath
  )

  function handleSplashDone() {
    sessionStorage.setItem('splashDone', '1')
    setSplashDone(true)
  }

  return (
    <AppProvider>
        <VersionWatch />
      <BrowserRouter>
        {!splashDone && <SplashScreen onDone={handleSplashDone} />}
        <ErrorBoundary>
          <AppRoutes />
        </ErrorBoundary>
      </BrowserRouter>
    </AppProvider>
  )
}
