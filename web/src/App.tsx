import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useConnection } from 'wagmi'
import { chain, deployment, isLocal } from './config'
import { ConnectButton } from './components/ConnectButton'
import Wallet from './pages/Wallet'
import AddMoney from './pages/AddMoney'
import Pay from './pages/Pay'
import Claim from './pages/Claim'
import CashOut from './pages/CashOut'
import Admin from './pages/Admin'
import Transparency from './pages/Transparency'
import { useMyRoles } from './lib/roles'

const TABS = [
  { to: '/', label: 'Wallet', icon: '◎' },
  { to: '/add', label: 'Add', icon: '＋' },
  { to: '/pay', label: 'Pay', icon: '↗' },
  { to: '/cashout', label: 'Cash out', icon: '⇥' },
  { to: '/reserves', label: 'Reserves', icon: '⚖' },
]

export default function App() {
  const { pathname } = useLocation()
  const isClaim = pathname.startsWith('/claim')
  const { isStaff } = useMyRoles()

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-50 shadow-xl ring-1 ring-slate-200">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-slate-50/90 px-4 py-3 backdrop-blur">
        <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="Universal home">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">U</span>
          <span className="leading-tight">
            <span className="block text-sm font-bold">Universal</span>
            <span className="block text-[10px] whitespace-nowrap text-slate-500">{chain.name}{isLocal && ' · rehearsal'}</span>
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <a href="/guide.html" target="_blank" rel="noopener" className="text-sm font-semibold whitespace-nowrap text-brand-600 hover:underline">
            How to use ↗
          </a>
          {!isClaim && isStaff && (
            <NavLink
              to="/admin"
              className={({ isActive }) => `text-sm font-semibold hover:underline ${isActive ? 'text-brand-700 underline' : 'text-slate-700'}`}
            >
              Admin
            </NavLink>
          )}
          <ConnectButton />
        </div>
      </header>

      <main className="flex-1 px-4 pb-28">
        {deployment ? (
          <Routes>
            <Route path="/" element={<Wallet />} />
            <Route path="/add" element={<AddMoney />} />
            <Route path="/pay" element={<Pay />} />
            <Route path="/claim" element={<Claim />} />
            <Route path="/cashout" element={<CashOut />} />
            <Route path="/reserves" element={<Transparency />} />
            <Route path="/admin" element={<Admin />} />
          </Routes>
        ) : (
          <div className="card mt-6 text-sm">
            <p className="font-semibold">Contracts not deployed on {chain.name} yet.</p>
            <p className="mt-1 text-slate-600">
              Deploy with ABX, then record the addresses with <code>node scripts/sync-web.mjs 421614 …</code>. For a local
              rehearsal, run <code>npm run dev:local</code>.
            </p>
          </div>
        )}
      </main>

      {!isClaim && (
        <nav className="fixed bottom-0 left-1/2 z-10 flex w-full max-w-md -translate-x-1/2 justify-around border-t border-slate-200 bg-white px-2 pt-2 pb-3">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end
              className={({ isActive }) => `flex w-16 flex-col items-center gap-0.5 rounded-lg py-1 text-[11px] font-medium ${isActive ? 'text-brand-600' : 'text-slate-500 hover:text-slate-800'}`}
            >
              <span className="text-lg leading-none">{t.icon}</span>
              {t.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}

/** Shown in place of a page's content when no wallet is connected. */
export function RequireWallet({ children, why }: { children: React.ReactNode; why?: string }) {
  const { isConnected } = useConnection()
  if (isConnected) return <>{children}</>
  return (
    <div className="card mt-4 text-center">
      <p className="font-semibold">Connect your wallet</p>
      <p className="mt-1 text-sm text-slate-500">{why ?? 'Connect MetaMask (top right) to continue.'}</p>
    </div>
  )
}
