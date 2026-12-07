# Universal Payments: Design Notes

These notes explain why the prototype is built the way it is, how each on-chain feature maps to the GENIUS Act and to our fraud and run risks, and what a production version would need. They are written to be lifted into the paper.

> **Before citing:** the GENIUS Act summaries below reflect our reading of the statute as enacted in July 2025. Check specific requirements against the statute text or a law-firm summary before quoting them as authoritative.

## 1. Why Arbitrum

- **Cost and speed fit P2P payments.** Arbitrum is a Layer-2 *optimistic rollup*. It executes transactions off Ethereum and posts them in compressed batches to Ethereum. A UUSD transfer costs a fraction of a cent and confirms in about a second, which is what "free, instant app-to-app transfers" needs. The same transfer directly on Ethereum mainnet can cost dollars when the network is busy, which a $12 pizza split can't absorb.
- **Inherits Ethereum's security.** Arbitrum's transaction data is published on Ethereum, and anyone can challenge an invalid state with a *fraud proof*. Users don't have to trust Arbitrum's operators to keep balances correct, only Ethereum and at least one honest validator.
- **Full EVM compatibility.** Standard Solidity and audited OpenZeppelin libraries run unchanged, and the system works with MetaMask, Arbiscan and the rest of the Ethereum toolchain.
- **Ecosystem fit.** Major dollar stablecoins already circulate on Arbitrum, so UUSD could later interoperate with them (for example, the "Crypto" funding source).
- **Trade-offs we accept.** Arbitrum's *sequencer*, which orders transactions, is currently run by a single operator. It could censor or delay transactions, though users can force inclusion via Ethereum. Withdrawals from Arbitrum to Ethereum take about a week (the challenge period). Our users never need that path, because they cash out to dollars through the partner bank.

## 2. Why a centralized, fiat-backed stablecoin

| Design | Why not for us |
|---|---|
| Algorithmic (e.g. TerraUSD) | No hard assets behind the peg. It collapsed in 2022 when confidence broke, which is unacceptable for students' rent money. |
| Crypto-collateralized (e.g. DAI) | Needs over-collateralization in volatile assets, so it is capital-inefficient and can't simply be swapped 1:1 for a Venmo dollar. |
| **Fiat-backed, single issuer (UUSD)** | Every token is matched by a dollar in cash, T-bills or repos. Redeeming 1:1 into Zelle/Venmo/bank dollars is straightforward. It has a clear regulatory path under the GENIUS Act. |

Payments need a token that is *boringly* worth $1. A regulated issuer with audited reserves provides that. **The business model is the reserve yield:** UUSD pays holders no interest (the GENIUS Act prohibits it), and the interest earned on T-bills and repos funds the company. That is how app-to-app transfers can stay free.

Centralization is a deliberate choice: there is an accountable issuer that can freeze stolen funds, follow court orders and answer to regulators. The blockchain adds transparency (anyone can audit supply and attestations) and interoperability (one ledger that works with every payment app), not anonymity.

## 3. Feature → requirement → risk map

| On-chain feature | Where | GENIUS Act requirement it reflects | Risk it addresses |
|---|---|---|---|
| **Mint only against a deposit; burn on cash-out** (`requestMint` → `approveMint`, `cashOut`) | `UUSD.sol` | 1:1 reserve backing: supply should never exceed reserves | **Run risk:** every token is created only when a dollar arrives and destroyed when it leaves, so supply tracks deposits |
| **Multi-key minting** (threshold of `MINT_APPROVER`s, default 2) | `UUSD.sol` | Sound risk management and internal controls | **Insider / key-compromise risk:** one rogue employee or one stolen key cannot print money |
| **Deposit-reference replay protection** | `UUSD.sol` | Accurate reserve accounting | **Double-mint fraud:** the same bank deposit can't be minted twice |
| **Holding period** on Venmo, PayPal, Cash App and card deposits | `UUSD.sol` | (Business control, not a statutory rule) | **Chargeback fraud:** someone funds with a card, spends or cashes out the UUSD, then reverses the card payment. A short lock gives the bank time to see reversals. Zelle and bank deposits are final, so they're not locked |
| **Freeze / unfreeze** (`COMPLIANCE` role) | `UUSD.sol` | Issuers must be able to comply with lawful orders to freeze (and seize/burn) | **Illicit finance, sanctions, theft recovery** |
| **Global pause** (`ADMIN`) | `UUSD.sol` | Operational resilience | **Exploit or incident response:** stop all movement while investigating |
| **No interest, no rebasing** | `UUSD.sol` | Prohibition on paying interest or yield to holders | Keeps UUSD a payment instrument, not an unregistered investment product |
| **Monthly reserve attestation** with breakdown and report hash | `ReserveAttestor.sol` | Monthly public disclosure of reserve composition, examined by an accounting firm | **Run risk / trust:** holders can see what backs their dollars |
| **`proofOfReserves()`**: reserves vs live supply, on chain | `ReserveAttestor.sol` | Transparency of backing | Anyone can check *supply ≤ reserves* without trusting our website |
| **Hashed payout handle** in `CashOutRequested` | `UUSD.sol` | Consumer privacy (with BSA/AML records kept off chain by the bank) | **Privacy:** Venmo/Zelle handles never become public on a permanent ledger |
| **Claim-link escrow** with expiry and reclaim | `ClaimEscrow.sol` | — | **Growth:** every payment to a non-user is an invite. **Safety:** unclaimed money returns to the sender |
| **Signature-bound claims** | `ClaimEscrow.sol` | — | **Front-running:** a bot copying a claim transaction from the mempool can't redirect the funds |
| **Role-based access control** (ADMIN, MINT_APPROVER, COMPLIANCE) | all | Segregation of duties | Each power is held by a separate key and can be revoked independently |

