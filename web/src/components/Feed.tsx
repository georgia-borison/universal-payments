import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { loadFeed } from '../lib/feed'
import { timeAgo, usd } from '../lib/format'
import { txUrl } from '../config'

export function Feed({ address }: { address: Address }) {
  const client = usePublicClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['feed', address],
    queryFn: () => loadFeed(client!, address),
    enabled: !!client,
    refetchInterval: 5_000,
  })

  if (isLoading) return <p className="py-6 text-center text-sm text-slate-400">Loading activity…</p>
  if (error) return <p className="py-6 text-center text-sm text-rose-500">Could not load activity from the chain.</p>
  if (!data?.length) return <p className="py-6 text-center text-sm text-slate-400">No activity yet. Add money to get started.</p>

  return (
    <ul className="divide-y divide-slate-100">
      {data.map((item) => {
        const link = txUrl(item.hash)
        return (
          <li key={item.key} className="flex items-center gap-3 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">{item.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{item.title}</p>
              <p className="truncate text-xs text-slate-500">
                {item.subtitle && <>{item.subtitle} · </>}
                {timeAgo(item.time)}
                {link && (
                  <>
                    {' · '}
                    <a className="text-brand-600 hover:underline" href={link} target="_blank" rel="noreferrer">
                      Arbiscan ↗
                    </a>
                  </>
                )}
              </p>
            </div>
            <span className={`text-sm font-semibold ${item.amount >= 0n ? 'text-emerald-600' : 'text-slate-900'}`}>
              {usd(item.amount, { sign: true })}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
