import { useState } from 'react'
import { useReadContract } from 'wagmi'
import { keccak256 } from 'viem'
import { attestor, escrow, uusd } from '../lib/contracts'
import { codeUrl, isLocal } from '../config'
import { usd } from '../lib/format'

export default function Transparency() {
  const por = useReadContract({ ...attestor, functionName: 'proofOfReserves', query: { refetchInterval: 4_000 } })
  const latest = useReadContract({ ...attestor, functionName: 'latestAttestation', query: { refetchInterval: 10_000 } })
  const count = useReadContract({ ...attestor, functionName: 'attestationCount' })
  const [check, setCheck] = useState<'match' | 'nomatch' | null>(null)

  const [reserves, supply, ratioBps, backed] = por.data ?? []
  const a = latest.data
  const ratio =
    ratioBps === undefined
      ? '…'
      : supply === 0n
        ? '∞'
        : ratioBps >= 100_000n // 1,000%+ (tiny testnet supply): a multiple reads better than a huge percentage
          ? `${Math.floor(Number(ratioBps) / 10_000).toLocaleString('en-US')}× covered`
          : `${(Number(ratioBps) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
  const total = a ? Number(a.totalReserves) || 1 : 1
  const pct = (v?: bigint) => (v ? (Number(v) / total) * 100 : 0)

  async function verify(f?: File) {
    if (!f || !a) return
    const h = keccak256(new Uint8Array(await f.arrayBuffer()))
    setCheck(h === a.reportHash ? 'match' : 'nomatch')
  }

  return (
    <div className="space-y-4 pt-2">
      <h1 className="text-xl font-bold">Proof of reserves</h1>

      <section className={`rounded-3xl p-5 text-white shadow-lg ${backed === false ? 'bg-rose-600' : 'bg-gradient-to-br from-emerald-600 to-teal-700'}`}>
        <p className="text-xs font-medium tracking-wide text-white/75 uppercase">Collateralization</p>
        <p className="mt-1 text-4xl font-bold">{ratio}</p>
        <p className="mt-1 text-sm text-white/85">
          {backed === undefined ? 'Checking…' : backed ? '✓ Every UUSD is backed by attested reserves' : '✕ Supply exceeds attested reserves'}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-white/15 p-3">
            <p className="text-white/70">Reserves (attested)</p>
            <p className="text-lg font-semibold">{usd(reserves)}</p>
          </div>
          <div className="rounded-xl bg-white/15 p-3">
            <p className="text-white/70">UUSD supply (live)</p>
            <p className="text-lg font-semibold">{usd(supply)}</p>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-white/70">
          Computed on chain by <code>proofOfReserves()</code>: anyone can call it. Supply rises only through multi-key mints and
          falls with every cash-out burn.
        </p>
      </section>

      {a && (
        <section className="card space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Attestation {a.period}</h2>
            <span className="text-xs text-slate-500">#{count.data?.toString()} · {new Date(Number(a.publishedAt) * 1000).toLocaleString()}</span>
          </div>
          <div className="flex h-3 overflow-hidden rounded-full">
            <div className="bg-emerald-500" style={{ width: `${pct(a.cash)}%` }} />
            <div className="bg-sky-500" style={{ width: `${pct(a.tBills)}%` }} />
            <div className="bg-violet-500" style={{ width: `${pct(a.repos)}%` }} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <Stat color="bg-emerald-500" label="Cash" value={usd(a.cash)} />
            <Stat color="bg-sky-500" label="T-bills" value={usd(a.tBills)} />
            <Stat color="bg-violet-500" label="Repos" value={usd(a.repos)} />
          </dl>
          <div className="text-xs">
            <p className="label">Auditor report hash</p>
            <p className="font-mono break-all text-slate-700">{a.reportHash}</p>
            {a.reportURI && (
              <a href={a.reportURI} target="_blank" rel="noreferrer" className="mt-1 inline-block text-brand-600 underline">
                Open report ↗
              </a>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs ring-1 ring-slate-200">
            <p className="font-medium">Check a report PDF against the chain</p>
            <input type="file" accept=".pdf,application/pdf" className="mt-1 block w-full" onChange={(e) => verify(e.target.files?.[0])} />
            {check === 'match' && <p className="mt-1 font-semibold text-emerald-700">✓ Matches the attested hash</p>}
            {check === 'nomatch' && <p className="mt-1 font-semibold text-rose-700">✕ Does not match. This is not the attested report.</p>}
          </div>
          <p className="text-[11px] text-slate-400">
            Reserves are reported monthly by the issuer. No interest is paid to holders; reserve yield funds the business.
          </p>
        </section>
      )}

      <section className="card">
        <h2 className="font-semibold">Smart contracts</h2>
        <p className="text-xs text-slate-500">{isLocal ? 'Local rehearsal chain: no explorer.' : 'Verified source code on Arbiscan.'}</p>
        <ul className="mt-2 space-y-2 text-sm">
          <ContractRow name="UUSD token" addr={uusd.address} />
          <ContractRow name="Reserve attestor" addr={attestor.address} />
          <ContractRow name="Claim escrow" addr={escrow.address} />
        </ul>
      </section>
    </div>
  )
}

function Stat({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1 text-xs text-slate-500">
        <span className={`h-2 w-2 rounded-full ${color}`} />
        {label}
      </dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  )
}

function ContractRow({ name, addr }: { name: string; addr: string }) {
  const url = codeUrl(addr)
  return (
    <li className="flex items-center justify-between gap-2">
      <span>{name}</span>
      {url ? (
        <a className="font-mono text-xs text-brand-600 hover:underline" href={url} target="_blank" rel="noreferrer">
          {addr.slice(0, 8)}…{addr.slice(-6)} ↗
        </a>
      ) : (
        <span className="font-mono text-xs text-slate-500">{addr.slice(0, 8)}…{addr.slice(-6)}</span>
      )}
    </li>
  )
}
