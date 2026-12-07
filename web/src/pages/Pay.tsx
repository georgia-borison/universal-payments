import { useState } from 'react'
import { useConnection, useReadContract, useReadContracts } from 'wagmi'
import { decodeEventLog, isAddress, type Address } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { RequireWallet } from '../App'
import { TxStatus } from '../components/TxStatus'
import { CONTACTS, nameOf } from '../addressBook'
import { useBalances, useNow } from '../hooks'
import { escrow, uusd } from '../lib/contracts'
import { countdown, parseUsd, short, usd } from '../lib/format'
import { useTx } from '../lib/tx'

const LINKS_KEY = 'universal:claim-links'
type SavedLink = { id: string; url: string; amount: string; memo: string }
const loadLinks = (): SavedLink[] => JSON.parse(localStorage.getItem(LINKS_KEY) ?? '[]')

export default function Pay() {
  return (
    <RequireWallet why="Connect to pay friends or send a claim link.">
      <PayInner />
    </RequireWallet>
  )
}

function PayInner() {
  const [mode, setMode] = useState<'direct' | 'link'>('direct')
  const { spendable } = useBalances()
  return (
    <div className="space-y-4 pt-2">
      <h1 className="text-xl font-bold">Pay</h1>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1 text-sm font-semibold">
        <button className={`rounded-lg py-2 ${mode === 'direct' ? 'bg-white shadow-sm' : 'text-slate-600'}`} onClick={() => setMode('direct')}>
          Friend on Universal
        </button>
        <button className={`rounded-lg py-2 ${mode === 'link' ? 'bg-white shadow-sm' : 'text-slate-600'}`} onClick={() => setMode('link')}>
          Not on Universal yet
        </button>
      </div>
      <p className="text-xs text-slate-500">Spendable: {usd(spendable)} · app-to-app transfers are free and settle in seconds</p>
      {mode === 'direct' ? <DirectPay /> : <ClaimLinkPay />}
      <MyLinks />
    </div>
  )
}

