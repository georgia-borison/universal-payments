import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useConnection, usePublicClient, useReadContract, useReadContracts } from 'wagmi'
import { deployment } from '../config'
import { isAddress, keccak256, type Address, type Hex } from 'viem'
import { RequireWallet } from '../App'
import { TxStatus } from '../components/TxStatus'
import { nameOf } from '../addressBook'
import { attestor, uusd } from '../lib/contracts'
import { parseUsd, short, SOURCES, usd } from '../lib/format'
import { useTx } from '../lib/tx'

const ROLES = {
  admin: '0x0000000000000000000000000000000000000000000000000000000000000000',
  approver: keccak256(new TextEncoder().encode('MINT_APPROVER_ROLE')),
  compliance: keccak256(new TextEncoder().encode('COMPLIANCE_ROLE')),
} as const

export default function Admin() {
  return (
    <RequireWallet why="Connect an approver, compliance or admin wallet.">
      <AdminInner />
    </RequireWallet>
  )
}

function AdminInner() {
  const { address } = useConnection()
  const roles = useReadContracts({
    contracts: Object.values(ROLES).map((r) => ({ ...uusd, functionName: 'hasRole' as const, args: [r, address!] as const })),
  })
  const [isAdmin, isApprover, isCompliance] = (roles.data ?? []).map((r) => r.result === true)

  return (
    <div className="space-y-4 pt-2">
      <h1 className="text-xl font-bold">Issuer console</h1>
      <div className="flex flex-wrap gap-2 text-xs">
        <RoleBadge on={isApprover} label="Mint approver" />
        <RoleBadge on={isCompliance} label="Compliance" />
        <RoleBadge on={isAdmin} label="Admin" />
      </div>
      <MintQueue canApprove={isApprover} />
      <Compliance enabled={isCompliance} />
      <TeamRoles enabled={isAdmin} />
      <AdminControls enabled={isAdmin} />
      <PublishAttestation enabled={isAdmin} />
    </div>
  )
}

/** Admin adds or removes teammates as mint approvers / compliance, and sets the approval threshold. */
function TeamRoles({ enabled }: { enabled: boolean }) {
  const client = usePublicClient()
  const tx = useTx()
  const [who, setWho] = useState('')
  const [role, setRole] = useState<'approver' | 'compliance'>('approver')
  const [threshold, setThreshold] = useState('')
  const valid = isAddress(who)
  const approverCount = useReadContract({ ...uusd, functionName: 'approverCount', query: { refetchInterval: 4_000 } })
  const mintThreshold = useReadContract({ ...uusd, functionName: 'mintThreshold', query: { refetchInterval: 4_000 } })

  // Everyone ever granted a role, from RoleGranted events; then keep only current holders.
  const members = useQuery({
    queryKey: ['role-members'],
    enabled: !!client,
    refetchInterval: 6_000,
    queryFn: async () => {
      const logs = await client!.getContractEvents({ ...uusd, eventName: 'RoleGranted', fromBlock: BigInt(deployment!.deployBlock) })
      const pairs = [...new Map(logs.map((l) => [`${l.args.role}-${l.args.account}`, l.args])).values()]
      const current = await Promise.all(
        pairs.map(async (p) => ((await client!.readContract({ ...uusd, functionName: 'hasRole', args: [p.role!, p.account!] })) ? p : null)),
      )
      return current.filter((p) => p !== null)
    },
  })
  const holders = (r: Hex) => (members.data ?? []).filter((m) => m.role === r).map((m) => m.account!)

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Team roles</h2>
        <p className="text-xs text-slate-500">
          Mints need <span className="font-semibold">{mintThreshold.data ?? '…'}</span> of{' '}
          <span className="font-semibold">{approverCount.data?.toString() ?? '…'}</span> approvers. Each role is a separate key.
        </p>
      </div>
      <dl className="space-y-1 text-xs">
        {(
          [
            ['Admin', ROLES.admin],
            ['Mint approvers', ROLES.approver],
            ['Compliance', ROLES.compliance],
          ] as const
        ).map(([label, r]) => (
          <div key={label} className="flex gap-2">
            <dt className="w-28 shrink-0 text-slate-500">{label}</dt>
            <dd className="font-medium">{holders(r).map((a) => nameOf(a) ?? short(a)).join(', ') || '…'}</dd>
          </div>
        ))}
      </dl>
      <input className="input font-mono text-sm" placeholder="Teammate's 0x… address" value={who} onChange={(e) => setWho(e.target.value.trim())} />
      <div className="flex gap-2">
        <select className="input py-2" value={role} onChange={(e) => setRole(e.target.value as 'approver' | 'compliance')}>
          <option value="approver">Mint approver</option>
          <option value="compliance">Compliance</option>
        </select>
        <button className="btn-secondary shrink-0" disabled={!enabled || !valid || tx.busy} onClick={() => tx.send('Grant role', { ...uusd, functionName: 'grantRole', args: [ROLES[role], who as Address] })}>
          Grant
        </button>
        <button className="btn-secondary shrink-0" disabled={!enabled || !valid || tx.busy} onClick={() => tx.send('Revoke role', { ...uusd, functionName: 'revokeRole', args: [ROLES[role], who as Address] })}>
          Revoke
        </button>
      </div>
      <div className="flex gap-2">
        <input className="input py-2" inputMode="numeric" placeholder={`Approvals required (1–${approverCount.data ?? '…'})`} value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ''))} />
        <button className="btn-secondary shrink-0" disabled={!enabled || !threshold || tx.busy} onClick={() => tx.send('Set threshold', { ...uusd, functionName: 'setMintThreshold', args: [Number(threshold)] })}>
          Set threshold
        </button>
      </div>
      {!enabled && <p className="text-xs text-slate-500">Only the admin can change roles.</p>}
      <TxStatus state={tx.state} />
    </section>
  )
}

