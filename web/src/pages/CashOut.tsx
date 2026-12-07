import { useState } from 'react'
import { keccak256, toBytes } from 'viem'
import { RequireWallet } from '../App'
import { SimulatedBadge } from '../components/SimulatedBadge'
import { TxStatus } from '../components/TxStatus'
import { useBalances } from '../hooks'
import { uusd } from '../lib/contracts'
import { parseUsd, RAIL_COLORS, RAILS, usd } from '../lib/format'
import { useTx } from '../lib/tx'

const PLACEHOLDER: Record<string, string> = {
  Zelle: 'email or phone on Zelle',
  Venmo: '@venmo-username',
  PayPal: 'PayPal email',
  'Cash App': '$cashtag',
  Bank: 'account nickname, e.g. Chase ••1234',
}

/** Hash the handle in the browser: only this hash ever goes on chain. */
export const hashHandle = (handle: string) => keccak256(toBytes(handle.trim().toLowerCase()))

export default function CashOut() {
  return (
    <RequireWallet why="Connect to cash out your UUSD.">
      <CashOutInner />
    </RequireWallet>
  )
}

function CashOutInner() {
  const [rail, setRail] = useState(0)
  const [handle, setHandle] = useState('')
  const [amount, setAmount] = useState('')
  const [sent, setSent] = useState<{ amount: string; handle: string; rail: string } | null>(null)
  const { spendable } = useBalances()
  const tx = useTx()
  const parsed = parseUsd(amount)
  const hash = handle.trim() ? hashHandle(handle) : null

  async function submit() {
    if (!parsed || !hash) return
    setSent(null)
    const ok = await tx.send('Cash out', { ...uusd, functionName: 'cashOut', args: [parsed, rail, hash] })
    if (ok) {
      setSent({ amount: usd(parsed), handle: handle.trim(), rail: RAILS[rail] })
      setAmount('')
    }
  }

  return (
    <div className="space-y-4 pt-2">
      <h1 className="text-xl font-bold">Cash out</h1>
      <SimulatedBadge>
        Your UUSD is burned on chain for real. The payout to {RAILS[rail]} is simulated: in production our partner bank
        sees the burn event and sends the dollars.
      </SimulatedBadge>

      <section className="card space-y-4">
        <div>
          <span className="label">Send to</span>
          <div className="grid grid-cols-5 gap-1.5">
            {RAILS.map((r, i) => (
              <button
                key={r}
                onClick={() => setRail(i)}
                className={`rounded-xl px-1 py-2.5 text-xs font-semibold ring-1 transition ${rail === i ? `${RAIL_COLORS[r]} text-white ring-transparent` : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="handle">{RAILS[rail]} handle</label>
          <input id="handle" className="input" placeholder={PLACEHOLDER[RAILS[rail]]} value={handle} onChange={(e) => setHandle(e.target.value)} />
          {hash && (
            <p className="mt-1 text-[11px] text-slate-500">
              🔒 Only this hash goes on chain: <span className="font-mono">{hash.slice(0, 18)}…</span>
            </p>
          )}
        </div>
        <div>
          <label className="label" htmlFor="camt">Amount</label>
          <div className="flex gap-2">
            <input id="camt" className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <button className="btn-secondary shrink-0" onClick={() => spendable && setAmount((Number(spendable) / 1e6).toFixed(2))}>
              Max
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">Spendable: {usd(spendable)}</p>
        </div>
        <button className="btn" disabled={!parsed || !hash || tx.busy} onClick={submit}>
          Cash out {parsed ? usd(parsed) : ''} to {RAILS[rail]}
        </button>
        <TxStatus state={tx.state} />
      </section>

      {sent && (
        <section className="card text-center">
          <p className="text-3xl">💸</p>
          <p className="mt-1 text-lg font-semibold">
            Sent {sent.amount} to {sent.handle} via {sent.rail}
          </p>
          <p className="mt-1 text-sm text-amber-700">(simulated payout by partner bank)</p>
          <p className="mt-2 text-xs text-slate-500">
            {sent.amount} of UUSD was burned, so total supply fell by the same amount the bank pays out from reserves.
          </p>
        </section>
      )}
    </div>
  )
}
