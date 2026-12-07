# Universal Payments

**One wallet, every payment app.** Universal Payments is a peer-to-peer payments prototype for students. You fund your wallet from Zelle, Venmo, PayPal, Cash App or a bank. Your balance is held in **Universal USD (UUSD)**, a 1:1 USD-backed stablecoin on Arbitrum. You can pay out to whatever app the recipient uses. App-to-app transfers are free and settle in seconds. Paying someone who isn't on the app yet sends them a **claim link**, so every payment doubles as an invite.

> MBA blockchain course final project. **Testnet prototype:** the Zelle/Venmo/PayPal/bank legs are **simulated**. The on-chain parts (minting, transfers, escrow, burns, reserve attestations) are real transactions on Arbitrum Sepolia.

**Live app:** https://universal-payments.vercel.app (MetaMask on Arbitrum Sepolia) · **Team guide:** https://universal-payments.vercel.app/guide.html

- [Architecture](#architecture)
- [Deployed contracts](#deployed-contracts)
- [Repository layout](#repository-layout)
- [Run it locally](#run-it-locally)
- [Deploy to Arbitrum Sepolia](#deploy-to-arbitrum-sepolia)
- [6-minute demo script](#6-minute-demo-script)
- [Design notes for the paper](DESIGN_NOTES.md)

## Architecture

```mermaid
flowchart LR
    subgraph Users["Students (MetaMask wallets)"]
        A[Alice]
        B[Bob]
        N[Friend not on the app]
    end

    subgraph Web["Web app (Vite + React + wagmi)"]
        W[Wallet & feed]
        AM[Add money]
        P[Pay / claim links]
        CO[Cash out]
        ADM[Issuer console]
        T[Transparency]
    end

    subgraph Chain["Arbitrum Sepolia"]
        U["UUSD token<br/>multi-key mint · holding period<br/>freeze · pause · pay · cashOut"]
        R["ReserveAttestor<br/>monthly attestations<br/>proofOfReserves()"]
        E["ClaimEscrow<br/>invite links"]
    end

    subgraph Bank["Partner bank (SIMULATED)"]
        D[Deposits in from<br/>Zelle / Venmo / PayPal / Cash App / bank]
        PO[Payouts out to<br/>Zelle / Venmo / PayPal / Cash App / bank]
        RES[(Reserves:<br/>cash · T-bills · repos)]
    end

    A & B --> Web
    N -- opens link --> Web
    AM -- requestMint --> U
    ADM -- "approveMint (2 of N keys)" --> U
    P -- pay --> U
    P -- createClaim / claim --> E
    E -- transferFrom / transfer --> U
    CO -- "cashOut (burn + hashed handle)" --> U
    ADM -- publishAttestation --> R
    T -- proofOfReserves --> R
    R -- totalSupply --> U
    D -. confirms deposit .-> ADM
    U -. CashOutRequested event .-> PO
    RES -. monthly report hash .-> R
```

Dotted lines are the off-chain partner-bank steps that this prototype simulates.

| Contract | What it does |
|---|---|
| [`UUSD.sol`](contracts/src/UUSD.sol) | ERC-20 with 6 decimals. Mints only after a configurable number of approvers sign off (default 2), and each deposit reference can be used once. Venmo, PayPal, Cash App and card deposits are locked for a holding period (default 2 minutes). `cashOut` burns tokens and stores only a hash of the payout handle. `pay` adds a memo for the feed. Compliance can freeze addresses and the admin can pause everything. No interest, no rebasing. |
| [`ReserveAttestor.sol`](contracts/src/ReserveAttestor.sol) | The admin publishes monthly attestations: period, cash / T-bills / repos, a hash of the auditor's report, and an optional link. `proofOfReserves()` compares the latest reserves with live UUSD supply. |
| [`ClaimEscrow.sol`](contracts/src/ClaimEscrow.sol) | "Pay someone not on Universal yet". Funds sit in escrow and the link carries a throwaway key. The claimer's browser signs "claim #N for *my wallet*", so a copied transaction can't be redirected. The sender can reclaim after 7 days. |

## Deployed contracts

Arbitrum Sepolia (chain ID 421614), deployed December 7, 2026 with the ABX CLI and MetaMask. Admin, compliance and first mint approver: [`0x33039d3D96724210DF64009F0dCCc1055c44522e`](https://sepolia.arbiscan.io/address/0x33039d3D96724210DF64009F0dCCc1055c44522e).

| Contract | Address |
|---|---|
| UUSD | [`0x21A7225b7faF1A9195f912C8e0Fd8bDCFaBb1Aab`](https://sepolia.arbiscan.io/address/0x21A7225b7faF1A9195f912C8e0Fd8bDCFaBb1Aab#code) |
| ReserveAttestor | [`0xa3C1461e035F60A23F1B90d67186c7413e336967`](https://sepolia.arbiscan.io/address/0xa3C1461e035F60A23F1B90d67186c7413e336967#code) |
| ClaimEscrow | [`0x11cf04e3d83B265b98491ACe666B1DdB24066368`](https://sepolia.arbiscan.io/address/0x11cf04e3d83B265b98491ACe666B1DdB24066368#code) |

## Repository layout

```
contracts/          Foundry project: Solidity sources, tests, local deploy script
  src/              UUSD.sol, ReserveAttestor.sol, ClaimEscrow.sol
  test/             45 tests (happy paths + every important failure)
  script/           DeployLocal.s.sol (local rehearsal chain only)
web/                Vite + React + TypeScript + Tailwind + wagmi/viem front end
  src/pages/        Wallet, AddMoney, Pay, Claim, CashOut, Admin, Transparency
  src/generated/    ABIs + deployment addresses (written by scripts/sync-web.mjs)
  src/addressBook.ts  Friendly names for the team's demo wallets
scripts/sync-web.mjs  Copies ABIs and addresses from contracts/ into web/
.claude/skills/abx  The ABX agent skill (used to deploy through MetaMask)
```

## Run it locally

**You need:** Node.js 22.13+ and [Foundry](https://getfoundry.sh) (`forge`, `anvil`, `cast`).

The commands below are for **Windows PowerShell**, run from the repo folder (`universal-payments`). Git Bash versions are at the end of this section.

**One-time setup on Windows:** the Foundry installer puts its tools in `%USERPROFILE%\.foundry\bin` but doesn't add that folder to your PATH. If PowerShell says `anvil` or `forge` "is not recognized", run this once, then close and reopen the terminal:

```powershell
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$env:USERPROFILE\.foundry\bin", "User")
```

Install the web app's packages (once, and again after pulling changes that touch `web/package.json`):

```powershell
npm --prefix web install
```

Run the contract tests:

```powershell
Set-Location contracts; forge test; Set-Location ..
```

### Rehearsal mode (no MetaMask, no test ETH)

This runs a private blockchain on your laptop with four built-in test accounts (Admin, Approver 2, Alice, Bob). Use it to practise the demo. Switch accounts with the picker in the top-right corner of the app.

**Terminal 1:** start the local chain, which mines a block every second. Leave it running.

```powershell
anvil --block-time 1
```

**Terminal 2:** deploy the contracts to that chain, copy their ABIs and addresses into the web app, and start the app.

```powershell
Set-Location contracts; forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266; Set-Location ..; node scripts/sync-web.mjs; npm --prefix web run dev:local
```

Open http://localhost:5173.

- Stopping `anvil`, or restarting your computer, wipes the local chain. Next time, run both terminals again. The deploy step puts the contracts back at the same addresses.
- If `anvil` says the address is already in use, a chain is already running. Skip Terminal 1.
- If the app says port 5173 is in use, the app is already running. Just open the link.

### Testnet mode (real Arbitrum Sepolia, MetaMask)

```powershell
npm --prefix web run dev
```

Open http://localhost:5173 and connect MetaMask. The app will offer to switch MetaMask to Arbitrum Sepolia.

<details>
<summary>Same commands for Git Bash / macOS / Linux</summary>

```bash
# Contract tests
cd contracts && forge test && cd ..

# Rehearsal mode. Terminal 1:
anvil --block-time 1

# Rehearsal mode. Terminal 2:
cd contracts
forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --unlocked \
  --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
cd ..
node scripts/sync-web.mjs
npm --prefix web run dev:local      # http://localhost:5173

# Testnet mode
npm --prefix web run dev            # http://localhost:5173
```

If Git Bash can't find `forge` or `anvil`, run `export PATH="$PATH:$HOME/.foundry/bin"` (add it to `~/.bashrc` to keep it).

</details>

## Deploy to Arbitrum Sepolia

The contracts are deployed with the [ABX CLI](https://docs.abx.io) (`@artblocks/abx-cli`, installed in this repo). It sends the exact bytecode Foundry compiled and **you approve each deploy in MetaMask**, so no private key ever goes in a file. ABX does not compile or verify code. Foundry builds and tests it, and `forge verify-contract` publishes the source to Arbiscan.

**Before you start**

1. **Fresh wallets only.** Each teammate creates a *new* MetaMask account (account menu → Add account) that has never held real money. Addresses are public, and the same address works on every Ethereum network, so don't use one linked to real funds.
2. **Test ETH.** Get Arbitrum Sepolia ETH from a faucet (for example Alchemy's, QuickNode's or Chainlink's). About 0.05 ETH for the Admin is plenty. Send about 0.005 to each teammate for gas.
3. **Etherscan API key.** Sign up free at etherscan.io, open *API Keys* and create one. Etherscan's V2 key also works for Arbiscan.
4. Copy `.env.example` to `.env` and fill in the four **public** addresses and the API key. `.env` is git-ignored. It holds no private keys.

**Deploy** (Claude runs these with you and stops for your OK before anything is sent). In Git Bash, from the repo root:

```bash
export ABX_CHAIN=arbitrum-sepolia
cd contracts && forge build && cd ..

# 1) UUSD: admin is also the first approver and compliance; starts 1-of-1 with a 120-second hold
UUSD_ARGS=$(cast abi-encode "constructor(address,address[],address,uint8,uint64)" \
  $ADMIN_ADDRESS "[$ADMIN_ADDRESS]" $ADMIN_ADDRESS 1 120)
npx abx deploy-contract --artifact contracts/out/UUSD.sol/UUSD.json \
  --constructor-args $UUSD_ARGS --label "UUSD" --sign --for $ADMIN_ADDRESS --dry-run --json
#    ...review the dry run, then run the same command without --dry-run and approve in MetaMask.

# 2) ReserveAttestor: seeded with a sample 2026-11 attestation ($600 cash, $300 T-bills, $100 repos)
ATT_ARGS=$(cast abi-encode "constructor(address,address,string,uint256,uint256,uint256,bytes32,string)" \
  $UUSD_ADDRESS $ADMIN_ADDRESS "2026-11" 600000000 300000000 100000000 \
  $(cast keccak "Universal Payments sample reserve report 2026-11") "")
npx abx deploy-contract --artifact contracts/out/ReserveAttestor.sol/ReserveAttestor.json \
  --constructor-args $ATT_ARGS --label "ReserveAttestor" --sign --for $ADMIN_ADDRESS

# 3) ClaimEscrow: 7-day claim window
ESC_ARGS=$(cast abi-encode "constructor(address,address,uint64)" $UUSD_ADDRESS $ADMIN_ADDRESS 604800)
npx abx deploy-contract --artifact contracts/out/ClaimEscrow.sol/ClaimEscrow.json \
  --constructor-args $ESC_ARGS --label "ClaimEscrow" --sign --for $ADMIN_ADDRESS
```

**Verify on Arbiscan**, then point the web app at the new addresses:

```bash
cd contracts
forge verify-contract $UUSD_ADDRESS src/UUSD.sol:UUSD --chain arbitrum-sepolia --constructor-args $UUSD_ARGS --watch
forge verify-contract $ATTESTOR_ADDRESS src/ReserveAttestor.sol:ReserveAttestor --chain arbitrum-sepolia --constructor-args $ATT_ARGS --watch
forge verify-contract $ESCROW_ADDRESS src/ClaimEscrow.sol:ClaimEscrow --chain arbitrum-sepolia --constructor-args $ESC_ARGS --watch
cd ..
node scripts/sync-web.mjs 421614 $UUSD_ADDRESS $ATTESTOR_ADDRESS $ESCROW_ADDRESS <deploy-block-number>
```

**Add teammates after deploy:** in the app, open **Admin → Team roles**, grant *Mint approver* to the second approver's address, then **Set threshold** to `2`. The contract refuses a threshold higher than the number of approvers, and won't let you remove an approver if that would leave fewer approvers than the threshold.

Finally, add the team's names and public addresses to [`web/src/addressBook.ts`](web/src/addressBook.ts) so the feed says "Paid Bob" instead of `0x90F7…b906`.

## 6-minute demo script

**Cast** (each person uses their own MetaMask; nobody shares keys):

| Role | Who | Device |
|---|---|---|
| Presenter as **Alice** | Teammate 1 | Projected laptop |
| **Bob** (claims the link, cashes out) | Teammate 2 | Own phone or laptop* |
| **Approver 1 / Admin** | Teammate 3 | Own laptop |
| **Approver 2** | Teammate 4 | Own laptop |

\** Everyone uses the hosted app at https://universal-payments.vercel.app, so a claim link opens on any device. On a phone, open the link inside the MetaMask app's built-in browser. If the Wi-Fi is unreliable, Bob can be a second MetaMask account on the projected laptop instead.

**Before the pitch (10 minutes ahead)**

- [ ] Everyone is on Arbitrum Sepolia with ~0.005 test ETH. Open the app and connect.
- [ ] **Pre-fund Alice with $40 "from Zelle"** (Add money → Zelle → 40 → approvers approve). Zelle money is final, so it isn't held. Alice then has spendable money while the live Venmo deposit is still on hold, and that contrast is a talking point.
- [ ] Optional: in Admin, set the holding period to 60 seconds so the lock visibly expires during the pitch.
- [ ] Have Arbiscan open in a second tab, and the reserve report PDF ready on the Admin laptop.

**Live click path**

| Time | Who | Click path | What to say |
|---|---|---|---|
| 0:00–0:45 | Presenter | Open **Wallet**. | "Students pay each other on four apps that don't talk to each other. Universal is one balance that works with all of them." Point out the $40 balance and the feed. |
| 0:45–1:30 | Alice | **Add** → **Venmo** → `50` → **Add $50.00 from Venmo** → confirm in MetaMask. | "Simulated: the partner bank receives $50 over Venmo. On chain, a mint *request* appears. Nobody can mint alone." Show **Pending approvals 0/2** and the yellow SIMULATED banner. |
| 1:30–2:15 | Approver 1, then Approver 2 | **Admin** → request card → **Approve** → MetaMask. The second approver does the same. | "Two independent keys sign off. That is our multi-key mint control. The second approval mints the tokens, and the same deposit can never be minted twice." Click the **Arbiscan** link. |
| 2:15–2:45 | Alice | **Wallet**. | "$90 balance, but the $50 from Venmo shows 🔒 *on hold*. Venmo payments can be charged back, so new card-type deposits wait out a holding period. That is our fraud control." |
| 2:45–3:30 | Alice | **Pay** → **Friend on Universal** → **Bob** → `12` → memo `Pizza 🍕` → **Pay** → MetaMask. | "Free, settles in about a second, with a Venmo-style memo. The money comes from the Zelle-funded part; the held Venmo funds can't move yet." |
| 3:30–4:30 | Alice → Bob | **Pay** → **Not on Universal yet** → `20` → `Concert tickets 🎟` → **Create claim link** (two MetaMask approvals) → **Copy link**. Bob opens the link → **Claim $20.00**. | "Paying someone who isn't on the app *is* the invite. That's our campus growth loop. The secret in the link signs a claim for Bob's own wallet only, so nobody can front-run him." |
| 4:30–5:15 | Bob | **Cash out** → **Zelle** → `bob@…` → `15` → **Cash out**. | "UUSD is burned on chain. Only a hash of Bob's Zelle handle is recorded, never the handle itself. The partner bank pays Bob from reserves (simulated)." Show the confirmation. |
| 5:15–6:00 | Presenter | **Reserves**. | "Anyone can check: attested reserves (cash, T-bills, repos) against live supply, and the hash of the auditor's report. Mints raise supply and burns lower it, so supply always matches deposits." Optionally show **Admin → Freeze** and **Pause** as GENIUS Act compliance controls. |

**If something goes wrong live:** a MetaMask popup can hide behind the browser, so check the fox icon. Testnet transactions confirm in a few seconds. If one hangs, use the transaction's Arbiscan link to show it was sent. If the network misbehaves, switch to rehearsal mode (`npm --prefix web run dev:local`) and run the same click path.

## Security notes

- Testnet only. These contracts have not been audited. See [DESIGN_NOTES.md](DESIGN_NOTES.md#known-limitations).
- Never commit `.env`, and never paste a private key into a chat, a file or a command. The ABX deploy uses MetaMask approvals, so the repo needs no keys.
- Memos and payment amounts are public on chain. Cash-out handles are hashed in the browser.
