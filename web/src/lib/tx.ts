import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useConnection, usePublicClient, useWriteContract } from 'wagmi'
import { BaseError, ContractFunctionRevertedError, type Hash, type TransactionReceipt } from 'viem'

export type TxState =
  | { status: 'idle' }
  | { status: 'signing'; label: string }
  | { status: 'pending'; label: string; hash: Hash }
  | { status: 'success'; label: string; hash: Hash; receipt: TransactionReceipt }
  | { status: 'error'; label: string; message: string; hash?: Hash }

/** Plain-English messages for the contracts' custom errors. */
const FRIENDLY: Record<string, string> = {
  InsufficientUnlockedBalance:
    'Not enough spendable UUSD. Part of your balance may still be in the holding period for card/Venmo/PayPal deposits.',
  ERC20InsufficientBalance: 'Not enough UUSD in this wallet.',
  AccountFrozen: 'This account is frozen by compliance and cannot send or receive UUSD.',
  EnforcedPause: 'Universal Payments is paused by the admin right now.',
  DepositRefAlreadyUsed: 'This deposit was already used for a mint (replay blocked).',
  AlreadyApproved: 'You already approved this request. A different approver must sign next.',
  MintRequestNotPending: 'This request is no longer pending.',
  AccessControlUnauthorizedAccount: 'This wallet does not have the role needed for that action.',
  WrongClaimCode: 'This claim link is not valid for this wallet.',
  ClaimNotOpen: 'This link was already claimed or returned to the sender.',
  ClaimExpired: 'This claim link has expired. The sender can take the money back.',
  ClaimNotExpired: 'This link has not expired yet, so it cannot be reclaimed.',
  NotClaimSender: 'Only the person who sent this link can reclaim it.',
  MemoTooLong: 'Memo is too long (max 64 bytes).',
  InvalidThreshold: 'Threshold must be between 1 and the number of approvers.',
  EmptyReportHash: 'Attach the report file so its hash can be published.',
  EmptyPeriod: 'Enter a period, e.g. 2026-12.',
}

export function errorMessage(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((err) => err instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName
      if (name && FRIENDLY[name]) return FRIENDLY[name]
      if (name) return `Contract rejected the transaction: ${name}`
    }
    if (/rejected|denied/i.test(e.shortMessage)) return 'You rejected the request in your wallet.'
    // EIP-1193 4100: MetaMask hasn't granted this site the account or network it's trying to use.
    if (e.walk((err) => (err as { code?: number }).code === 4100) || /not been authorized/i.test(e.shortMessage))
      return 'MetaMask hasn’t given this site permission for this account on Arbitrum Sepolia. Click your name at the top to disconnect, then Connect wallet again and make sure Arbitrum Sepolia is ticked in MetaMask.'
    return e.shortMessage
  }
  return e instanceof Error ? e.message : String(e)
}

/** Sends one contract write, waits for it to be mined, and refreshes all on-screen data. */
export function useTx() {
  const [state, setState] = useState<TxState>({ status: 'idle' })
  const { writeContractAsync } = useWriteContract()
  const client = usePublicClient()
  const queryClient = useQueryClient()
  const { address } = useConnection()

  async function send(label: string, request: Parameters<typeof writeContractAsync>[0]) {
    setState({ status: 'signing', label })
    let hash: Hash | undefined
    try {
      // Dry-run first: a doomed transaction fails here with the contract's reason, before any gas is spent.
      await client!.simulateContract({ ...(request as any), account: address })
      // Wallet fee estimates on Arbitrum Sepolia can land just under the block base fee, and the network then
      // rejects the transaction. Suggest 3x the current base fee as the cap; Arbitrum only charges the actual base fee.
      const block = await client!.getBlock()
      const maxFeePerGas = (block.baseFeePerGas ?? (await client!.getGasPrice())) * 3n
      hash = await writeContractAsync({ ...(request as any), maxFeePerGas, maxPriorityFeePerGas: 0n })
      setState({ status: 'pending', label, hash })
      const receipt = await client!.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error('The transaction was reverted on chain.')
      setState({ status: 'success', label, hash, receipt })
      await queryClient.invalidateQueries()
      return receipt
    } catch (e) {
      setState({ status: 'error', label, message: errorMessage(e), hash })
      return null
    }
  }

  return { state, send, reset: () => setState({ status: 'idle' }), busy: state.status === 'signing' || state.status === 'pending' }
}
