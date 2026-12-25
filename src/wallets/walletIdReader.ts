import { BitBuilder, BitReader, BitString, Slice } from "@ton/core";

export function walletIdReader(
    value: bigint | Buffer | Slice,
    bits: 32 | 80,
): BitReader {
    if (typeof value === "bigint") {
        // Accept both loadIntBig and loadUintBig results with range checks.
        const builder = new BitBuilder(bits);
        if (value < 0n) {
            builder.writeInt(value, bits);
        } else {
            builder.writeUint(value, bits);
        }
        return new BitReader(builder.build());
    }

    return new BitReader(
        value instanceof Slice
            ? value.loadBits(bits)
            : new BitString(value, 0, bits),
    );
}
