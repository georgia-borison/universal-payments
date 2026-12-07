import type { Address } from 'viem'
import { DEV_ACCOUNTS, isLocal } from './config'

/**
 * Friendly names for the team's demo wallets, so the feed says "Paid Bob" instead of "0x90F7…b906".
 * Fill in your four PUBLIC addresses after the testnet deploy. Never put private keys here.
 */
const TESTNET_CONTACTS: { name: string; address: Address }[] = [
  // { name: 'Alice', address: '0x...' },
]

export const CONTACTS = isLocal ? DEV_ACCOUNTS : TESTNET_CONTACTS

export function nameOf(addr?: string | null): string | undefined {
  if (!addr) return undefined
  return CONTACTS.find((c) => c.address.toLowerCase() === addr.toLowerCase())?.name
}
