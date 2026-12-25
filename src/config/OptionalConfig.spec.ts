import { beginCell, Dictionary } from "@ton/core";
import { defaultConfig } from "@ton/sandbox";
import {
    configParse5,
    configParse44,
    configParse45,
    loadConfigParamsAsSlice,
    loadJettonBridgeParams,
    parseFullConfig,
    parseFullerConfig,
} from "./ConfigParser";

describe("optional configuration parameters", () => {
    const template = loadConfigParamsAsSlice(defaultConfig);

    function freshConfig() {
        return new Map(
            Array.from(template, ([id, slice]) => [id, slice.clone()] as const),
        );
    }

    for (const parse of [parseFullConfig, parseFullerConfig]) {
        it(`${parse.name} accepts a missing burning configuration`, () => {
            const params = freshConfig();
            params.delete(5);
            expect(parse(params).burningConfig).toBeNull();
        });

        it(`${parse.name} preserves the burn fraction without a burn address`, () => {
            const params = freshConfig();
            params.set(
                5,
                beginCell()
                    .storeUint(0x01, 8)
                    .storeBit(false)
                    .storeUint(2, 32)
                    .storeUint(3, 32)
                    .asSlice(),
            );
            expect(parse(params).burningConfig).toEqual({
                blackholeAddr: null,
                feeBurnNominator: 2,
                feeBurnDenominator: 3,
            });
        });
    }

    it("keeps an empty precompiled contract list when parameter 44 is absent", () => {
        const params = freshConfig();
        params.delete(44);
        params.set(
            45,
            beginCell().storeUint(0xc0, 8).storeDict(null).asSlice(),
        );
        const config = parseFullerConfig(params);
        expect(config.suspended).toBeNull();
        expect(config.precompiledContracts).toEqual([]);
    });

    it("keeps the suspension deadline for an empty list when parameter 45 is absent", () => {
        const params = freshConfig();
        params.delete(45);
        params.set(
            44,
            beginCell()
                .storeUint(0, 8)
                .storeDict(null)
                .storeUint(0xf0000000, 32)
                .asSlice(),
        );
        const config = parseFullerConfig(params);
        expect(config.suspended).toEqual({
            addresses: [],
            suspendedUntil: 0xf0000000,
        });
        expect(config.precompiledContracts).toBeNull();
    });

    it("accepts both lists being absent", () => {
        const params = freshConfig();
        params.delete(44);
        params.delete(45);
        const config = parseFullerConfig(params);
        expect(config.suspended).toBeNull();
        expect(config.precompiledContracts).toBeNull();
    });

    for (const id of [5, 44, 45]) {
        it(`rejects a malformed parameter ${id}`, () => {
            const params = freshConfig();
            params.set(id, beginCell().storeUint(0xff, 8).asSlice());
            expect(() => parseFullerConfig(params)).toThrow(
                `Invalid config${id}`,
            );
        });
    }

    it("keeps the individual parsers strict", () => {
        expect(() => configParse5(undefined)).toThrow("No config5 slice");
        expect(() => configParse44(undefined)).toThrow("No config44 slice");
        expect(() => configParse45(undefined)).toThrow("No config45 slice");
    });
});

describe("jetton bridge parameters", () => {
    const bridgeAddress = { workChain: -1, hash: Buffer.alloc(32, 1) };
    const oracleAddress = { workChain: -1, hash: Buffer.alloc(32, 2) };

    it("reads the inline burn fee and empty oracle dictionary in v0", () => {
        const slice = beginCell()
            .storeUint(0x00, 8)
            .storeBuffer(bridgeAddress.hash)
            .storeBuffer(oracleAddress.hash)
            .storeDict(null)
            .storeUint(0x81, 8)
            .storeCoins(1234n)
            .asSlice();

        const bridge = loadJettonBridgeParams(slice);
        slice.endParse();
        expect(bridge).toMatchObject({
            bridgeAddress,
            oracleAddress,
            oracles: [],
            flags: 0x81,
            bridgeBurnFee: 1234n,
        });
        expect(bridge).not.toHaveProperty("jettonBridgePrices");
        expect(bridge).not.toHaveProperty("externalChainAddress");
    });

    it("reads all six referenced prices and the external address in v1", () => {
        const addr = { workChain: -1, hash: Buffer.alloc(32, 3) };
        const pubkey = Buffer.alloc(32, 4);
        const oracles = Dictionary.empty(
            Dictionary.Keys.Buffer(32),
            Dictionary.Values.Buffer(32),
        ).set(addr.hash, pubkey);
        const externalChainAddress = Buffer.alloc(32, 5);
        const prices = beginCell()
            .storeCoins(1n)
            .storeCoins(2n)
            .storeCoins(3n)
            .storeCoins(4n)
            .storeCoins(5n)
            .storeCoins(6n);
        const slice = beginCell()
            .storeUint(0x01, 8)
            .storeBuffer(bridgeAddress.hash)
            .storeBuffer(oracleAddress.hash)
            .storeDict(oracles)
            .storeUint(0x42, 8)
            .storeRef(prices)
            .storeBuffer(externalChainAddress)
            .asSlice();

        const bridge = loadJettonBridgeParams(slice);
        slice.endParse();
        expect(bridge).toMatchObject({
            bridgeAddress,
            oracleAddress,
            oracles: [{ addr, pubkey }],
            flags: 0x42,
            jettonBridgePrices: {
                bridgeBurnFee: 1n,
                bridgeMintFee: 2n,
                walletMinTonsForStorage: 3n,
                walletGasConsumption: 4n,
                minterMinTonsForStorage: 5n,
                discoverGasConsumption: 6n,
            },
            externalChainAddress,
        });
        expect(bridge).not.toHaveProperty("bridgeBurnFee");
    });
});
