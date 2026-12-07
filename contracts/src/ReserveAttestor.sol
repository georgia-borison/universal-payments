// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title Reserve attestations for Universal USD ("proof of reserves")
/// @notice The issuer publishes a monthly attestation of the dollars backing UUSD: total reserves,
///         their breakdown (cash, Treasury bills, repos) and a hash of the auditor's report. Anyone can
///         then compare the latest reserves with UUSD's live on-chain supply.
/// @dev    The reserve numbers are self-reported by the issuer; the report hash lets readers check that
///         the PDF they are shown is the one that was attested. An independent oracle or auditor key
///         would be the production upgrade.
contract ReserveAttestor is AccessControl {
    /// @notice One monthly reserve attestation. Amounts are in USD with 6 decimals, like UUSD.
    struct Attestation {
        string period;
        uint256 cash;
        uint256 tBills;
        uint256 repos;
        uint256 totalReserves;
        uint256 supplyAtPublish;
        bytes32 reportHash;
        string reportURI;
        uint64 publishedAt;
    }

    /// @notice The UUSD token whose supply the reserves are compared against.
    IERC20 public immutable uusd;

    Attestation[] private _attestations;

    /// @notice A new attestation was published.
    event AttestationPublished(
        uint256 indexed index,
        string period,
        uint256 totalReserves,
        uint256 cash,
        uint256 tBills,
        uint256 repos,
        uint256 supplyAtPublish,
        bytes32 reportHash,
        string reportURI
    );

    error ZeroAddress();
    error EmptyPeriod();
    error EmptyReportHash();
    error NoAttestation();
    error UnknownAttestation(uint256 index);

    /// @notice Deploys the attestor and publishes the first (seed) attestation in the same transaction.
    /// @dev    The admin is passed explicitly so the deploying address does not matter.
    /// @param uusd_       The UUSD token.
    /// @param admin       Receives ADMIN (DEFAULT_ADMIN_ROLE), the only role allowed to publish.
    /// @param period      Seed attestation period label, e.g. "2026-11".
    /// @param cash        Seed cash reserves (6 decimals).
    /// @param tBills      Seed Treasury bill reserves (6 decimals).
    /// @param repos       Seed repo reserves (6 decimals).
    /// @param reportHash  Seed keccak256 hash of the auditor report PDF.
    /// @param reportURI   Seed optional link to the report (may be empty).
    constructor(
        IERC20 uusd_,
        address admin,
        string memory period,
        uint256 cash,
        uint256 tBills,
        uint256 repos,
        bytes32 reportHash,
        string memory reportURI
    ) {
        if (address(uusd_) == address(0) || admin == address(0)) revert ZeroAddress();
        uusd = uusd_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _publish(period, cash, tBills, repos, reportHash, reportURI);
    }

    /// @notice Publishes a monthly reserve attestation. Total reserves are computed as cash + T-bills + repos.
    /// @param period      Period label, e.g. "2026-12".
    /// @param cash        Cash held at banks (USD, 6 decimals).
    /// @param tBills      Short-term US Treasury bills (USD, 6 decimals).
    /// @param repos       Overnight reverse repurchase agreements (USD, 6 decimals).
    /// @param reportHash  keccak256 hash of the auditor's report PDF.
    /// @param reportURI   Optional link to the report.
    function publishAttestation(
        string calldata period,
        uint256 cash,
        uint256 tBills,
        uint256 repos,
        bytes32 reportHash,
        string calldata reportURI
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _publish(period, cash, tBills, repos, reportHash, reportURI);
    }

    /// @notice The most recent attestation.
    function latestAttestation() external view returns (Attestation memory) {
        if (_attestations.length == 0) revert NoAttestation();
        return _attestations[_attestations.length - 1];
    }

    /// @notice An attestation by index (0 = oldest).
    /// @param index  Attestation index.
    function getAttestation(uint256 index) external view returns (Attestation memory) {
        if (index >= _attestations.length) revert UnknownAttestation(index);
        return _attestations[index];
    }

    /// @notice Number of attestations published.
    function attestationCount() external view returns (uint256) {
        return _attestations.length;
    }

    /// @notice Compares the latest attested reserves with UUSD's live supply.
    /// @return reserves     Latest attested total reserves (6 decimals; 0 if none).
    /// @return supply       Current UUSD total supply (6 decimals).
    /// @return ratioBps     Reserves / supply in basis points (10_000 = 100%); type(uint256).max if supply is 0.
    /// @return fullyBacked  True when reserves >= supply.
    function proofOfReserves()
        external
        view
        returns (uint256 reserves, uint256 supply, uint256 ratioBps, bool fullyBacked)
    {
        uint256 n = _attestations.length;
        reserves = n == 0 ? 0 : _attestations[n - 1].totalReserves;
        supply = uusd.totalSupply();
        ratioBps = supply == 0 ? type(uint256).max : (reserves * 10_000) / supply;
        fullyBacked = reserves >= supply;
    }

    /// @dev Validates and stores an attestation, then emits the event.
    function _publish(
        string memory period,
        uint256 cash,
        uint256 tBills,
        uint256 repos,
        bytes32 reportHash,
        string memory reportURI
    ) private {
        if (bytes(period).length == 0) revert EmptyPeriod();
        if (reportHash == bytes32(0)) revert EmptyReportHash();
        uint256 total = cash + tBills + repos;
        uint256 supply = uusd.totalSupply();
        _attestations.push(
            Attestation({
                period: period,
                cash: cash,
                tBills: tBills,
                repos: repos,
                totalReserves: total,
                supplyAtPublish: supply,
                reportHash: reportHash,
                reportURI: reportURI,
                publishedAt: uint64(block.timestamp)
            })
        );
        emit AttestationPublished(
            _attestations.length - 1, period, total, cash, tBills, repos, supply, reportHash, reportURI
        );
    }
}
