/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Address, Contract, ContractProvider } from "@ton/core";

export class JettonWallet implements Contract {
    static create(address: Address) {
        return new JettonWallet(address);
    }

    readonly address: Address;

    private constructor(address: Address) {
        this.address = address;
    }

    /**
     * Returns 0n for uninitialized and frozen wallets. A frozen wallet's
     * stored jetton balance is unavailable until the wallet is unfrozen.
     */
    async getBalance(provider: ContractProvider) {
        let state = await provider.getState();
        if (state.state.type !== "active") {
            return 0n;
        }
        let res = await provider.get("get_wallet_data", []);
        return res.stack.readBigNumber();
    }
}
