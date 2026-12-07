import { claimEscrowAbi, reserveAttestorAbi, uUSDAbi } from '../generated/abis'
import { deployment } from '../config'

// Pages only render when a deployment exists for the active chain (see App.tsx), so `!` is safe here.
export const uusd = { address: deployment?.uusd!, abi: uUSDAbi } as const
export const attestor = { address: deployment?.attestor!, abi: reserveAttestorAbi } as const
export const escrow = { address: deployment?.escrow!, abi: claimEscrowAbi } as const
