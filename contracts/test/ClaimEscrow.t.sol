// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseTest} from "./Base.t.sol";
import {UUSD} from "../src/UUSD.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract ClaimEscrowTest is BaseTest {
    uint256 internal claimKey;
    address internal claimSigner;

    function setUp() public override {
        super.setUp();
        (claimSigner, claimKey) = makeAddrAndKey("claim-link-key");
        _mint(alice, 100 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(alice);
        uusd.approve(address(escrow), type(uint256).max);
    }

    function _createClaim(uint256 amount) internal returns (uint256 id) {
        vm.prank(alice);
        id = escrow.createClaim(amount, claimSigner, unicode"Pizza 🍕");
    }

    /// @dev What the recipient's browser does: sign the digest for its own address with the link key.
    function _sign(uint256 key, uint256 id, address claimer) internal view returns (bytes memory) {
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(escrow.claimDigest(id, claimer));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_CreateAndClaim() public {
        uint256 id = _createClaim(25 * ONE);
        assertEq(uusd.balanceOf(address(escrow)), 25 * ONE);

        bytes memory sig = _sign(claimKey, id, bob);
        vm.prank(bob);
        escrow.claim(id, sig);

        assertEq(uusd.balanceOf(bob), 25 * ONE);
        ClaimEscrow.Claim memory c = escrow.getClaim(id);
        assertEq(uint8(c.status), uint8(ClaimEscrow.ClaimStatus.Claimed));
        assertEq(c.claimedBy, bob);
        assertEq(c.memo, unicode"Pizza 🍕");
    }

    function test_RevertWhen_WrongClaimCode() public {
        uint256 id = _createClaim(25 * ONE);
        (, uint256 wrongKey) = makeAddrAndKey("wrong");
        bytes memory sig = _sign(wrongKey, id, bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ClaimEscrow.WrongClaimCode.selector, id));
        escrow.claim(id, sig);
    }

    function test_RevertWhen_FrontRunnerReusesSignature() public {
        uint256 id = _createClaim(25 * ONE);
        bytes memory bobsSig = _sign(claimKey, id, bob);
        // Mallory copies Bob's pending transaction and submits it first from her own wallet.
        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(ClaimEscrow.WrongClaimCode.selector, id));
        escrow.claim(id, bobsSig);
        // Bob's own claim still works.
        vm.prank(bob);
        escrow.claim(id, bobsSig);
        assertEq(uusd.balanceOf(bob), 25 * ONE);
    }

    function test_RevertWhen_ClaimExpired() public {
        uint256 id = _createClaim(25 * ONE);
        vm.warp(block.timestamp + WINDOW);
        bytes memory sig = _sign(claimKey, id, bob);
        vm.prank(bob);
        vm.expectRevert();
        escrow.claim(id, sig);
    }

    function test_RevertWhen_DoubleClaim() public {
        uint256 id = _createClaim(25 * ONE);
        bytes memory sig = _sign(claimKey, id, bob);
        vm.startPrank(bob);
        escrow.claim(id, sig);
        vm.expectRevert(abi.encodeWithSelector(ClaimEscrow.ClaimNotOpen.selector, id));
        escrow.claim(id, sig);
        vm.stopPrank();
    }

    function test_ReclaimAfterExpiry() public {
        uint256 id = _createClaim(25 * ONE);
        vm.warp(block.timestamp + WINDOW);
        vm.prank(alice);
        escrow.reclaim(id);
        assertEq(uusd.balanceOf(alice), 100 * ONE);
        assertEq(uint8(escrow.getClaim(id).status), uint8(ClaimEscrow.ClaimStatus.Reclaimed));
    }

    function test_RevertWhen_ReclaimBeforeExpiry() public {
        uint256 id = _createClaim(25 * ONE);
        vm.prank(alice);
        vm.expectRevert();
        escrow.reclaim(id);
    }

    function test_RevertWhen_NonSenderReclaims() public {
        uint256 id = _createClaim(25 * ONE);
        vm.warp(block.timestamp + WINDOW);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ClaimEscrow.NotClaimSender.selector, id));
        escrow.reclaim(id);
    }

    function test_RevertWhen_EscrowingLockedFunds() public {
        _mint(bob, 10 * ONE, UUSD.FundingSource.Venmo, "v-1");
        vm.startPrank(bob);
        uusd.approve(address(escrow), type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(UUSD.InsufficientUnlockedBalance.selector, bob, 0, 10 * ONE));
        escrow.createClaim(10 * ONE, claimSigner, "locked");
        vm.stopPrank();
    }

    function test_RevertWhen_ClaimWhilePaused() public {
        uint256 id = _createClaim(25 * ONE);
        vm.prank(admin);
        uusd.pause();
        bytes memory sig = _sign(claimKey, id, bob);
        vm.prank(bob);
        vm.expectRevert();
        escrow.claim(id, sig);
    }

    function test_RevertWhen_FrozenClaimer() public {
        uint256 id = _createClaim(25 * ONE);
        vm.prank(compliance);
        uusd.freeze(bob);
        bytes memory sig = _sign(claimKey, id, bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(UUSD.AccountFrozen.selector, bob));
        escrow.claim(id, sig);
    }
}
