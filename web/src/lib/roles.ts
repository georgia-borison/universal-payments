import { keccak256 } from 'viem'
import { useConnection, useReadContracts } from 'wagmi'
import { uusd } from './contracts'

export const ROLES = {
  admin: '0x0000000000000000000000000000000000000000000000000000000000000000',
  approver: keccak256(new TextEncoder().encode('MINT_APPROVER_ROLE')),
  compliance: keccak256(new TextEncoder().encode('COMPLIANCE_ROLE')),
} as const

/** Which issuer roles the connected wallet holds on the UUSD contract. */
export function useMyRoles() {
  const { address } = useConnection()
  const { data, refetch } = useReadContracts({
    contracts: Object.values(ROLES).map((r) => ({ ...uusd, functionName: 'hasRole' as const, args: [r, address!] as const })),
    query: { enabled: !!address && !!uusd.address },
  })
  const [isAdmin, isApprover, isCompliance] = (data ?? []).map((r) => r.result === true)
  return { isAdmin: !!isAdmin, isApprover: !!isApprover, isCompliance: !!isCompliance, isStaff: !!(isAdmin || isApprover || isCompliance), refetch }
}
