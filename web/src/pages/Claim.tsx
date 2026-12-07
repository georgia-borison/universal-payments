import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useConnection, usePublicClient, useReadContract } from 'wagmi'
import { isHex, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ConnectButton } from '../components/ConnectButton'
import { TxStatus } from '../components/TxStatus'
import { nameOf } from '../addressBook'
import { useNow } from '../hooks'
import { escrow } from '../lib/contracts'
import { short, usd } from '../lib/format'
import { useTx } from '../lib/tx'

/** Reads `#id=…&k=…` from the link. The fragment is never sent to any server. */
function parseLink(): { id: bigint; key: Hex } | null {
  const p = new URLSearchParams(window.location.hash.slice(1))
  const id = p.get('id')
  const key = p.get('k')
  if (!id || !/^\d+$/.test(id) || !key || !isHex(key) || key.length !== 66) return null
  return { id: BigInt(id), key: key as Hex }
}

export default function Claim() {
  const link = useMemo(parseLink, [])
  if (!link) {
    return (
      <div className="card mt-6 text-center">
        <p className="font-semibold">This claim link looks incomplete.</p>
        <p className="mt-1 text-sm text-slate-500">Ask your friend to copy the whole link again.</p>
      </div>
    )
  }
  return <ClaimInner id={link.id} claimKey={link.key} />
}

function ClaimInner({ id, claimKey }: { id: bigint; claimKey: Hex }) {
  const { address, isConnected } = useConnection()
  const client = usePublicClient()
  const now = useNow()
  const tx = useTx()
  const [done, setDone] = useState(false)
  const claim = useReadContract({ ...escrow, functionName: 'getClaim', args: [id], query: { refetchInterval: 4_000 } })
  const linkSigner = useMemo(() => privateKeyToAccount(claimKey), [claimKey])

  if (claim.isLoading) return <p className="mt-10 text-center text-sm text-slate-400">Loading payment…</p>
  if (!claim.data) return <div className="card mt-6 text-center font-semibold">We couldn't find this payment.</div>

  const c = claim.data
  const codeMatches = c.claimSigner.toLowerCase() === linkSigner.address.toLowerCase()
  const expired = now >= Number(c.expiresAt)
  const from = nameOf(c.sender) ?? short(c.sender)

  async function doClaim() {
    // Sign "claim #id for MY wallet" with the key from the link; a copied signature can't pay anyone else.
    const digest = await client!.readContract({ ...escrow, functionName: 'claimDigest', args: [id, address!] })
    const signature = await linkSigner.signMessage({ message: { raw: digest } })
    const ok = await tx.send('Claim payment', { ...escrow, functionName: 'claim', args: [id, signature] })
    if (ok) setDone(true)
  }

  return (
    <div className="space-y-4 pt-6">
      <section className="rounded-3xl bg-gradient-to-br from-brand-600 to-violet-700 p-6 text-center text-white shadow-lg">
        <p className="text-sm text-white/80">{from} sent you</p>
        <p className="mt-1 text-5xl font-bold">{usd(c.amount)}</p>
        {c.memo && <p className="mt-2 text-lg">“{c.memo}”</p>}
        <p className="mt-3 text-xs text-white/70">on Universal Payments · held safely in an on-chain escrow</p>
      </section>

      <section className="card space-y-3 text-sm">
        {c.status === 2 || done ? (
          <>
            <p className="text-center text-lg font-semibold">🎉 Claimed! Welcome to Universal.</p>
            <p className="text-center text-slate-600">
              The money is in your wallet. Pay friends for free, or cash out to Venmo, Zelle, PayPal or your bank.
            </p>
            <Link to="/" className="btn">Open my wallet</Link>
          </>
        ) : c.status === 3 ? (
          <p className="text-center font-semibold">This link expired and the money went back to {from}.</p>
        ) : !codeMatches ? (
          <p className="text-center font-semibold text-rose-700">This link's code doesn't match the payment. Ask {from} to resend it.</p>
        ) : expired ? (
          <p className="text-center font-semibold">This link expired. {from} can send you a new one.</p>
        ) : !isConnected ? (
          <>
            <p className="text-center">Connect a wallet to claim. New to crypto? Install MetaMask, create a wallet, then come back to this link.</p>
            <div className="flex justify-center"><ConnectButton /></div>
          </>
        ) : (
          <>
            <p className="text-center text-slate-600">
              Claiming to <span className="font-semibold">{nameOf(address) ?? short(address)}</span>
            </p>
            <button className="btn" disabled={tx.busy} onClick={doClaim}>Claim {usd(c.amount)}</button>
          </>
        )}
        <TxStatus state={tx.state} />
      </section>
    </div>
  )
}
