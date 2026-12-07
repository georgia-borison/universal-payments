import type { TxState } from '../lib/tx'
import { txUrl } from '../config'

/** Shows where a transaction is (wallet → mining → done) and always links it on Arbiscan. */
export function TxStatus({ state, success }: { state: TxState; success?: React.ReactNode }) {
  if (state.status === 'idle') return null
  const hash = 'hash' in state ? state.hash : undefined
  const link = hash ? txUrl(hash) : null

  const tone = {
    signing: 'bg-amber-50 text-amber-900 ring-amber-200',
    pending: 'bg-sky-50 text-sky-900 ring-sky-200',
    success: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
    error: 'bg-rose-50 text-rose-900 ring-rose-200',
  }[state.status]

  return (
    <div className={`mt-3 rounded-xl p-3 text-sm ring-1 ${tone}`} role="status">
      <div className="flex items-center gap-2 font-medium">
        {(state.status === 'signing' || state.status === 'pending') && (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        )}
        {state.status === 'signing' && <>Confirm “{state.label}” in your wallet…</>}
        {state.status === 'pending' && <>{state.label}: waiting for Arbitrum to confirm…</>}
        {state.status === 'success' && <>✓ {state.label}: confirmed on chain</>}
        {state.status === 'error' && <>✕ {state.label} failed</>}
      </div>
      {state.status === 'error' && <p className="mt-1">{state.message}</p>}
      {state.status === 'success' && success && <div className="mt-2">{success}</div>}
      {hash && (
        <p className="mt-1.5 text-xs">
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="font-semibold underline">
              View on Arbiscan ↗
            </a>
          ) : (
            <span className="font-mono opacity-70">local tx {hash.slice(0, 18)}…</span>
          )}
        </p>
      )}
    </div>
  )
}
