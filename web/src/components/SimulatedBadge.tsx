/** Marks the parts of the demo that a partner bank would handle off chain in the real product. */
export function SimulatedBadge({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-300">
      <span className="shrink-0 rounded-md bg-amber-400 px-1.5 py-0.5 font-bold tracking-wide text-amber-950">
        SIMULATED
      </span>
      <span>
        {children ??
          'The Zelle / Venmo / PayPal / bank leg is simulated. In production a partner bank moves the dollars; the on-chain part is real.'}
      </span>
    </div>
  )
}
