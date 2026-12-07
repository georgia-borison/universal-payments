import type { Address } from 'viem'
import { arbitrumSepolia, foundry } from 'viem/chains'
import deployments from './generated/deployments.json'

/** Which chain the app talks to. `npm run dev` = Arbitrum Sepolia; `npm run dev:local` = local Anvil rehearsal chain. */
export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? arbitrumSepolia.id)
export const isLocal = CHAIN_ID === foundry.id
export const chain = isLocal ? foundry : arbitrumSepolia
export const RPC_URL: string | undefined = import.meta.env.VITE_RPC_URL || undefined

export type Deployment = { uusd: Address; attestor: Address; escrow: Address; deployBlock: number }
export const deployment: Deployment | null =
  (deployments as Record<string, Deployment>)[String(CHAIN_ID)] ?? null

const EXPLORER = isLocal ? null : 'https://sepolia.arbiscan.io'
export const txUrl = (hash: string) => (EXPLORER ? `${EXPLORER}/tx/${hash}` : null)
export const addressUrl = (addr: string) => (EXPLORER ? `${EXPLORER}/address/${addr}` : null)
export const codeUrl = (addr: string) => (EXPLORER ? `${EXPLORER}/address/${addr}#code` : null)

/** Anvil's public test accounts, used only on the local rehearsal chain. */
export const DEV_ACCOUNTS: { name: string; address: Address }[] = [
  { name: 'Admin', address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' },
  { name: 'Approver 2', address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' },
  { name: 'Alice', address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' },
  { name: 'Bob', address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906' },
]
