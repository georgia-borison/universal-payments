import { useState } from 'react'
import { useConnection, useReadContract } from 'wagmi'
import { decodeEventLog, keccak256, toHex } from 'viem'
import { RequireWallet } from '../App'
import { SimulatedBadge } from '../components/SimulatedBadge'
import { TxStatus } from '../components/TxStatus'
import { uusd } from '../lib/contracts'
import { CHARGEBACK_PRONE, parseUsd, RAIL_COLORS, SOURCES, usd } from '../lib/format'
import { useTx } from '../lib/tx'

const OPTIONS = [0, 1, 2, 3, 4, 6] // Zelle, Venmo, PayPal, Cash App, Bank, Card

export default function AddMoney() {
  return (
    <RequireWallet why="Connect to add money to your Universal wallet.">
      <AddMoneyInner />
    </RequireWallet>
  )
}

function AddMoneyInner() {
  const { address } = useConnection()
  const [source, setSource] = useState(1)
  const [amount, setAmount] = useState('50')
  const [requestId, setRequestId] = useState<bigint | null>(null)
  const tx = useTx()
  const parsed = parseUsd(amount)

  async function submit() {
    if (!parsed) return
    // In production this is the partner bank's deposit id; here we make a random one.
    const depositRef = keccak256(toHex(`${address}-${Date.now()}-${Math.random()}`))
    const receipt = await tx.send('Request deposit', {
      ...uusd,
      functionName: 'requestMint',
      args: [address!, parsed, source, depositRef],
    })
    if (!receipt) return
    for (const log of receipt.logs) {
      try {
        const ev = decodeEventLog({ abi: uusd.abi, ...log })
        if (ev.eventName === 'MintRequested') setRequestId(ev.args.id)
      } catch {
        /* not ours */
      }
    }
  }

  return (
    <div className="space-y-4 pt-2">
      <h1 className="text-xl font-bold">Add money</h1>
      <SimulatedBadge>
        No real money moves. In production you would send dollars from your app of choice to our partner bank, and the bank
        backend opens this mint request automatically.
      </SimulatedBadge>

      <section className="card space-y-4">
        <div>
          <span className="label">From</span>
          <div className="grid grid-cols-3 gap-2">
            {OPTIONS.map((i) => (
              <button
                key={i}
                onClick={() => setSource(i)}
                className={`rounded-xl px-2 py-2.5 text-sm font-semibold ring-1 transition ${source === i ? `${RAIL_COLORS[SOURCES[i]]} text-white ring-transparent` : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
              >
                {SOURCES[i]}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {CHARGEBACK_PRONE.has(source)
              ? `⚠ ${SOURCES[source]} payments can be charged back, so these funds are held briefly after minting.`
              : `✓ ${SOURCES[source]} deposits are final, so funds are spendable right after minting.`}
          </p>
        </div>
        <div>
          <label className="label" htmlFor="amt">Amount (USD)</label>
          <input id="amt" className="input text-2xl font-semibold" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <button className="btn" disabled={!parsed || tx.busy} onClick={submit}>
          Add {parsed ? usd(parsed) : ''} from {SOURCES[source]}
        </button>
        <TxStatus state={tx.state} />
      </section>

      {requestId !== null && <RequestProgress id={requestId} />}
    </div>
  )
}

/** Live "pending approvals 1/2" tracker for a mint request. */
export function RequestProgress({ id }: { id: bigint }) {
  const req = useReadContract({ ...uusd, functionName: 'getMintRequest', args: [id], query: { refetchInterval: 2_000 } })
  const threshold = useReadContract({ ...uusd, functionName: 'mintThreshold' })
  if (!req.data || threshold.data === undefined) return null
  const r = req.data
  const t = threshold.data
  const executed = r.status === 2
  const rejected = r.status === 3

  return (
    <section className="card">
      <p className="label">Mint request #{id.toString()}</p>
      <p className="text-lg font-semibold">
        {usd(r.amount)} from {SOURCES[r.source]}
      </p>
      <div className="mt-3 flex gap-2">
        {Array.from({ length: t }).map((_, i) => (
          <div key={i} className={`h-2 flex-1 rounded-full ${i < r.approvals ? 'bg-emerald-500' : 'bg-slate-200'}`} />
        ))}
      </div>
      <p className="mt-2 text-sm">
        {executed && '✓ Approved by independent keys. UUSD minted to your wallet.'}
        {rejected && '✕ Rejected by an approver. No tokens were minted.'}
        {!executed && !rejected && (
          <>
            ⏳ Pending approvals <span className="font-semibold">{r.approvals}/{t}</span>. Waiting for approvers in the Admin console.
          </>
        )}
      </p>
    </section>
  )
}
