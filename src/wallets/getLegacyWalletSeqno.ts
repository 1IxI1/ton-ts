import { Cell, ContractProvider } from "@ton/core";

export async function getLegacyWalletSeqno(
    provider: ContractProvider,
    init: { code: Cell; data: Cell },
) {
    const { state } = await provider.getState();
    if (state.type !== "active") {
        return 0;
    }

    // V1–V3 store seqno first in a fixed-size data cell. Only use this
    // layout when the deployed code matches the wallet revision.
    if (state.code && state.data) {
        try {
            const code = Cell.fromBoc(state.code);
            const data = Cell.fromBoc(state.data);
            if (
                code.length === 1 &&
                code[0].equals(init.code) &&
                data.length === 1 &&
                data[0].refs.length === 0 &&
                data[0].bits.length === init.data.bits.length
            ) {
                return data[0].beginParse().loadUint(32);
            }
        } catch {
            // Fall back to the getter if the provider returned an invalid BoC.
        }
    }

    const result = await provider.get("seqno", []);
    return result.stack.readNumber();
}
