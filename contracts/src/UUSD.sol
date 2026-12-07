// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title Universal USD (UUSD)
/// @notice A centralized, fiat-backed, 1:1 USD stablecoin for the Universal Payments prototype.
///         Tokens are minted only when an off-chain dollar deposit has been confirmed by several
///         independent approvers, and burned when a user cashes out, so circulating supply tracks
///         dollars held in reserve. UUSD pays no interest and never rebases.
/// @dev    Built for a class prototype on Arbitrum Sepolia. The deposit and payout "rails"
///         (Zelle, Venmo, PayPal, Cash App, bank) are simulated: this contract only records
///         requests and emits events that a partner-bank backend would act on.
contract UUSD is ERC20, AccessControl, Pausable {
    // ---------------------------------------------------------------------
    // Roles
    // ---------------------------------------------------------------------

    /// @notice Keys allowed to approve mint requests. A request needs `mintThreshold` of them.
    bytes32 public constant MINT_APPROVER_ROLE = keccak256("MINT_APPROVER_ROLE");

    /// @notice Keys allowed to freeze and unfreeze addresses under a lawful order.
    bytes32 public constant COMPLIANCE_ROLE = keccak256("COMPLIANCE_ROLE");

    /// @notice Upper bound on the holding period an admin can set (protects users from indefinite locks).
    uint64 public constant MAX_HOLDING_PERIOD = 30 days;

    /// @notice Maximum memo length in bytes for `pay`.
    uint256 public constant MAX_MEMO_BYTES = 64;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @notice Where the dollars behind a mint came from.
    enum FundingSource {
        Zelle,
        Venmo,
        PayPal,
        CashApp,
        Bank,
        Crypto,
        Card
    }

    /// @notice Where a cash-out is paid to (off-chain, by the partner bank).
    enum PayoutRail {
        Zelle,
        Venmo,
        PayPal,
        CashApp,
        Bank
    }

    /// @notice Lifecycle of a mint request.
    enum MintStatus {
        None,
        Pending,
        Executed,
        Rejected
    }

    /// @notice A request to mint UUSD against a confirmed off-chain deposit.
    struct MintRequest {
        address recipient;
        uint256 amount;
        FundingSource source;
        bytes32 depositRef;
        address requester;
        uint8 approvals;
        MintStatus status;
        uint64 requestedAt;
    }

    /// @notice Tokens from chargeback-prone deposits that cannot move until `lockedUntil`.
    struct Lock {
        uint256 amount;
        uint64 lockedUntil;
    }

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    /// @notice Number of distinct approvals needed to execute a mint request.
    uint8 public mintThreshold;

    /// @notice How long tokens minted from chargeback-prone sources stay locked, in seconds.
    uint64 public holdingPeriod;

    /// @notice Number of addresses currently holding MINT_APPROVER_ROLE.
    uint256 public approverCount;

    /// @notice Number of cash-outs requested so far (also the next cash-out id).
    uint256 public cashOutCount;

    MintRequest[] private _mintRequests;
    mapping(uint256 => mapping(address => bool)) private _approvedBy;
    mapping(bytes32 => bool) private _depositRefUsed;
    mapping(address => bool) private _frozen;
    mapping(address => Lock) private _locks;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    /// @notice A mint request was created and is waiting for approvals.
    event MintRequested(
        uint256 indexed id,
        address indexed recipient,
        uint256 amount,
        FundingSource source,
        bytes32 indexed depositRef,
        address requester
    );

    /// @notice An approver signed off on a mint request.
    event MintApproved(uint256 indexed id, address indexed approver, uint8 approvals, uint8 threshold);

    /// @notice A mint request reached its threshold and the tokens were minted.
    event MintExecuted(
        uint256 indexed id, address indexed recipient, uint256 amount, FundingSource source, uint64 lockedUntil
    );

    /// @notice An approver rejected a mint request; its deposit reference may be reused.
    event MintRejected(uint256 indexed id, address indexed approver);

    /// @notice A user burned UUSD to be paid out off-chain. Only a hash of the payout handle is recorded.
    event CashOutRequested(
        uint256 indexed id, address indexed account, uint256 amount, PayoutRail rail, bytes32 recipientHandleHash
    );

    /// @notice A user paid another user, with a short memo for the activity feed.
    event Payment(address indexed from, address indexed to, uint256 amount, string memo);

    /// @notice Compliance froze an address.
    event Frozen(address indexed account, address indexed by);

    /// @notice Compliance unfroze an address.
    event Unfrozen(address indexed account, address indexed by);

    /// @notice The admin changed the approval threshold.
    event MintThresholdUpdated(uint8 oldThreshold, uint8 newThreshold);

    /// @notice The admin changed the holding period.
    event HoldingPeriodUpdated(uint64 oldPeriod, uint64 newPeriod);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error ZeroAddress();
    error ZeroAmount();
    error DepositRefAlreadyUsed(bytes32 depositRef);
    error UnknownMintRequest(uint256 id);
    error MintRequestNotPending(uint256 id);
    error AlreadyApproved(uint256 id, address approver);
    error InvalidThreshold(uint8 threshold, uint256 approverCount);
    error HoldingPeriodTooLong(uint64 period);
    error AccountFrozen(address account);
    error InsufficientUnlockedBalance(address account, uint256 available, uint256 needed);
    error MemoTooLong(uint256 length);
    error EmptyHandleHash();

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    /// @notice Deploys UUSD and sets up every role in one step.
    /// @dev    All roles are passed explicitly, so it does not matter which address sends the
    ///         deployment transaction (the ABX CLI may deploy through a proxy).
    /// @param admin           Receives ADMIN (DEFAULT_ADMIN_ROLE): pause, thresholds, role management.
    /// @param approvers       Initial MINT_APPROVER keys (at least `threshold` of them).
    /// @param compliance      Receives COMPLIANCE_ROLE: freeze and unfreeze addresses.
    /// @param threshold       Number of distinct approvals required to mint (e.g. 2).
    /// @param holdingPeriod_  Lock time in seconds for chargeback-prone deposits (e.g. 120 for the demo).
    constructor(
        address admin,
        address[] memory approvers,
        address compliance,
        uint8 threshold,
        uint64 holdingPeriod_
    ) ERC20("Universal USD", "UUSD") {
        if (admin == address(0) || compliance == address(0)) revert ZeroAddress();
        if (holdingPeriod_ > MAX_HOLDING_PERIOD) revert HoldingPeriodTooLong(holdingPeriod_);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(COMPLIANCE_ROLE, compliance);
        for (uint256 i = 0; i < approvers.length; i++) {
            if (approvers[i] == address(0)) revert ZeroAddress();
            _grantRole(MINT_APPROVER_ROLE, approvers[i]);
        }
        if (threshold == 0 || threshold > approverCount) revert InvalidThreshold(threshold, approverCount);

        mintThreshold = threshold;
        holdingPeriod = holdingPeriod_;
        emit MintThresholdUpdated(0, threshold);
        emit HoldingPeriodUpdated(0, holdingPeriod_);
    }

    // ---------------------------------------------------------------------
    // ERC-20 settings
    // ---------------------------------------------------------------------

    /// @notice UUSD uses 6 decimals, like USDC, so 1 UUSD = 1_000_000 base units.
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    // ---------------------------------------------------------------------
    // Multi-key minting
    // ---------------------------------------------------------------------

    /// @notice Opens a request to mint UUSD against an off-chain dollar deposit.
    /// @dev    Anyone may open a request (in production, the app backend; in the demo, the user's
    ///         wallet), but nothing is minted until `mintThreshold` approvers sign off. Each
    ///         off-chain deposit reference can back only one request, which stops double-minting
    ///         the same deposit.
    /// @param recipient   Wallet that will receive the UUSD.
    /// @param amount      Amount in base units (6 decimals).
    /// @param source      Rail the dollars arrived on; chargeback-prone sources trigger a holding period.
    /// @param depositRef  Unique reference to the off-chain deposit (e.g. a hash of the bank transaction id).
    /// @return id         Index of the new mint request.
    function requestMint(address recipient, uint256 amount, FundingSource source, bytes32 depositRef)
        external
        whenNotPaused
        returns (uint256 id)
    {
        if (recipient == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (_depositRefUsed[depositRef]) revert DepositRefAlreadyUsed(depositRef);

        _depositRefUsed[depositRef] = true;
        id = _mintRequests.length;
        _mintRequests.push(
            MintRequest({
                recipient: recipient,
                amount: amount,
                source: source,
                depositRef: depositRef,
                requester: msg.sender,
                approvals: 0,
                status: MintStatus.Pending,
                requestedAt: uint64(block.timestamp)
            })
        );
        emit MintRequested(id, recipient, amount, source, depositRef, msg.sender);
    }

    /// @notice Approves a pending mint request. The approval that reaches the threshold mints the tokens.
    /// @dev    Each approver can approve a given request once. When the request is executed, tokens from
    ///         Venmo, PayPal, Cash App or card deposits are locked for `holdingPeriod`.
    /// @param id  Index of the mint request.
    function approveMint(uint256 id) external onlyRole(MINT_APPROVER_ROLE) whenNotPaused {
        MintRequest storage req = _pendingRequest(id);
        if (_approvedBy[id][msg.sender]) revert AlreadyApproved(id, msg.sender);

        _approvedBy[id][msg.sender] = true;
        req.approvals += 1;
        emit MintApproved(id, msg.sender, req.approvals, mintThreshold);

        if (req.approvals >= mintThreshold) {
            req.status = MintStatus.Executed;
            _mint(req.recipient, req.amount);
            uint64 lockedUntil = 0;
            if (isChargebackProne(req.source)) {
                lockedUntil = _addLock(req.recipient, req.amount);
            }
            emit MintExecuted(id, req.recipient, req.amount, req.source, lockedUntil);
        }
    }

    /// @notice Rejects a pending mint request (e.g. the deposit never arrived). Frees its deposit reference.
    /// @param id  Index of the mint request.
    function rejectMint(uint256 id) external onlyRole(MINT_APPROVER_ROLE) {
        MintRequest storage req = _pendingRequest(id);
        req.status = MintStatus.Rejected;
        _depositRefUsed[req.depositRef] = false;
        emit MintRejected(id, msg.sender);
    }

    /// @notice Returns a mint request by index.
    /// @param id  Index of the mint request.
    function getMintRequest(uint256 id) external view returns (MintRequest memory) {
        if (id >= _mintRequests.length) revert UnknownMintRequest(id);
        return _mintRequests[id];
    }

    /// @notice Total number of mint requests ever created.
    function mintRequestCount() external view returns (uint256) {
        return _mintRequests.length;
    }

    /// @notice Whether `approver` has already approved mint request `id`.
    function hasApproved(uint256 id, address approver) external view returns (bool) {
        return _approvedBy[id][approver];
    }

    /// @notice Whether a deposit reference is already backing a pending or executed request.
    function isDepositRefUsed(bytes32 depositRef) external view returns (bool) {
        return _depositRefUsed[depositRef];
    }

    /// @notice Whether deposits from `source` can be reversed by the payer (chargebacks), and so need a hold.
    /// @param source  The funding source.
    function isChargebackProne(FundingSource source) public pure returns (bool) {
        return source == FundingSource.Venmo || source == FundingSource.PayPal || source == FundingSource.CashApp
            || source == FundingSource.Card;
    }

    // ---------------------------------------------------------------------
    // Holding period
    // ---------------------------------------------------------------------

    /// @notice Amount of `account`'s balance that is currently locked by the holding period.
    /// @param account  The wallet to check.
    function lockedBalanceOf(address account) public view returns (uint256) {
        Lock memory l = _locks[account];
        if (block.timestamp >= l.lockedUntil) return 0;
        uint256 bal = balanceOf(account);
        return l.amount < bal ? l.amount : bal;
    }

    /// @notice Amount `account` can send or cash out right now (balance minus locked funds).
    /// @param account  The wallet to check.
    function spendableBalanceOf(address account) public view returns (uint256) {
        return balanceOf(account) - lockedBalanceOf(account);
    }

    /// @notice Locked amount and the time it unlocks (0 if nothing is locked).
    /// @param account  The wallet to check.
    function lockInfo(address account) external view returns (uint256 amount, uint64 lockedUntil) {
        amount = lockedBalanceOf(account);
        lockedUntil = amount == 0 ? 0 : _locks[account].lockedUntil;
    }

    // ---------------------------------------------------------------------
    // Payments and cash-out
    // ---------------------------------------------------------------------

    /// @notice Pays another wallet and records a short memo for the Venmo-style activity feed.
    /// @param to      Recipient wallet.
    /// @param amount  Amount in base units (6 decimals).
    /// @param memo    Up to 64 bytes of text, e.g. "Pizza 🍕". Public on chain, so keep it non-sensitive.
    function pay(address to, uint256 amount, string calldata memo) external {
        if (amount == 0) revert ZeroAmount();
        if (bytes(memo).length > MAX_MEMO_BYTES) revert MemoTooLong(bytes(memo).length);
        _transfer(msg.sender, to, amount);
        emit Payment(msg.sender, to, amount, memo);
    }

    /// @notice Burns UUSD so the partner bank can pay the same dollars out on an off-chain rail.
    /// @dev    Privacy: the recipient's Venmo/Zelle/PayPal handle never touches the chain. The app hashes
    ///         it in the browser and only the hash is stored in the event; the partner bank receives the
    ///         plaintext handle over its own private channel and checks it against this hash.
    /// @param amount               Amount in base units to burn and pay out.
    /// @param rail                 Payout rail.
    /// @param recipientHandleHash  keccak256 of the payout handle (e.g. of "@alex-columbia").
    /// @return id                  Cash-out id for the partner bank to reference.
    function cashOut(uint256 amount, PayoutRail rail, bytes32 recipientHandleHash) external returns (uint256 id) {
        if (amount == 0) revert ZeroAmount();
        if (recipientHandleHash == bytes32(0)) revert EmptyHandleHash();
        _burn(msg.sender, amount);
        id = cashOutCount++;
        emit CashOutRequested(id, msg.sender, amount, rail, recipientHandleHash);
    }

    // ---------------------------------------------------------------------
    // Compliance and admin
    // ---------------------------------------------------------------------

    /// @notice Freezes an address under a lawful order: it can no longer send, receive or cash out.
    /// @param account  Address to freeze.
    function freeze(address account) external onlyRole(COMPLIANCE_ROLE) {
        if (account == address(0)) revert ZeroAddress();
        _frozen[account] = true;
        emit Frozen(account, msg.sender);
    }

    /// @notice Lifts a freeze.
    /// @param account  Address to unfreeze.
    function unfreeze(address account) external onlyRole(COMPLIANCE_ROLE) {
        _frozen[account] = false;
        emit Unfrozen(account, msg.sender);
    }

    /// @notice Whether `account` is frozen.
    function isFrozen(address account) external view returns (bool) {
        return _frozen[account];
    }

    /// @notice Stops all minting, transfers, payments and cash-outs (emergency brake).
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /// @notice Resumes normal operation after a pause.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Changes how many approvals a mint needs. Must be between 1 and the number of approvers.
    /// @dev    Applies to approvals given after the change, including on already-pending requests.
    /// @param newThreshold  New number of required approvals.
    function setMintThreshold(uint8 newThreshold) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newThreshold == 0 || newThreshold > approverCount) revert InvalidThreshold(newThreshold, approverCount);
        emit MintThresholdUpdated(mintThreshold, newThreshold);
        mintThreshold = newThreshold;
    }

    /// @notice Changes the holding period for future chargeback-prone mints (max 30 days).
    /// @param newPeriod  New holding period in seconds.
    function setHoldingPeriod(uint64 newPeriod) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newPeriod > MAX_HOLDING_PERIOD) revert HoldingPeriodTooLong(newPeriod);
        emit HoldingPeriodUpdated(holdingPeriod, newPeriod);
        holdingPeriod = newPeriod;
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    /// @dev Single choke point for every balance change (transfer, pay, mint, burn, escrow).
    ///      Enforces the pause, freezes and the holding-period lock.
    function _update(address from, address to, uint256 value) internal override {
        _requireNotPaused();
        if (from != address(0)) {
            if (_frozen[from]) revert AccountFrozen(from);
            uint256 available = spendableBalanceOf(from);
            if (value > available) revert InsufficientUnlockedBalance(from, available, value);
        }
        if (to != address(0) && _frozen[to]) revert AccountFrozen(to);
        super._update(from, to, value);
    }

    /// @dev Adds `amount` to the account's lock and restarts the timer. Any still-locked amount is
    ///      kept in the same bucket (simple, slightly conservative).
    function _addLock(address account, uint256 amount) private returns (uint64 lockedUntil) {
        Lock storage l = _locks[account];
        uint256 stillLocked = block.timestamp < l.lockedUntil ? l.amount : 0;
        lockedUntil = uint64(block.timestamp) + holdingPeriod;
        l.amount = stillLocked + amount;
        l.lockedUntil = lockedUntil;
    }

    /// @dev Loads a request and checks it exists and is pending.
    function _pendingRequest(uint256 id) private view returns (MintRequest storage req) {
        if (id >= _mintRequests.length) revert UnknownMintRequest(id);
        req = _mintRequests[id];
        if (req.status != MintStatus.Pending) revert MintRequestNotPending(id);
    }

    /// @dev Keeps `approverCount` in sync so thresholds can be validated.
    function _grantRole(bytes32 role, address account) internal override returns (bool granted) {
        granted = super._grantRole(role, account);
        if (granted && role == MINT_APPROVER_ROLE) approverCount++;
    }

    /// @dev Keeps `approverCount` in sync and refuses to drop below the current threshold.
    function _revokeRole(bytes32 role, address account) internal override returns (bool revoked) {
        revoked = super._revokeRole(role, account);
        if (revoked && role == MINT_APPROVER_ROLE) {
            approverCount--;
            if (approverCount < mintThreshold) revert InvalidThreshold(mintThreshold, approverCount);
        }
    }
}
