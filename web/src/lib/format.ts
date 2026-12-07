import { formatUnits, parseUnits } from 'viem'

export const DECIMALS = 6

/** Funding sources, in the same order as the UUSD.FundingSource enum. */
export const SOURCES = ['Zelle', 'Venmo', 'PayPal', 'Cash App', 'Bank', 'Crypto', 'Card'] as const
/** Payout rails, in the same order as the UUSD.PayoutRail enum. */
export const RAILS = ['Zelle', 'Venmo', 'PayPal', 'Cash App', 'Bank'] as const

/** Mirrors UUSD.isChargebackProne: Venmo, PayPal, Cash App, Card. */
export const CHARGEBACK_PRONE = new Set([1, 2, 3, 6])

export const RAIL_COLORS: Record<string, string> = {
  Zelle: 'bg-violet-600',
  Venmo: 'bg-sky-500',
  PayPal: 'bg-blue-800',
  'Cash App': 'bg-green-500',
  Bank: 'bg-slate-700',
  Crypto: 'bg-amber-500',
  Card: 'bg-rose-500',
}

export function usd(amount: bigint | undefined, opts: { sign?: boolean } = {}): string {
  if (amount === undefined) return '—'
  const n = Number(formatUnits(amount < 0n ? -amount : amount, DECIMALS))
  const s = n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
  if (amount < 0n) return `−${s}`
  return opts.sign ? `+${s}` : s
}

/** Parses "12.50" into base units; returns null for anything invalid or zero. */
export function parseUsd(input: string): bigint | null {
  const clean = input.replace(/[$,\s]/g, '')
  if (!/^\d+(\.\d{0,6})?$/.test(clean)) return null
  try {
    const v = parseUnits(clean, DECIMALS)
    return v > 0n ? v : null
  } catch {
    return null
  }
}

export const short = (addr?: string | null) => (addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : '')

export function timeAgo(seconds: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - seconds)
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return new Date(seconds * 1000).toLocaleDateString()
}

export function countdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft))
  if (s >= 86_400) return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h`
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  const m = Math.floor(s / 60)
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}
