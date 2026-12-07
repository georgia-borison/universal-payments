import type { Address } from 'viem'
import { DEV_ACCOUNTS, isLocal } from './config'

/**
 * Friendly names for the team's demo wallets, so the feed says "Paid Bob" instead of "0x90F7…b906".
 * Fill in your four PUBLIC addresses after the testnet deploy. Never put private keys here.
 */
const TESTNET_CONTACTS: { name: string; address: Address }[] = [
  { name: 'Georgia', address: '0x33039d3D96724210DF64009F0dCCc1055c44522e' },
  { name: 'Stefano', address: '0x7f0991a02F7BF826F51546023cB2980D901DcB17' },
  { name: 'Daniel', address: '0xAF18232Ba591Ba9EB8ef179B3869565A50b56790' },
  { name: 'Matt', address: '0x220806AB1631CA89634dD369AFDb4BBafE830998' },
]

export const CONTACTS = isLocal ? DEV_ACCOUNTS : TESTNET_CONTACTS

export function nameOf(addr?: string | null): string | undefined {
  if (!addr) return undefined
  return CONTACTS.find((c) => c.address.toLowerCase() === addr.toLowerCase())?.name
}