function RoleBadge({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={`rounded-full px-2.5 py-1 font-semibold ring-1 ${on ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-slate-100 text-slate-400 ring-slate-200 line-through'}`}>
      {label}
    </span>
  )
}

function MintQueue({ canApprove }: { canApprove: boolean }) {
  const { address } = useConnection()
  const tx = useTx()
  const count = useReadContract({ ...uusd, functionName: 'mintRequestCount', query: { refetchInterval: 3_000 } })
  const threshold = useReadContract({ ...uusd, functionName: 'mintThreshold' })
  const n = Number(count.data ?? 0n)
  const ids = Array.from({ length: Math.min(n, 15) }, (_, i) => BigInt(n - 1 - i))
  const reqs = useReadContracts({
    contracts: ids.flatMap((id) => [
      { ...uusd, functionName: 'getMintRequest' as const, args: [id] as const },
      { ...uusd, functionName: 'hasApproved' as const, args: [id, address!] as const },
    ]),
    query: { refetchInterval: 3_000 },
  })
  const rows = ids.map((id, i) => ({
    id,
    r: reqs.data?.[i * 2]?.result as
      | { recipient: Address; amount: bigint; source: number; depositRef: Hex; approvals: number; status: number }
      | undefined,
    mine: reqs.data?.[i * 2 + 1]?.result === true,
  }))
  const pending = rows.filter((x) => x.r?.status === 1)
  const done = rows.filter((x) => x.r && x.r.status !== 1).slice(0, 5)

  return (
    <section className="card">
      <h2 className="font-semibold">Mint requests</h2>
      <p className="text-xs text-slate-500">
        Each mint needs {threshold.data ?? '…'} independent approvals. In production this would be a Safe multisig signing for the
        partner bank after it confirms the deposit.
      </p>
      {pending.length === 0 && <p className="mt-3 text-sm text-slate-400">No pending requests.</p>}
      <ul className="mt-2 space-y-2">
        {pending.map(({ id, r, mine }) => (
          <li key={id.toString()} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {usd(r!.amount)} via {SOURCES[r!.source]}
                </p>
                <p className="text-xs text-slate-500">
                  #{id.toString()} to {nameOf(r!.recipient) ?? short(r!.recipient)} · deposit ref {r!.depositRef.slice(0, 10)}…
                </p>
              </div>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                {r!.approvals}/{threshold.data}
              </span>
            </div>
            <div className="mt-2 flex gap-2">
              <button
                className="btn py-2 text-sm"
                disabled={!canApprove || mine || tx.busy}
                onClick={() => tx.send(`Approve mint #${id}`, { ...uusd, functionName: 'approveMint', args: [id] })}
              >
                {mine ? 'You approved ✓' : 'Approve'}
              </button>
              <button
                className="btn-secondary px-4"
                disabled={!canApprove || tx.busy}
                onClick={() => tx.send(`Reject mint #${id}`, { ...uusd, functionName: 'rejectMint', args: [id] })}
              >
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!canApprove && pending.length > 0 && <p className="mt-2 text-xs text-slate-500">This wallet is not a mint approver.</p>}
      <TxStatus state={tx.state} />
      {done.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-2">
          <p className="label">Recent</p>
          {done.map(({ id, r }) => (
            <p key={id.toString()} className="text-xs text-slate-500">
              #{id.toString()} {usd(r!.amount)} via {SOURCES[r!.source]} to {nameOf(r!.recipient) ?? short(r!.recipient)} ·{' '}
              {r!.status === 2 ? '✓ minted' : '✕ rejected'}
            </p>
          ))}
        </div>
      )}
    </section>
  )
}

function Compliance({ enabled }: { enabled: boolean }) {
  const [who, setWho] = useState('')
  const tx = useTx()
  const valid = isAddress(who)
  const frozen = useReadContract({ ...uusd, functionName: 'isFrozen', args: [who as Address], query: { enabled: valid, refetchInterval: 3_000 } })

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Compliance: freeze an address</h2>
        <p className="text-xs text-slate-500">GENIUS Act: the issuer must be able to freeze funds under a lawful order.</p>
      </div>
      <input className="input font-mono text-sm" placeholder="0x… address" value={who} onChange={(e) => setWho(e.target.value.trim())} />
      {valid && (
        <p className="text-sm">
          {nameOf(who) ?? short(who)} is{' '}
          <span className={frozen.data ? 'font-semibold text-rose-600' : 'font-semibold text-emerald-600'}>{frozen.data ? 'FROZEN' : 'active'}</span>
        </p>
      )}
      <div className="flex gap-2">
        <button className="btn bg-rose-600 py-2 text-sm hover:bg-rose-700" disabled={!enabled || !valid || frozen.data || tx.busy} onClick={() => tx.send('Freeze', { ...uusd, functionName: 'freeze', args: [who as Address] })}>
          Freeze
        </button>
        <button className="btn bg-slate-700 py-2 text-sm hover:bg-slate-800" disabled={!enabled || !valid || !frozen.data || tx.busy} onClick={() => tx.send('Unfreeze', { ...uusd, functionName: 'unfreeze', args: [who as Address] })}>
          Unfreeze
        </button>
      </div>
      {!enabled && <p className="text-xs text-slate-500">This wallet does not have the compliance role.</p>}
      <TxStatus state={tx.state} />
    </section>
  )
}

