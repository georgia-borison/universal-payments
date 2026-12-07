// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseTest} from "./Base.t.sol";
import {UUSD} from "../src/UUSD.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

contract UUSDTest is BaseTest {
    // ----- setup -----

    function test_Setup() public view {
        assertEq(uusd.decimals(), 6);
        assertEq(uusd.mintThreshold(), 2);
        assertEq(uusd.approverCount(), 2);
        assertEq(uusd.holdingPeriod(), HOLD);
        assertTrue(uusd.hasRole(uusd.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(uusd.hasRole(uusd.COMPLIANCE_ROLE(), compliance));
    }

    function test_RevertWhen_ConstructorThresholdAboveApprovers() public {
        address[] memory one = new address[](1);
        one[0] = approver1;
        vm.expectRevert(abi.encodeWithSelector(UUSD.InvalidThreshold.selector, 2, 1));
        new UUSD(admin, one, compliance, 2, HOLD);
    }

    // ----- multi-key minting -----

    function test_MintFromZelle_NotLocked() public {
        _mint(alice, 100 * ONE, UUSD.FundingSource.Zelle, "zelle-1");
        assertEq(uusd.balanceOf(alice), 100 * ONE);
        assertEq(uusd.spendableBalanceOf(alice), 100 * ONE);
        assertEq(uusd.lockedBalanceOf(alice), 0);
    }

    function test_MintFromVenmo_LockedThenUnlocks() public {
        _mint(alice, 50 * ONE, UUSD.FundingSource.Venmo, "venmo-1");
        assertEq(uusd.balanceOf(alice), 50 * ONE);
        assertEq(uusd.spendableBalanceOf(alice), 0);
        (uint256 locked, uint64 until) = uusd.lockInfo(alice);
        assertEq(locked, 50 * ONE);
        assertEq(until, block.timestamp + HOLD);

        vm.warp(block.timestamp + HOLD);
        assertEq(uusd.spendableBalanceOf(alice), 50 * ONE);
        vm.prank(alice);
        uusd.pay(bob, 50 * ONE, "rent");
        assertEq(uusd.balanceOf(bob), 50 * ONE);
    }

    function test_ThresholdNotMet_NoMint() public {
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        vm.prank(approver1);
        uusd.approveMint(id);
        assertEq(uusd.balanceOf(alice), 0);
        UUSD.MintRequest memory r = uusd.getMintRequest(id);
        assertEq(r.approvals, 1);
        assertEq(uint8(r.status), uint8(UUSD.MintStatus.Pending));
    }

    function test_RevertWhen_DoubleApproval() public {
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        vm.startPrank(approver1);
        uusd.approveMint(id);
        vm.expectRevert(abi.encodeWithSelector(UUSD.AlreadyApproved.selector, id, approver1));
        uusd.approveMint(id);
        vm.stopPrank();
    }

    function test_RevertWhen_DepositRefReplayed() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "same-ref");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.DepositRefAlreadyUsed.selector, bytes32("same-ref")));
        uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "same-ref");
    }

    function test_RevertWhen_NonApproverApproves() public {
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        bytes32 role = uusd.MINT_APPROVER_ROLE();
        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, mallory, role));
        uusd.approveMint(id);
    }

    function test_RevertWhen_ApprovingExecutedRequest() public {
        uint256 id = _mint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        vm.prank(approver1);
        vm.expectRevert(abi.encodeWithSelector(UUSD.MintRequestNotPending.selector, id));
        uusd.approveMint(id);
    }

    function test_RejectFreesDepositRef() public {
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        vm.prank(approver1);
        uusd.rejectMint(id);
        assertFalse(uusd.isDepositRefUsed("bank-1"));
        vm.prank(alice);
        uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
    }

    function test_AdminCanChangeThreshold() public {
        vm.prank(admin);
        uusd.setMintThreshold(1);
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "bank-1");
        vm.prank(approver1);
        uusd.approveMint(id);
        assertEq(uusd.balanceOf(alice), 10 * ONE);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(UUSD.InvalidThreshold.selector, 3, 2));
        uusd.setMintThreshold(3);
    }

    /// @dev The testnet launch path: deploy 1-of-1 with only the admin, add a teammate later, raise to 2-of-2.
    function test_StartSoloThenAddApprover() public {
        address[] memory solo = new address[](1);
        solo[0] = admin;
        UUSD t = new UUSD(admin, solo, admin, 1, HOLD);
        assertEq(t.approverCount(), 1);

        bytes32 role = t.MINT_APPROVER_ROLE();
        vm.startPrank(admin);
        t.grantRole(role, approver2);
        assertEq(t.approverCount(), 2);
        t.setMintThreshold(2);
        // Can't drop below the threshold by removing an approver.
        vm.expectRevert(abi.encodeWithSelector(UUSD.InvalidThreshold.selector, 2, 1));
        t.revokeRole(role, approver2);
        vm.stopPrank();

        vm.prank(alice);
        uint256 id = t.requestMint(alice, 5 * ONE, UUSD.FundingSource.Zelle, "z-solo");
        vm.prank(admin);
        t.approveMint(id);
        assertEq(t.balanceOf(alice), 0); // 1 of 2: not yet
        vm.prank(approver2);
        t.approveMint(id);
        assertEq(t.balanceOf(alice), 5 * ONE);
    }

    // ----- holding period -----

    function test_RevertWhen_TransferDuringHoldingPeriod() public {
        _mint(alice, 50 * ONE, UUSD.FundingSource.PayPal, "pp-1");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.InsufficientUnlockedBalance.selector, alice, 0, 1 * ONE));
        uusd.transfer(bob, 1 * ONE);
    }

    function test_RevertWhen_CashOutDuringHoldingPeriod() public {
        _mint(alice, 50 * ONE, UUSD.FundingSource.CashApp, "ca-1");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.InsufficientUnlockedBalance.selector, alice, 0, 5 * ONE));
        uusd.cashOut(5 * ONE, UUSD.PayoutRail.Zelle, keccak256("@alice"));
    }

    function test_UnlockedPartCanMoveDuringHold() public {
        _mint(alice, 30 * ONE, UUSD.FundingSource.Zelle, "z-1");
        _mint(alice, 20 * ONE, UUSD.FundingSource.Venmo, "v-1");
        assertEq(uusd.spendableBalanceOf(alice), 30 * ONE);
        vm.prank(alice);
        uusd.pay(bob, 30 * ONE, "dinner");
        vm.prank(alice);
        vm.expectRevert();
        uusd.pay(bob, 1, "too much");
    }

    // ----- payments and cash-out -----

    function test_PayEmitsMemo() public {
        _mint(alice, 20 * ONE, UUSD.FundingSource.Bank, "b-1");
        vm.expectEmit(true, true, false, true, address(uusd));
        emit UUSD.Payment(alice, bob, 12 * ONE, unicode"Pizza 🍕");
        vm.prank(alice);
        uusd.pay(bob, 12 * ONE, unicode"Pizza 🍕");
        assertEq(uusd.balanceOf(bob), 12 * ONE);
    }

    function test_RevertWhen_MemoTooLong() public {
        _mint(alice, 20 * ONE, UUSD.FundingSource.Bank, "b-1");
        string memory memo = "0123456789012345678901234567890123456789012345678901234567890123456789";
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.MemoTooLong.selector, 70));
        uusd.pay(bob, 1 * ONE, memo);
    }

    function test_CashOutBurnsAndEmitsHash() public {
        _mint(alice, 40 * ONE, UUSD.FundingSource.Zelle, "z-1");
        bytes32 h = keccak256("@alice-cu");
        vm.expectEmit(true, true, false, true, address(uusd));
        emit UUSD.CashOutRequested(0, alice, 15 * ONE, UUSD.PayoutRail.Venmo, h);
        vm.prank(alice);
        uusd.cashOut(15 * ONE, UUSD.PayoutRail.Venmo, h);
        assertEq(uusd.balanceOf(alice), 25 * ONE);
        assertEq(uusd.totalSupply(), 25 * ONE);
        assertEq(uusd.cashOutCount(), 1);
    }

    function test_RevertWhen_CashOutEmptyHandle() public {
        _mint(alice, 40 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(alice);
        vm.expectRevert(UUSD.EmptyHandleHash.selector);
        uusd.cashOut(1 * ONE, UUSD.PayoutRail.Venmo, bytes32(0));
    }

    // ----- freeze -----

    function test_RevertWhen_FrozenSends() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(compliance);
        uusd.freeze(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.AccountFrozen.selector, alice));
        uusd.pay(bob, 1 * ONE, "x");
    }

    function test_RevertWhen_FrozenReceives() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(compliance);
        uusd.freeze(bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.AccountFrozen.selector, bob));
        uusd.transfer(bob, 1 * ONE);
    }

    function test_RevertWhen_FrozenCashesOut() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(compliance);
        uusd.freeze(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UUSD.AccountFrozen.selector, alice));
        uusd.cashOut(1 * ONE, UUSD.PayoutRail.Bank, keccak256("acct"));
    }

    function test_UnfreezeRestores() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.startPrank(compliance);
        uusd.freeze(alice);
        uusd.unfreeze(alice);
        vm.stopPrank();
        vm.prank(alice);
        uusd.pay(bob, 1 * ONE, "ok");
    }

    function test_RevertWhen_NonComplianceFreezes() public {
        vm.prank(alice);
        vm.expectRevert();
        uusd.freeze(bob);
    }

    // ----- pause -----

    function test_RevertWhen_PausedTransfer() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.prank(admin);
        uusd.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        uusd.pay(bob, 1 * ONE, "x");
    }

    function test_RevertWhen_PausedMint() public {
        vm.prank(alice);
        uint256 id = uusd.requestMint(alice, 10 * ONE, UUSD.FundingSource.Bank, "b-1");
        vm.prank(admin);
        uusd.pause();
        vm.prank(approver1);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        uusd.approveMint(id);
    }

    function test_UnpauseRestores() public {
        _mint(alice, 10 * ONE, UUSD.FundingSource.Zelle, "z-1");
        vm.startPrank(admin);
        uusd.pause();
        uusd.unpause();
        vm.stopPrank();
        vm.prank(alice);
        uusd.pay(bob, 1 * ONE, "ok");
    }
}
