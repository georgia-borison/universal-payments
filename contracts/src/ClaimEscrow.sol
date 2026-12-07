// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title Claim links: pay someone who is not on Universal Payments yet
/// @notice A sender locks UUSD here and shares a link. Whoever opens the link can claim the money
///         to their own wallet, which turns every payment into an invite (the growth loop). If nobody
///         claims before the expiry, the sender takes the money back.
/// @dev    Front-running protection: the secret in the link is a throwaway private key generated in the
///         sender's browser. The escrow stores only that key's public address (`claimSigner`). To claim,
///         the recipient's browser uses the key to sign "claim #id for <my wallet>". The contract pays
///         only the wallet named in the signature (msg.sender), so a bot that copies the transaction from
///         the mempool cannot redirect the funds: one transaction, no commit-reveal delay.
contract ClaimEscrow is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Maximum memo length in bytes.
    uint256 public constant MAX_MEMO_BYTES = 64;

    /// @notice Bounds for the claim window an admin can set.
    uint64 public constant MIN_CLAIM_WINDOW = 1 minutes;
    uint64 public constant MAX_CLAIM_WINDOW = 30 days;

    /// @notice Lifecycle of a claim link.
    enum ClaimStatus {
        None,
        Open,
        Claimed,
        Reclaimed
    }

    /// @notice One claim link's escrowed payment.
    struct Claim {
        address sender;
        uint256 amount;
        address claimSigner;
        uint64 expiresAt;
        ClaimStatus status;
        address claimedBy;
        string memo;
    }

    /// @notice The UUSD token held in escrow.
    IERC20 public immutable uusd;

    /// @notice How long a new claim link stays claimable, in seconds.
    uint64 public claimWindow;

    Claim[] private _claims;

    /// @notice A sender created a claim link and locked funds.
    event ClaimCreated(
        uint256 indexed id,
        address indexed sender,
        uint256 amount,
        address indexed claimSigner,
        uint64 expiresAt,
        string memo
    );

    /// @notice A recipient claimed a link to their wallet.
    event Claimed(uint256 indexed id, address indexed claimer, uint256 amount);

    /// @notice The sender took back an expired, unclaimed link.
    event Reclaimed(uint256 indexed id, address indexed sender, uint256 amount);

    /// @notice The admin changed the claim window for new links.
    event ClaimWindowUpdated(uint64 oldWindow, uint64 newWindow);

    error ZeroAddress();
    error ZeroAmount();
    error MemoTooLong(uint256 length);
    error InvalidClaimWindow(uint64 window);
    error UnknownClaim(uint256 id);
    error ClaimNotOpen(uint256 id);
    error ClaimExpired(uint256 id, uint64 expiresAt);
    error ClaimNotExpired(uint256 id, uint64 expiresAt);
    error WrongClaimCode(uint256 id);
    error NotClaimSender(uint256 id);

    /// @notice Deploys the escrow.
    /// @param uusd_        The UUSD token.
    /// @param admin        Receives ADMIN (DEFAULT_ADMIN_ROLE): can change the claim window.
    /// @param claimWindow_ Seconds a link stays claimable (e.g. 7 days).
    constructor(IERC20 uusd_, address admin, uint64 claimWindow_) {
        if (address(uusd_) == address(0) || admin == address(0)) revert ZeroAddress();
        if (claimWindow_ < MIN_CLAIM_WINDOW || claimWindow_ > MAX_CLAIM_WINDOW) {
            revert InvalidClaimWindow(claimWindow_);
        }
        uusd = uusd_;
        claimWindow = claimWindow_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        emit ClaimWindowUpdated(0, claimWindow_);
    }

    /// @notice Locks UUSD for someone who is not on the app yet and returns the claim id for the link.
    /// @dev    The sender must first `approve` this contract on UUSD. The transfer goes through UUSD's own
    ///         rules, so frozen senders and funds still in a holding period cannot be escrowed.
    /// @param amount       Amount in base units (6 decimals).
    /// @param claimSigner  Address of the throwaway key whose private key is in the claim link.
    /// @param memo         Up to 64 bytes, e.g. "Pizza 🍕".
    /// @return id          Claim id to put in the link.
    function createClaim(uint256 amount, address claimSigner, string calldata memo)
        external
        nonReentrant
        returns (uint256 id)
    {
        if (amount == 0) revert ZeroAmount();
        if (claimSigner == address(0)) revert ZeroAddress();
        if (bytes(memo).length > MAX_MEMO_BYTES) revert MemoTooLong(bytes(memo).length);

        uint64 expiresAt = uint64(block.timestamp) + claimWindow;
        id = _claims.length;
        _claims.push(
            Claim({
                sender: msg.sender,
                amount: amount,
                claimSigner: claimSigner,
                expiresAt: expiresAt,
                status: ClaimStatus.Open,
                claimedBy: address(0),
                memo: memo
            })
        );
        emit ClaimCreated(id, msg.sender, amount, claimSigner, expiresAt, memo);

        uusd.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Claims a link's funds to the caller's wallet.
    /// @dev    `signature` is the claim key's EIP-191 signature over `claimDigest(id, msg.sender)`.
    ///         Because the digest names the claimer, a copied signature is useless to anyone else.
    /// @param id         Claim id from the link.
    /// @param signature  Signature produced in the recipient's browser with the key from the link.
    function claim(uint256 id, bytes calldata signature) external nonReentrant {
        Claim storage c = _openClaim(id);
        if (block.timestamp >= c.expiresAt) revert ClaimExpired(id, c.expiresAt);

        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(claimDigest(id, msg.sender));
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || recovered != c.claimSigner) revert WrongClaimCode(id);

        c.status = ClaimStatus.Claimed;
        c.claimedBy = msg.sender;
        emit Claimed(id, msg.sender, c.amount);

        uusd.safeTransfer(msg.sender, c.amount);
    }

    /// @notice Lets the sender take back a link that expired without being claimed.
    /// @param id  Claim id.
    function reclaim(uint256 id) external nonReentrant {
        Claim storage c = _openClaim(id);
        if (msg.sender != c.sender) revert NotClaimSender(id);
        if (block.timestamp < c.expiresAt) revert ClaimNotExpired(id, c.expiresAt);

        c.status = ClaimStatus.Reclaimed;
        emit Reclaimed(id, c.sender, c.amount);

        uusd.safeTransfer(c.sender, c.amount);
    }

    /// @notice The message a claim key must sign for `claimer` to claim link `id`.
    /// @dev    Binds the signature to this contract, this chain, the claim id and the claimer.
    /// @param id       Claim id.
    /// @param claimer  Wallet that will receive the funds.
    function claimDigest(uint256 id, address claimer) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), block.chainid, id, claimer));
    }

    /// @notice A claim by id.
    /// @param id  Claim id.
    function getClaim(uint256 id) external view returns (Claim memory) {
        if (id >= _claims.length) revert UnknownClaim(id);
        return _claims[id];
    }

    /// @notice Number of claim links ever created.
    function claimCount() external view returns (uint256) {
        return _claims.length;
    }

    /// @notice Changes how long new claim links stay claimable (1 minute to 30 days).
    /// @param newWindow  New window in seconds.
    function setClaimWindow(uint64 newWindow) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newWindow < MIN_CLAIM_WINDOW || newWindow > MAX_CLAIM_WINDOW) revert InvalidClaimWindow(newWindow);
        emit ClaimWindowUpdated(claimWindow, newWindow);
        claimWindow = newWindow;
    }

    /// @dev Loads a claim and checks it exists and is still open.
    function _openClaim(uint256 id) private view returns (Claim storage c) {
        if (id >= _claims.length) revert UnknownClaim(id);
        c = _claims[id];
        if (c.status != ClaimStatus.Open) revert ClaimNotOpen(id);
    }
}