function DirectPay() {
  const { address } = useConnection()
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [memo, setMemo] = useState('')
  const tx = useTx()
  const parsed = parseUsd(amount)
  const memoBytes = new TextEncoder().encode(memo).length
  const valid = isAddress(to) && !!parsed && memoBytes <= 64
  const contacts = CONTACTS.filter((c) => c.address.toLowerCase() !== address?.toLowerCase())

  async function submit() {
    const ok = await tx.send('Payment', { ...uusd, functionName: 'pay', args: [to as Address, parsed!, memo] })
    if (ok) {
      setAmount('')
      setMemo('')
    }
  }

  return (
    <section className="card space-y-4">
      {contacts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {contacts.map((c) => (
            <button key={c.address} onClick={() => setTo(c.address)} className={`chip ${to === c.address ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white ring-slate-200'}`}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      <div>
        <label className="label" htmlFor="to">To (wallet address)</label>
        <input id="to" className="input font-mono text-sm" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />
        {to && !isAddress(to) && <p className="mt-1 text-xs text-rose-600">That is not a valid address.</p>}
        {isAddress(to) && nameOf(to) && <p className="mt-1 text-xs text-slate-500">Paying {nameOf(to)}</p>}
      </div>
      <div className="grid grid-cols-5 gap-3">
        <div className="col-span-2">
          <label className="label" htmlFor="amt">Amount</label>
          <input id="amt" className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="col-span-3">
          <label className="label" htmlFor="memo">What's it for?</label>
          <input id="memo" className="input" placeholder="Pizza 🍕" value={memo} onChange={(e) => setMemo(e.target.value)} />
        </div>
      </div>
      {memoBytes > 64 && <p className="text-xs text-rose-600">Memo is too long ({memoBytes}/64 bytes).</p>}
      <p className="text-xs text-slate-400">Memos are public on chain. Keep them friendly, not sensitive.</p>
      <button className="btn" disabled={!valid || tx.busy} onClick={submit}>
        Pay {parsed ? usd(parsed) : ''} {isAddress(to) ? `to ${nameOf(to) ?? short(to)}` : ''}
      </button>
      <TxStatus state={tx.state} />
    </section>
  )
}

function ClaimLinkPay() {
  const { address } = useConnection()
  const [amount, setAmount] = useState('')
  const [memo, setMemo] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const tx = useTx()
  const allowance = useReadContract({ ...uusd, functionName: 'allowance', args: [address!, escrow.address] })
  const parsed = parseUsd(amount)
  const memoBytes = new TextEncoder().encode(memo).length

  async function submit() {
    if (!parsed) return
    setLink(null)
    if ((allowance.data ?? 0n) < parsed) {
      const ok = await tx.send('Allow escrow to hold the payment', { ...uusd, functionName: 'approve', args: [escrow.address, parsed] })
      if (!ok) return
    }
    // A throwaway key is the "claim code". Only its public address goes on chain.
    const key = generatePrivateKey()
    const signer = privateKeyToAccount(key).address
    const receipt = await tx.send('Create claim link', { ...escrow, functionName: 'createClaim', args: [parsed, signer, memo] })
    if (!receipt) return
    for (const log of receipt.logs) {
      try {
        const ev = decodeEventLog({ abi: escrow.abi, ...log })
        if (ev.eventName === 'ClaimCreated') {
          const url = `${window.location.origin}/claim#id=${ev.args.id}&k=${key}`
          setLink(url)
          localStorage.setItem(LINKS_KEY, JSON.stringify([{ id: ev.args.id.toString(), url, amount: usd(parsed), memo }, ...loadLinks()]))
        }
      } catch {
        /* not ours */
      }
    }
    setAmount('')
    setMemo('')
  }

  return (
    <section className="card space-y-4">
      <p className="text-sm text-slate-600">
        Your friend isn't on Universal yet? Lock the money in escrow and text them a link. They open it, connect a wallet and
        claim, and that makes them a new user. Unclaimed after 7 days? You get it back.
      </p>
      <div className="grid grid-cols-5 gap-3">
        <div className="col-span-2">
          <label className="label" htmlFor="lamt">Amount</label>
          <input id="lamt" className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="col-span-3">
          <label className="label" htmlFor="lmemo">Memo</label>
          <input id="lmemo" className="input" placeholder="Concert tickets 🎟" value={memo} onChange={(e) => setMemo(e.target.value)} />
        </div>
      </div>
      <button className="btn" disabled={!parsed || memoBytes > 64 || tx.busy} onClick={submit}>
        Create claim link {parsed ? `for ${usd(parsed)}` : ''}
      </button>
      <TxStatus state={tx.state} />
      {link && (
        <div className="rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
          <p className="text-sm font-semibold text-emerald-900">Link ready. Send it by text, WhatsApp or email:</p>
          <p className="mt-2 rounded-lg bg-white p-2 font-mono text-[11px] break-all text-slate-700 ring-1 ring-emerald-200">{link}</p>
          <button
            className="btn-secondary mt-2 w-full"
            onClick={() => {
              navigator.clipboard.writeText(link)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? 'Copied ✓' : 'Copy link'}
          </button>
          <p className="mt-2 text-xs text-emerald-800">
            Anyone with this link can claim the money, so send it only to your friend. The code after # never leaves the browser.
          </p>
        </div>
      )}
    </section>
  )
}

/** Links this browser created, with their live status and a reclaim button once expired. */
function MyLinks() {
  const { address } = useConnection()
  const links = loadLinks()
  const now = useNow()
  const claims = useReadContracts({
    contracts: links.map((l) => ({ ...escrow, functionName: 'getClaim' as const, args: [BigInt(l.id)] as const })),
    query: { refetchInterval: 4_000 },
  })
  const tx = useTx()
  const mine = links
    .map((l, i) => ({ ...l, c: claims.data?.[i]?.result }))
    .filter((l) => l.c && l.c.sender.toLowerCase() === address?.toLowerCase())
  if (!mine.length) return null

  return (
    <section className="card">
      <h2 className="text-sm font-semibold">Your claim links</h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {mine.map(({ id, amount, memo, c, url }) => {
          const expired = now >= Number(c!.expiresAt)
          const status = c!.status === 2 ? `Claimed by ${nameOf(c!.claimedBy) ?? short(c!.claimedBy)}` : c!.status === 3 ? 'Returned to you' : expired ? 'Expired, unclaimed' : `Open · expires in ${countdown(Number(c!.expiresAt) - now)}`
          return (
            <li key={id} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {amount} {memo && <span className="text-slate-500">· {memo}</span>}
                </p>
                <p className="text-xs text-slate-500">{status}</p>
              </div>
              {c!.status === 1 && !expired && (
                <button className="btn-secondary" onClick={() => navigator.clipboard.writeText(url)}>Copy</button>
              )}
              {c!.status === 1 && expired && (
                <button className="btn-secondary" disabled={tx.busy} onClick={() => tx.send('Reclaim', { ...escrow, functionName: 'reclaim', args: [BigInt(id)] })}>
                  Reclaim
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <TxStatus state={tx.state} />
    </section>
  )
}
