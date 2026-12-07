// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {UUSD} from "../src/UUSD.sol";
import {ReserveAttestor} from "../src/ReserveAttestor.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";

/// @notice LOCAL REHEARSAL ONLY: deploys to an Anvil dev chain using Anvil's public test accounts.
///         Run with: forge script script/DeployLocal.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
///         The real Arbitrum Sepolia deployment goes through the ABX CLI with MetaMask signing.
contract DeployLocal is Script {
    // Anvil's default accounts #0 and #1 (publicly known test keys; never use on a real network).
    address constant ADMIN = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address constant APPROVER2 = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;

    function run() external {
        address[] memory approvers = new address[](2);
        approvers[0] = ADMIN;
        approvers[1] = APPROVER2;

        vm.startBroadcast();
        UUSD uusd = new UUSD(ADMIN, approvers, ADMIN, 2, 2 minutes);
        ReserveAttestor attestor = new ReserveAttestor(
            uusd,
            ADMIN,
            "2026-11",
            15_000e6,
            8_000e6,
            2_000e6,
            keccak256("Universal Payments sample reserve report 2026-11"),
            ""
        );
        ClaimEscrow escrow = new ClaimEscrow(uusd, ADMIN, 7 days);
        vm.stopBroadcast();

        console.log("UUSD", address(uusd));
        console.log("ReserveAttestor", address(attestor));
        console.log("ClaimEscrow", address(escrow));
    }
}
