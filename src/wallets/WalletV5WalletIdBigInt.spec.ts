import { beginCell, Cell, Slice } from "@ton/core";
import {
    loadWalletIdV5Beta,
    storeWalletIdV5Beta,
    WalletIdV5Beta,
} from "./v5beta/WalletV5BetaWalletId";
import { loadWalletIdV5R1, storeWalletIdV5R1 } from "./v5r1/WalletV5R1WalletId";

function expectRoundTrip<T>(
    packed: Cell,
    load: (value: bigint | Buffer | Slice) => T,
    expected: T,
) {
    const bits = packed.bits.length;
    const slice = beginCell()
        .storeBit(1)
        .storeBits(packed.bits)
        .storeBit(1)
        .endCell()
        .beginParse()
        .skip(1);

    expect(load(slice)).toEqual(expected);
    expect(slice.remainingBits).toBe(1);
    expect(load(packed.beginParse().loadBuffer(bits / 8))).toEqual(expected);
    expect(load(packed.beginParse().loadUintBig(bits))).toEqual(expected);
    expect(load(packed.beginParse().loadIntBig(bits))).toEqual(expected);
}

describe("Wallet V5 bigint wallet IDs", () => {
    it.each([
        -239, -1, -0x80000000, 0, 1,
    ])("round-trips V5R1 custom context zero on network %i", (networkGlobalId) => {
        const id = { networkGlobalId, context: 0 };
        const packed = beginCell().store(storeWalletIdV5R1(id)).endCell();
        expectRoundTrip(
            packed,
            (value) => loadWalletIdV5R1(value, networkGlobalId),
            id,
        );
    });

    it.each([
        [1, 0, 2],
        [-239, -1, 0xffffffff],
        [-0x80000000, 0, 0],
        [0, 0, 0],
    ])("round-trips V5Beta network %i, workchain %i, subwallet %i", (networkGlobalId, workchain, subwalletNumber) => {
        const id: WalletIdV5Beta = {
            walletVersion: "v5",
            networkGlobalId,
            workchain,
            subwalletNumber,
        };
        const packed = beginCell().store(storeWalletIdV5Beta(id)).endCell();
        expectRoundTrip(packed, loadWalletIdV5Beta, id);
    });

    it("rejects values outside both signed and unsigned 32-bit ranges", () => {
        expect(() => loadWalletIdV5R1(-(1n << 31n) - 1n, 0)).toThrow();
        expect(() => loadWalletIdV5R1(1n << 32n, 0)).toThrow();
    });

    it("rejects values outside both signed and unsigned 80-bit ranges", () => {
        expect(() => loadWalletIdV5Beta(-(1n << 79n) - 1n)).toThrow();
        expect(() => loadWalletIdV5Beta(-(1n << 80n))).toThrow();
        expect(() => loadWalletIdV5Beta(1n << 80n)).toThrow();
    });
});
