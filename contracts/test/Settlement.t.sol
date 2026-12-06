// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Settlement} from "../Settlement.sol";

interface Vm {
    function deal(address who, uint256 balance) external;
    function expectEmit(bool, bool, bool, bool, address) external;
    function expectRevert(bytes4) external;
}

contract RejectingReceiver {
    receive() external payable { revert(); }
}

contract SettlementTest {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant COMMITMENT = keccak256("agreement");
    address payable private constant PAYEE = payable(address(0x1234));
    Settlement private settlement;

    event PaymentSettled(bytes32 indexed commitment, address indexed payer, address indexed payee, uint256 amount);

    function setUp() external {
        settlement = new Settlement();
        VM.deal(address(this), 1 ether);
    }

    function testSettlesExactValueAndEmitsEvent() external {
        VM.expectEmit(true, true, true, true, address(settlement));
        emit PaymentSettled(COMMITMENT, address(this), PAYEE, 100);
        settlement.pay{value: 100}(COMMITMENT, PAYEE);
        require(PAYEE.balance == 100 && address(settlement).balance == 0);
    }

    function testRejectsReplay() external {
        settlement.pay{value: 100}(COMMITMENT, PAYEE);
        VM.expectRevert(Settlement.AlreadySettled.selector);
        settlement.pay{value: 100}(COMMITMENT, PAYEE);
    }

    function testRejectsZeroAmount() external {
        VM.expectRevert(Settlement.InvalidPayment.selector);
        settlement.pay(COMMITMENT, PAYEE);
    }

    function testRejectsZeroPayee() external {
        VM.expectRevert(Settlement.InvalidPayment.selector);
        settlement.pay{value: 100}(COMMITMENT, payable(address(0)));
    }

    function testRejectsZeroCommitment() external {
        VM.expectRevert(Settlement.InvalidPayment.selector);
        settlement.pay{value: 100}(bytes32(0), PAYEE);
    }

    function testRevertingReceiverDoesNotConsumeCommitment() external {
        address payable receiver = payable(address(new RejectingReceiver()));
        VM.expectRevert(Settlement.TransferFailed.selector);
        settlement.pay{value: 100}(COMMITMENT, receiver);
        settlement.pay{value: 100}(COMMITMENT, PAYEE);
        require(PAYEE.balance == 100);
    }
}