function AdminControls({ enabled }: { enabled: boolean }) {
  const tx = useTx()
  const paused = useReadContract({ ...uusd, functionName: 'paused', query: { refetchInterval: 3_000 } })
  const hold = useReadContract({ ...uusd, functionName: 'holdingPeriod' })
  const [secs, setSecs] = useState('')

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Admin</h2>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Emergency pause</p>
          <p className="text-xs text-slate-500">{paused.data ? '⏸ Paused: all transfers, mints and cash-outs stopped' : '▶ Running normally'}</p>
        </div>
        <button
          className={`btn w-auto py-2 text-sm ${paused.data ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-500 hover:bg-amber-600'}`}
          disabled={!enabled || tx.busy}
          onClick={() => tx.send(paused.data ? 'Unpause' : 'Pause', { ...uusd, functionName: paused.data ? 'unpause' : 'pause' })}
        >
          {paused.data ? 'Unpause' : 'Pause'}
        </button>
      </div>
      <div>
        <p className="text-sm font-medium">Holding period for chargeback-prone deposits</p>
        <p className="text-xs text-slate-500">Currently {hold.data !== undefined ? `${hold.data.toString()} seconds` : '…'} (Venmo, PayPal, Cash App, card)</p>
        <div className="mt-2 flex gap-2">
          <input className="input py-2" inputMode="numeric" placeholder="seconds, e.g. 120" value={secs} onChange={(e) => setSecs(e.target.value.replace(/\D/g, ''))} />
          <button className="btn-secondary shrink-0" disabled={!enabled || !secs || tx.busy} onClick={() => tx.send('Set holding period', { ...uusd, functionName: 'setHoldingPeriod', args: [BigInt(secs)] })}>
            Update
          </button>
        </div>
      </div>
      {!enabled && <p className="text-xs text-slate-500">This wallet is not the admin.</p>}
      <TxStatus state={tx.state} />
    </section>
  )
}

function PublishAttestation({ enabled }: { enabled: boolean }) {
  const tx = useTx()
  const [period, setPeriod] = useState('2026-12')
  const [cash, setCash] = useState('15000')
  const [tbills, setTbills] = useState('8000')
  const [repos, setRepos] = useState('2000')
  const [uri, setUri] = useState('')
  const [file, setFile] = useState<{ name: string; hash: Hex } | null>(null)
  const parts = [cash, tbills, repos].map((v) => (v.trim() === '0' ? 0n : parseUsd(v)))
  const valid = !!period && !!file && parts.every((p) => p !== null)

  async function onFile(f?: File) {
    if (!f) return setFile(null)
    setFile({ name: f.name, hash: keccak256(new Uint8Array(await f.arrayBuffer())) })
  }

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Publish monthly reserve attestation</h2>
        <p className="text-xs text-slate-500">The report PDF is hashed in your browser. Only its fingerprint goes on chain.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Period" value={period} onChange={setPeriod} />
        <Field label="Cash (USD)" value={cash} onChange={setCash} />
        <Field label="T-bills (USD)" value={tbills} onChange={setTbills} />
        <Field label="Repos (USD)" value={repos} onChange={setRepos} />
      </div>
      <div>
        <span className="label">Auditor report (PDF)</span>
        <input type="file" accept=".pdf,application/pdf" className="block w-full text-sm" onChange={(e) => onFile(e.target.files?.[0])} />
        {file && <p className="mt-1 font-mono text-[11px] text-slate-500">{file.name} → {file.hash.slice(0, 22)}…</p>}
      </div>
      <Field label="Report link (optional)" value={uri} onChange={setUri} />
      <button
        className="btn"
        disabled={!enabled || !valid || tx.busy}
        onClick={() => tx.send('Publish attestation', { ...attestor, functionName: 'publishAttestation', args: [period, parts[0]!, parts[1]!, parts[2]!, file!.hash, uri] })}
      >
        Publish attestation
      </button>
      {!enabled && <p className="text-xs text-slate-500">Only the admin can publish attestations.</p>}
      <TxStatus state={tx.state} />
    </section>
  )
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input py-2" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