### The claim-link design, in one paragraph

The obvious design is to store a hash of a secret code and pay whoever reveals the code. But revealing the code in a public transaction lets a bot copy it and claim first. Our link instead carries a **throwaway private key** generated in the sender's browser, and the escrow stores only its public address. To claim, the recipient's browser uses that key to sign *"claim #N for wallet X"*, and the contract pays only wallet X. A copied signature is useless to anyone else. This takes one transaction, with no commit-reveal waiting period. The key sits in the part of the URL after `#`, which browsers never send to a server.

## 4. What is simulated vs what production needs

| Area | In this prototype | In production |
|---|---|---|
| **Deposits** (Zelle, Venmo, PayPal, Cash App, bank) | The user clicks "Add money" and a mint request is created with a random deposit reference | A **partner bank** receives the funds. Its backend confirms settlement and opens the mint request with the bank's real transaction ID |
| **Zelle access** | Simulated | Zelle is a bank-owned network, so a fintech can't join it directly. Access comes **through a partner bank on the Zelle network** |
| **Payouts** (`cashOut`) | Tokens are really burned; the payout message is simulated | The bank listens for `CashOutRequested`, matches the hashed handle against the plaintext it received privately, and sends the money |
| **Issuer** | A class team | A **licensed issuer** under the GENIUS Act (e.g. a bank subsidiary or an OCC- or state-approved non-bank issuer), with BSA/AML and KYC programs |
| **Mint approvals** | Threshold approvals inside the token contract | A **Safe multisig** (or MPC custody) as the only minter, with hardware keys held by different officers, plus the bank's automated deposit checks |
| **Reserves** | Self-reported numbers and a sample report hash | Assets held at custodian banks and attested monthly by a **registered public accounting firm**, ideally with an independent oracle or auditor key publishing the attestation |
| **Code assurance** | 44 Foundry tests, unaudited | **Independent security audits**, a bug bounty, monitoring, and an incident runbook for pause and freeze |
| **Wallets and gas** | Students use MetaMask and need test ETH for gas | **Embedded wallets** (email or passkey sign-in) and **sponsored gas** (account abstraction / paymaster), so students never see ETH or seed phrases |
| **Deployment** | ABX CLI deploys exact Foundry bytecode, with each deploy approved in MetaMask | Deterministic deployments from a multisig, with upgrade and migration procedures |

## 5. Known limitations

1. **Single lock bucket.** Each account has one "locked until" timer. A new Venmo deposit re-locks any older funds still on hold, which is slightly conservative. A production version would track each deposit's lock separately.
2. **Anyone can open a mint request.** Requests are harmless without approvals, but they could be spammed. In production only the bank backend would be allowed to open them.
3. **Threshold changes apply to pending requests.** Lowering the threshold doesn't auto-execute requests that already have enough approvals; they need one more approval or a resubmission.
4. **Freeze without seize or burn.** Compliance can freeze an address, but can't yet reassign or burn its frozen balance as a lawful order might require.
5. **Reserves are self-reported.** The contract proves supply versus *reported* reserves, not that the dollars exist. The auditor's report, whose hash is on chain, does that.
6. **Single-key admin.** Pause, thresholds and attestations rest on one admin key. That should be a multisig with a time-lock for non-emergency changes.
7. **Public metadata.** Amounts, memos and wallet-to-wallet links are public on chain. Addresses are pseudonymous, not anonymous.
8. **Claim links are bearer instruments.** Anyone who gets the link before the intended friend can claim the money. The 7-day expiry and sender reclaim limit the damage.
9. **Not upgradeable.** Fixing a bug means deploying new contracts and migrating balances.
10. **Sequencer dependence.** Arbitrum's single sequencer could delay transactions; force-inclusion via Ethereum is slower.
11. **Testnet only, unaudited.** Do not use with real funds.
