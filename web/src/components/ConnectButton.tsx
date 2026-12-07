import { useState } from 'react'
import { useConnect, useConnection, useDisconnect, useSwitchChain } from 'wagmi'
import { chain, isLocal } from '../config'
import { nameOf } from '../addressBook'
import { short } from '../lib/format'

export function ConnectButton() {
  const { address, isConnected, chainId, connector } = useConnection()
  const { connectAsync, connectors, isPending } = useConnect()
  const { disconnectAsync } = useDisconnect()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function connectWith(id: string) {
    setError(null)
    setOpen(false)
    const c = connectors.find((x) => x.id === id)
    if (!c) return
    try {
      if (isConnected) await disconnectAsync()
      await connectAsync({ connector: c, chainId: chain.id })
    } catch (e) {
      setError(e instanceof Error && /provider|not found/i.test(e.message) ? 'Install MetaMask to connect.' : 'Connection cancelled.')
    }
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
        <button className="chip bg-white ring-slate-200 hover:bg-slate-50" onClick={() => disconnectAsync()} title="Disconnect">
          {nameOf(address) ?? short(address)}
        </button>
      </div>
    )
  }

  return (
    <div className="text-right">
      <button className="chip bg-brand-600 text-white ring-brand-600 hover:bg-brand-700" disabled={isPending} onClick={() => connectWith(connectors[0]?.id)}>
        {isPending ? 'Connecting…' : 'Connect wallet'}
      </button>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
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
