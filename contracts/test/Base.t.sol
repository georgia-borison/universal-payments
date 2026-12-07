// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {UUSD} from "../src/UUSD.sol";
import {ReserveAttestor} from "../src/ReserveAttestor.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";

/// @dev Shared setup: admin, two approvers, compliance, and two students (Alice and Bob).
abstract contract BaseTest is Test {
    UUSD internal uusd;
    ReserveAttestor internal attestor;
    ClaimEscrow internal escrow;

    address internal admin = makeAddr("admin");
    address internal approver1 = makeAddr("approver1");
    address internal approver2 = makeAddr("approver2");
    address internal compliance = makeAddr("compliance");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal mallory = makeAddr("mallory");

    uint256 internal constant ONE = 1e6; // 1 UUSD
    uint64 internal constant HOLD = 2 minutes;
    uint64 internal constant WINDOW = 7 days;

    function setUp() public virtual {
        address[] memory approvers = new address[](2);
        approvers[0] = approver1;
        approvers[1] = approver2;
        uusd = new UUSD(admin, approvers, compliance, 2, HOLD);
        attestor = new ReserveAttestor(
            uusd, admin, "2026-11", 600_000 * ONE, 300_000 * ONE, 100_000 * ONE, keccak256("report.pdf"), ""
        );
        escrow = new ClaimEscrow(uusd, admin, WINDOW);
    }

    /// @dev Requests and fully approves a mint; returns the request id.
    function _mint(address to, uint256 amount, UUSD.FundingSource source, bytes32 ref) internal returns (uint256 id) {
        vm.prank(to);
        id = uusd.requestMint(to, amount, source, ref);
        vm.prank(approver1);
        uusd.approveMint(id);
        vm.prank(approver2);
        uusd.approveMint(id);
    }
}
