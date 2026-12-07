import { createConfig, createConnector, http, injected, mock } from 'wagmi'
import type { Address } from 'viem'
import { chain, DEV_ACCOUNTS, isLocal, RPC_URL } from './config'

/** Local rehearsal only: one connector per Anvil test account, so you can switch "who you are" in one click. */
function devAccount(name: string, address: Address) {
  const id = `dev-${name.toLowerCase().replace(/\s+/g, '-')}`
  return createConnector((config) => ({
    ...mock({ accounts: [address], features: { reconnect: true } })(config),
    id,
    name: `${name} (local test account)`,
    // Stay signed in as the same test account across page reloads.
    isAuthorized: async () => (await config.storage?.getItem('recentConnectorId')) === id,
  }))
}

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: isLocal ? DEV_ACCOUNTS.map((a) => devAccount(a.name, a.address)) : [injected()],
  transports: { [chain.id]: http(RPC_URL) } as Record<typeof chain.id, ReturnType<typeof http>>,
  pollingInterval: 2_000,
})

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig
  }
}
