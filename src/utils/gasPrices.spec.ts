import { beginCell } from "@ton/core";
import { configParseGasLimitsPrices } from "../config/ConfigParser";
import { computeGasPrices } from "./fees";

describe("computeGasPrices", () => {
    it("rounds up the total charge for gas above the flat limit", () => {
        // This synthetic rate is 400 + 1/65536 nanograms per gas unit.
        // The node rounds once after multiplying by the excess gas used.
        const prices = {
            flatLimit: 100n,
            flatPrice: 40_000n,
            price: 26_214_401n,
        };
        expect(computeGasPrices(99n, prices)).toBe(40_000n);
        expect(computeGasPrices(100n, prices)).toBe(40_000n);
        expect(computeGasPrices(101n, prices)).toBe(40_401n);
        expect(computeGasPrices(102n, prices)).toBe(40_801n);
        expect(computeGasPrices(100n + 65_536n, prices)).toBe(26_254_401n);
    });
});

describe("configParseGasLimitsPrices", () => {
    it.each([
        { tag: 0xdd, prefixed: false },
        { tag: 0xde, prefixed: false },
        { tag: 0xdd, prefixed: true },
        { tag: 0xde, prefixed: true },
    ])("parses tag $tag (flat prefix: $prefixed)", ({ tag, prefixed }) => {
        const cell = beginCell();
        if (prefixed) {
            cell.storeUint(0xd1, 8).storeUint(100, 64).storeUint(40_000, 64);
        }
        cell.storeUint(tag, 8)
            .storeUint(26_214_401, 64)
            .storeUint(1_000_000, 64);
        if (tag === 0xde) {
            cell.storeUint(2_000_000, 64);
        }
        const slice = cell
            .storeUint(10_000, 64)
            .storeUint(10_000_000, 64)
            .storeUint(100_000_000, 64)
            .storeUint(0xffffffffffffffffn, 64)
            .endCell()
            .beginParse();

        expect(configParseGasLimitsPrices(slice)).toStrictEqual({
            flatLimit: prefixed ? 100n : 0n,
            flatGasPrice: prefixed ? 40_000n : 0n,
            other: {
                gasPrice: 26_214_401n,
                gasLimit: 1_000_000n,
                ...(tag === 0xde ? { specialGasLimit: 2_000_000n } : {}),
                gasCredit: 10_000n,
                blockGasLimit: 10_000_000n,
                freezeDueLimit: 100_000_000n,
                deleteDueLimit: 0xffffffffffffffffn,
            },
        });
        slice.endParse();
    });

    it("rejects unknown gas price tags", () => {
        const slice = beginCell().storeUint(0xff, 8).endCell().beginParse();
        expect(() => configParseGasLimitsPrices(slice)).toThrow(
            "Invalid gas limits",
        );
    });
});
