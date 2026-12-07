// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseTest} from "./Base.t.sol";
import {UUSD} from "../src/UUSD.sol";
import {ReserveAttestor} from "../src/ReserveAttestor.sol";

contract ReserveAttestorTest is BaseTest {
    function test_SeedAttestation() public view {
        assertEq(attestor.attestationCount(), 1);
        ReserveAttestor.Attestation memory a = attestor.latestAttestation();
        assertEq(a.period, "2026-11");
        assertEq(a.totalReserves, 1_000_000 * ONE);
        assertEq(a.reportHash, keccak256("report.pdf"));
    }

    function test_ProofOfReserves_NoSupply() public view {
        (uint256 reserves, uint256 supply, uint256 ratio, bool backed) = attestor.proofOfReserves();
        assertEq(reserves, 1_000_000 * ONE);
        assertEq(supply, 0);
        assertEq(ratio, type(uint256).max);
        assertTrue(backed);
    }

    function test_ProofOfReserves_TracksSupply() public {
        _mint(alice, 500_000 * ONE, UUSD.FundingSource.Bank, "b-1");
        (, uint256 supply, uint256 ratio, bool backed) = attestor.proofOfReserves();
        assertEq(supply, 500_000 * ONE);
        assertEq(ratio, 20_000); // 200%
        assertTrue(backed);

        _mint(bob, 600_000 * ONE, UUSD.FundingSource.Bank, "b-2");
        (,, ratio, backed) = attestor.proofOfReserves();
        assertEq(ratio, 9_090); // 90.9%
        assertFalse(backed);
    }

    function test_PublishNewAttestation() public {
        _mint(alice, 100 * ONE, UUSD.FundingSource.Bank, "b-1");
        vm.prank(admin);
        attestor.publishAttestation("2026-12", 1 * ONE, 2 * ONE, 3 * ONE, keccak256("dec.pdf"), "ipfs://x");
        ReserveAttestor.Attestation memory a = attestor.latestAttestation();
        assertEq(a.period, "2026-12");
        assertEq(a.totalReserves, 6 * ONE);
        assertEq(a.supplyAtPublish, 100 * ONE);
        assertEq(attestor.attestationCount(), 2);
        assertEq(attestor.getAttestation(0).period, "2026-11");
    }

    function test_RevertWhen_NonAdminPublishes() public {
        vm.prank(mallory);
        vm.expectRevert();
        attestor.publishAttestation("2026-12", 1, 1, 1, keccak256("x"), "");
    }

    function test_RevertWhen_EmptyReportHash() public {
        vm.prank(admin);
        vm.expectRevert(ReserveAttestor.EmptyReportHash.selector);
        attestor.publishAttestation("2026-12", 1, 1, 1, bytes32(0), "");
    }

    function test_RevertWhen_EmptyPeriod() public {
        vm.prank(admin);
        vm.expectRevert(ReserveAttestor.EmptyPeriod.selector);
        attestor.publishAttestation("", 1, 1, 1, keccak256("x"), "");
    }
}
