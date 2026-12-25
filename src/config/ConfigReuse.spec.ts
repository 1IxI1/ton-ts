import { beginCell, Cell, Dictionary, Slice } from "@ton/core";
import { defaultConfig } from "@ton/sandbox";
import {
    configParseGasLimitsPrices,
    configParseMsgPrices,
    loadConfigParamById,
    loadConfigParamsAsSlice,
    parseFullConfig,
    parseFullerConfig,
} from "./ConfigParser";

function remaining(params: Map<number, Slice>) {
    return Array.from(params, ([id, slice]) => [
        id,
        slice.remainingBits,
        slice.remainingRefs,
    ]);
}

describe("Configuration parameter reuse", () => {
    it("loads signed IDs and reports a missing parameter by ID", () => {
        const current = loadConfigParamById(defaultConfig, 34);
        const extension = beginCell().storeUint(42, 8).endCell();
        const dict = Dictionary.empty(
            Dictionary.Keys.Int(32),
            Dictionary.Values.Cell(),
        )
            .set(34, current)
            .set(-1000, extension);
        const boc = beginCell()
            .storeDictDirect(dict)
            .endCell()
            .toBoc()
            .toString("base64");

        expect(loadConfigParamById(boc, 34).equals(current)).toBe(true);
        expect(loadConfigParamById(boc, -1000).equals(extension)).toBe(true);
        expect(() => loadConfigParamById(boc, 36)).toThrow(/36/);
        expect(loadConfigParamsAsSlice(boc).get(36)).toBeUndefined();
    });

    it("allows both full parsers to read the same slices", () => {
        const params = loadConfigParamsAsSlice(defaultConfig);
        const before = remaining(params);
        const full = parseFullConfig(params);
        expect(remaining(params)).toEqual(before);
        const fuller = parseFullerConfig(params);
        expect(remaining(params)).toEqual(before);
        expect(fuller.configAddress.equals(full.configAddress)).toBe(true);
        expect(fuller.voting).toEqual(full.voting);
        expect(fuller.gasPrices).toEqual(full.gasPrices);
    });

    for (const parse of [parseFullConfig, parseFullerConfig]) {
        it(`can retry ${parse.name} after replacing a malformed parameter`, () => {
            const params = loadConfigParamsAsSlice(defaultConfig);
            const valid = params.get(24)!;
            params.set(
                24,
                beginCell().storeUint(0xff, 8).endCell().beginParse(),
            );
            const before = remaining(params);
            expect(() => parse(params)).toThrow("Invalid msg prices param");
            expect(remaining(params)).toEqual(before);
            params.set(24, valid);
            expect(parse(params).msgPrices.masterchain).toEqual(
                configParseMsgPrices(valid.clone()),
            );
        });
    }

    it("reads prices for both chains with a single BoC decode", () => {
        const prices = [
            [20, configParseGasLimitsPrices],
            [21, configParseGasLimitsPrices],
            [24, configParseMsgPrices],
            [25, configParseMsgPrices],
        ] as const;
        const decode = jest.spyOn(Cell, "fromBase64");
        try {
            const params = loadConfigParamsAsSlice(defaultConfig);
            const batch = prices.map(([id, parse]) => parse(params.get(id)));
            expect(decode).toHaveBeenCalledTimes(1);
            decode.mockClear();
            const individual = prices.map(([id, parse]) =>
                parse(loadConfigParamById(defaultConfig, id).beginParse()),
            );
            expect(decode).toHaveBeenCalledTimes(4);
            expect(batch).toEqual(individual);
        } finally {
            decode.mockRestore();
        }
    });
});
