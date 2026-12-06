// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

contract Settlement {
    error InvalidPayment();
    error AlreadySettled();
    error TransferFailed();
    error ReentrantPayment();

    mapping(bytes32 => bool) public settled;
    bool private active;

    event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount);

    function pay(bytes32 commitment, address payable payee) external payable {
        if (active) revert ReentrantPayment();
        if (msg.value == 0 || payee == address(0) || commitment == bytes32(0)) revert InvalidPayment();
        if (settled[commitment]) revert AlreadySettled();

        active = true;
        settled[commitment] = true;
        (bool sent,) = payee.call{value: msg.value}("");
        if (!sent) revert TransferFailed();
        emit PaymentSettled(commitment, msg.sender, payee, msg.value);
        active = false;
    }
}
