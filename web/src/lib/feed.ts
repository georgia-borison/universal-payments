import type { Address, Hash, PublicClient } from 'viem'
import { deployment } from '../config'
import { nameOf } from '../addressBook'
import { escrow, uusd } from './contracts'
import { RAILS, short, SOURCES } from './format'

export type FeedItem = {
  key: string
  icon: string
  title: string
  subtitle?: string
  amount: bigint // signed: + received, − sent
  time: number
  hash: Hash
  order: bigint
}

const who = (a: string) => nameOf(a) ?? short(a)

type EventQuery = Parameters<PublicClient['getContractEvents']>[0]

/** getLogs with automatic range splitting, for RPCs that cap the block range of a query. */
async function events(client: PublicClient, q: EventQuery, from: bigint, to: bigint): Promise<any[]> {
  try {
    return await client.getContractEvents({ ...q, fromBlock: from, toBlock: to } as EventQuery)
  } catch (e) {
    if (to - from < 2_000n) throw e
    const mid = from + (to - from) / 2n
    return [...(await events(client, q, from, mid)), ...(await events(client, q, mid + 1n, to))]
  }
}

const blockTimes = new Map<bigint, number>()

/** Builds a Venmo-style activity feed for `me` straight from contract events (no backend). */
export async function loadFeed(client: PublicClient, me: Address): Promise<FeedItem[]> {
  const from = BigInt(deployment!.deployBlock)
  const to = await client.getBlockNumber()
  const q = (c: typeof uusd | typeof escrow, eventName: string, args: Record<string, Address>) =>
    events(client, { address: c.address, abi: c.abi, eventName, args } as EventQuery, from, to)

  const [payOut, payIn, minted, cashed, linksSent, linksClaimed, linksBack] = await Promise.all([
    q(uusd, 'Payment', { from: me }),
    q(uusd, 'Payment', { to: me }),
    q(uusd, 'MintExecuted', { recipient: me }),
    q(uusd, 'CashOutRequested', { account: me }),
    q(escrow, 'ClaimCreated', { sender: me }),
    q(escrow, 'Claimed', { claimer: me }),
    q(escrow, 'Reclaimed', { sender: me }),
  ])

  const items: (Omit<FeedItem, 'time'> & { block: bigint })[] = []
  const base = (log: any) => ({
    key: `${log.transactionHash}-${log.logIndex}`,
    hash: log.transactionHash as Hash,
    block: log.blockNumber as bigint,
    order: (log.blockNumber as bigint) * 100_000n + BigInt(log.logIndex),
  })

  for (const l of payOut) {
    if (l.args.to.toLowerCase() === me.toLowerCase()) continue
    items.push({ ...base(l), icon: '↗', title: `You paid ${who(l.args.to)}`, subtitle: l.args.memo, amount: -(l.args.amount as bigint) })
  }
  for (const l of payIn) {
    items.push({ ...base(l), icon: '↙', title: `${who(l.args.from)} paid you`, subtitle: l.args.memo, amount: l.args.amount })
  }
  for (const l of minted) {
    const locked = l.args.lockedUntil > 0n
    items.push({
      ...base(l),
      icon: '＋',
      title: `Added money from ${SOURCES[l.args.source]}`,
      subtitle: locked ? 'Approved by mint approvers · holding period applied' : 'Approved by mint approvers · available now',
      amount: l.args.amount,
    })
  }
  for (const l of cashed) {
    items.push({ ...base(l), icon: '⇥', title: `Cashed out to ${RAILS[l.args.rail]}`, subtitle: 'Simulated payout by partner bank', amount: -(l.args.amount as bigint) })
  }
  for (const l of linksSent) {
    items.push({ ...base(l), icon: '🔗', title: 'Sent a claim link', subtitle: l.args.memo || 'Invite to Universal', amount: -(l.args.amount as bigint) })
  }
  for (const l of linksClaimed) {
    items.push({ ...base(l), icon: '🎉', title: 'Claimed a payment link', subtitle: 'Welcome to Universal', amount: l.args.amount })
  }
  for (const l of linksBack) {
    items.push({ ...base(l), icon: '↩', title: 'Unclaimed link returned', amount: l.args.amount })
  }

  items.sort((a, b) => (b.order > a.order ? 1 : -1))
  const top = items.slice(0, 30)
  await Promise.all(
    [...new Set(top.map((i) => i.block))]
      .filter((b) => !blockTimes.has(b))
      .map(async (b) => blockTimes.set(b, Number((await client.getBlock({ blockNumber: b })).timestamp))),
  )
  return top.map(({ block, ...i }) => ({ ...i, time: blockTimes.get(block) ?? 0 }))
}
