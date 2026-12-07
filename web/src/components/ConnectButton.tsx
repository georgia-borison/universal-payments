import { useRef, useState } from 'react'
import { useConnect, useConnection, useDisconnect, useSwitchChain } from 'wagmi'
import { chain, isLocal } from '../config'
import { nameOf } from '../addressBook'
import { short } from '../lib/format'

export function ConnectButton() {
  const { address, isConnected, chainId, connector } = useConnection()
  const { connectAsync, connectors } = useConnect()
  const { disconnectAsync } = useDisconnect()
  const [open, setOpen] = useState(false)

  // Rehearsal only: switch between the local test accounts.
  async function connectWith(id: string) {
    setOpen(false)
    const c = connectors.find((x) => x.id === id)
    if (!c) return
    if (isConnected) await disconnectAsync()
    await connectAsync({ connector: c, chainId: chain.id }).catch(() => {})
  }

  if (isLocal) {
    // Rehearsal chain: pick which test account you are.
    return (
      <div className="relative">
        <button className="chip bg-white ring-slate-200 hover:bg-slate-50" onClick={() => setOpen(!open)}>
          {isConnected ? (nameOf(address) ?? short(address)) : 'Pick account'} ▾
        </button>
        {open && (
          <div className="absolute right-0 z-20 mt-2 w-56 rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-200">
            {connectors.map((c) => (
              <button
                key={c.id}
                onClick={() => connectWith(c.id)}
                className={`block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 ${connector?.id === c.id ? 'font-semibold text-brand-700' : ''}`}
              >
                {c.name.replace(' (local test account)', '')}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (isConnected) {
    return (
      <div className="flex items-center gap-2">
        {chainId !== chain.id && <SwitchNetwork />}
        <button className="chip flex items-center gap-1.5 whitespace-nowrap bg-white ring-slate-200 hover:bg-slate-50" onClick={() => disconnectAsync()} title="Click to disconnect">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          {nameOf(address) ?? short(address)}
        </button>
      </div>
    )
  }

  return <ConnectMetaMask />
}

/** Wallet errors arrive wrapped; find the EIP-1193 code anywhere in the chain. */
function errorCode(e: unknown): number | undefined {
  for (let x: any = e; x; x = x.cause) if (typeof x.code === 'number') return x.code
  return undefined
}

function ConnectMetaMask() {
  const { connectAsync, connectors } = useConnect()
  const [pending, setPending] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const attempt = useRef(0)

  async function connect() {
    const n = ++attempt.current
    setNote(null)
    setPending(true)
    try {
      await connectAsync({ connector: connectors[0], chainId: chain.id })
    } catch (e) {
      if (n !== attempt.current) return
      const code = errorCode(e)
      const msg = e instanceof Error ? e.message : ''
      if (code === -32002 || /already pending/i.test(msg))
        setNote('MetaMask is still waiting for you. Click the MetaMask fox icon in your browser toolbar to finish connecting.')
      else if (/provider|not found/i.test(msg)) setNote('Install MetaMask to connect.')
      else if (code !== 4001) setNote('Could not connect. Try again.')
    } finally {
      if (n === attempt.current) setPending(false)
    }
  }

  // Closing the MetaMask window doesn't always reject the request, so let people back out of "Connecting…".
  function cancel() {
    attempt.current++
    setPending(false)
    setNote(null)
  }

  return (
    <div className="relative">
      <button className="chip whitespace-nowrap bg-brand-600 text-white ring-brand-600 hover:bg-brand-700" onClick={pending ? cancel : connect}>
        {pending ? 'Connecting… ✕' : 'Connect wallet'}
      </button>
      {(pending || note) && (
        <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl bg-white p-3 text-xs text-slate-600 shadow-lg ring-1 ring-slate-200">
          {pending ? (
            <>Approve the connection in MetaMask. Don't see it? Click the fox icon in your browser toolbar, or tap <b>Connecting… ✕</b> to cancel.</>
          ) : (
            <>
              {note}
              <button className="mt-2 block font-semibold text-brand-600 hover:underline" onClick={() => setNote(null)}>
                OK
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SwitchNetwork() {
  const { switchChain, isPending } = useSwitchChain()
  return (
    <button className="chip bg-amber-400 text-amber-950 ring-amber-400" disabled={isPending} onClick={() => switchChain({ chainId: chain.id })}>
      Switch to {chain.name}
    </button>
  )
}
