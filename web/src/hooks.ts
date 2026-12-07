import { useEffect, useState } from 'react'
import { useConnection, useReadContract } from 'wagmi'
import { uusd } from './lib/contracts'

/** Re-renders every second (for countdowns). */
export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** The connected wallet's balance, spendable amount and holding-period lock. */
export function useBalances() {
  const { address } = useConnection()
  const opts = { query: { enabled: !!address, refetchInterval: 4_000 } }
  const balance = useReadContract({ ...uusd, functionName: 'balanceOf', args: [address!], ...opts })
  const spendable = useReadContract({ ...uusd, functionName: 'spendableBalanceOf', args: [address!], ...opts })
  const lock = useReadContract({ ...uusd, functionName: 'lockInfo', args: [address!], ...opts })
  const frozen = useReadContract({ ...uusd, functionName: 'isFrozen', args: [address!], ...opts })
  return {
    balance: balance.data,
    spendable: spendable.data,
    lockedAmount: lock.data?.[0],
    lockedUntil: lock.data ? Number(lock.data[1]) : 0,
    frozen: frozen.data,
    refetch: () => Promise.all([balance.refetch(), spendable.refetch(), lock.refetch()]),
  }
}
