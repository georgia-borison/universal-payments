import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useConnection, useReadContract } from 'wagmi'
import { RequireWallet } from '../App'
import { Feed } from '../components/Feed'
import { useBalances, useNow } from '../hooks'
import { uusd } from '../lib/contracts'
import { countdown, usd } from '../lib/format'

export default function Wallet() {
  return (
    <RequireWallet why="Connect to see your Universal USD balance and activity.">
      <WalletInner />
    </RequireWallet>
  )
}

function WalletInner() {
  const { address } = useConnection()
  const { balance, spendable, lockedAmount, lockedUntil, frozen, refetch } = useBalances()
  const paused = useReadContract({ ...uusd, functionName: 'paused', query: { refetchInterval: 5_000 } })
  const now = useNow()
  const secondsLeft = lockedUntil - now
  const isLocked = !!lockedAmount && lockedAmount > 0n && secondsLeft > 0

  // When the hold expires, refresh so the spendable balance updates right away.
  useEffect(() => {
    if (lockedUntil && secondsLeft === 0) refetch()
  }, [secondsLeft, lockedUntil, refetch])

  return (
    <div className="space-y-4 pt-2">
      <section className="rounded-3xl bg-gradient-to-br from-brand-600 to-violet-700 p-5 text-white shadow-lg">
        <p className="text-xs font-medium tracking-wide text-white/70 uppercase">Universal USD balance</p>
        <p className="mt-1 text-4xl font-bold tracking-tight">{usd(balance)}</p>
        <p className="mt-1 text-sm text-white/80">Spendable now: {usd(spendable)}</p>
        {isLocked && (
          <div className="mt-3 rounded-xl bg-white/15 p-3 text-sm">
            🔒 {usd(lockedAmount)} on hold for <span className="font-semibold tabular-nums">{countdown(secondsLeft)}</span>
            <p className="mt-0.5 text-xs text-white/70">
              Venmo, PayPal, Cash App and card deposits can be charged back, so new funds wait out a short holding period.
            </p>
          </div>
        )}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm font-semibold">
          <Link to="/add" className="rounded-xl bg-white/15 py-2 hover:bg-white/25">Add</Link>
          <Link to="/pay" className="rounded-xl bg-white/15 py-2 hover:bg-white/25">Pay</Link>
          <Link to="/cashout" className="rounded-xl bg-white/15 py-2 hover:bg-white/25">Cash out</Link>
        </div>
      </section>

      {frozen && (
        <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900 ring-1 ring-rose-200">
          ⛔ This account is frozen by compliance. It cannot send, receive or cash out.
        </div>
      )}
      {paused.data && (
        <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          ⏸ Universal Payments is paused by the admin. Transfers resume when it is unpaused.
        </div>
      )}

      <section className="card">
        <h2 className="text-sm font-semibold">Activity</h2>
        <p className="text-xs text-slate-500">Read live from Arbitrum events. Free, instant app-to-app transfers.</p>
        <Feed address={address!} />
      </section>
    </div>
  )
}
