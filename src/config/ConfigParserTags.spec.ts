import { beginCell, storeExtraCurrency } from "@ton/core";
import { configParse7, configParse8 } from "./ConfigParser";

describe("configParse7", () => {
    it("reads an empty extra currency dictionary without a reference", () => {
        const slice = beginCell().storeBit(false).asSlice();

        expect(configParse7(slice)).toEqual({ toMint: {} });
        slice.endParse();
    });

    it("consumes the dictionary tag and preserves unsigned currency IDs", () => {
        const amounts = { 239: 666666666666n, 4294967279: 1000000000000n };
        const slice = beginCell().store(storeExtraCurrency(amounts)).asSlice();

        const { toMint } = configParse7(slice);
        expect(toMint[239]).toBe(amounts[239]);
        expect(toMint[4294967279]).toBe(amounts[4294967279]);
        slice.endParse();
    });
});

describe("configParse8", () => {
    it.each([
        { version: 8, capabilities: 1n },
        { version: 0xffffffff, capabilities: 0x8000000000000001n },
    ])("reads version $version and its capabilities after the tag", (value) => {
        const slice = beginCell()
            .storeUint(0xc4, 8)
            .storeUint(value.version, 32)
            .storeUint(value.capabilities, 64)
            .asSlice();

        expect(configParse8(slice)).toEqual(value);
        slice.endParse();
    });

    it("rejects an invalid GlobalVersion tag", () => {
        const slice = beginCell().storeUint(0xc5, 8).storeUint(0, 96).asSlice();
        expect(() => configParse8(slice)).toThrow("Invalid config8");
    });

    it("defaults to zero when the parameter is absent", () => {
        expect(configParse8(undefined)).toEqual({
            version: 0,
            capabilities: 0n,
        });
    });
});
