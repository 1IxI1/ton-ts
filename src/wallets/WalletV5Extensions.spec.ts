import {
    beginCell,
    Cell,
    ContractProvider,
    ContractState,
    Dictionary,
    TupleReader,
} from "@ton/core";
import { Blockchain, createShardAccount } from "@ton/sandbox";
import { TonClient } from "../client/TonClient";
import { WalletContractV5Beta } from "./WalletContractV5Beta";
import { storeWalletIdV5R1, WalletContractV5R1 } from "./WalletContractV5R1";

const publicKey = Buffer.alloc(32, 13);
const r1 = WalletContractV5R1.create({
    publicKey,
    walletId: {
        networkGlobalId: -239,
        context: { workchain: -1, walletVersion: "v5r1", subwalletNumber: 0 },
    },
});
const beta = WalletContractV5Beta.create({ publicKey });
const active = { type: "active", code: null, data: null } as const;

function providerStub(state: ContractState["state"], root: Cell | null = null) {
    return {
        getState: jest.fn(async () => ({
            state,
            balance: 0n,
            extracurrency: null,
            last: null,
        })),
        get: jest.fn(async () => ({
            stack: new TupleReader([
                root ? { type: "cell", cell: root } : { type: "null" },
            ]),
        })),
        external: jest.fn(),
        internal: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    } satisfies ContractProvider;
}

const r1Dict = Dictionary.empty(
    Dictionary.Keys.BigUint(256),
    Dictionary.Values.Int(1),
)
    .set(2n, -1)
    .set((1n << 256n) - 1n, -1);
const betaDict = Dictionary.empty(
    Dictionary.Keys.BigUint(256),
    Dictionary.Values.Int(8),
)
    .set(3n, 0)
    .set(4n, -1);

describe.each([
    {
        version: "V5R1",
        wallet: r1,
        dict: r1Dict,
        addresses: [`-1:${"0".repeat(63)}2`, `-1:${"f".repeat(64)}`],
    },
    {
        version: "V5Beta",
        wallet: beta,
        dict: betaDict,
        addresses: [`0:${"0".repeat(63)}2`, `-1:${"0".repeat(63)}4`],
    },
])("$version extensions", ({ wallet, dict, addresses }) => {
    it.each([
        { type: "uninit" },
        { type: "frozen", stateHash: Buffer.alloc(32) },
    ] as const)("skips the getter when the wallet is $type", async (state) => {
        const provider = providerStub(state);
        await expect(wallet.getExtensions(provider)).resolves.toBeNull();
        await expect(wallet.getExtensionsArray(provider)).resolves.toEqual([]);
        expect(provider.get).not.toHaveBeenCalled();
    });

    it("reads TVM null as an empty dictionary", async () => {
        const provider = providerStub(active);
        await expect(wallet.getExtensions(provider)).resolves.toBeNull();
        await expect(wallet.getExtensionsArray(provider)).resolves.toEqual([]);
        expect(provider.get).toHaveBeenCalledWith("get_extensions", []);
    });

    it("restores workchains and all 256 address bits from the getter", async () => {
        const root = beginCell().storeDictDirect(dict).endCell();
        const provider = providerStub(active, root);
        const extensions = await wallet.getExtensionsArray(provider);
        expect(extensions.map((a) => a.toRawString())).toEqual(addresses);
        expect(provider.get).toHaveBeenCalledTimes(1);
        expect(provider.get).toHaveBeenCalledWith("get_extensions", []);
    });

    it("propagates getter errors", async () => {
        const provider = providerStub(active);
        const error = new Error("Unsupported stack item type: list");
        provider.get.mockRejectedValueOnce(error);
        await expect(wallet.getExtensionsArray(provider)).rejects.toBe(error);
    });

    it("reads an empty list from TonClient v2 as no extensions", async () => {
        const client = new TonClient({
            endpoint: "https://example.invalid",
            httpAdapter: async (config) => ({
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: {
                    ok: true,
                    result: {
                        exit_code: 0,
                        gas_used: 1,
                        stack: [
                            ["list", { "@type": "tvm.list", elements: [] }],
                        ],
                    },
                },
            }),
        });
        const provider = client.provider(wallet.address);
        provider.getState = providerStub(active).getState;
        const get = jest.spyOn(provider, "get");
        await expect(wallet.getExtensionsArray(provider)).resolves.toEqual([]);
        expect(get).toHaveBeenCalledWith("get_extensions", []);
    });
});

describe("V5R1 extension state", () => {
    const { code, data } = r1.init;
    const root = beginCell().storeDictDirect(r1Dict).endCell();

    function withExtensions(extensions: Cell) {
        return beginCell()
            .storeBit(1)
            .storeUint(42, 32)
            .store(storeWalletIdV5R1(r1.walletId))
            .storeBuffer(publicKey)
            .storeMaybeRef(extensions)
            .endCell();
    }

    it("matches the TVM getter for empty and populated wallets with a single state read", async () => {
        const chain = await Blockchain.create();
        for (const storage of [data, withExtensions(root)]) {
            await chain.setShardAccount(
                r1.address,
                createShardAccount({
                    address: r1.address,
                    code,
                    data: storage,
                    balance: 1_000_000_000n,
                }),
            );
            const result = await chain.runGetMethod(
                r1.address,
                "get_extensions",
            );
            const expected = result.stackReader.readCellOpt();
            const provider = chain.provider(r1.address);
            const getState = jest.spyOn(provider, "getState");
            const get = jest.spyOn(provider, "get");
            const actual = await r1.getExtensions(provider);
            expect(actual && actual.hash()).toEqual(
                expected && expected.hash(),
            );
            expect(getState).toHaveBeenCalledTimes(1);
            expect(get).not.toHaveBeenCalled();
        }
    });

    it.each([
        {
            reason: "unknown code",
            code: Cell.EMPTY.toBoc(),
            data: data.toBoc(),
        },
        { reason: "missing code", code: null, data: data.toBoc() },
        { reason: "missing data", code: code.toBoc(), data: null },
        { reason: "invalid BoC", code: code.toBoc(), data: Buffer.alloc(1) },
        { reason: "short data", code: code.toBoc(), data: Cell.EMPTY.toBoc() },
        {
            reason: "extra references",
            code: code.toBoc(),
            data: data.asBuilder().storeRef(Cell.EMPTY).endCell().toBoc(),
        },
        {
            reason: "a pruned dictionary",
            code: code.toBoc(),
            data: withExtensions(
                r1Dict.generateMerkleProofDirect([2n]),
            ).toBoc(),
        },
    ])("uses the getter for $reason", async ({ code, data }) => {
        const provider = providerStub({ type: "active", code, data }, root);
        await expect(r1.getExtensions(provider)).resolves.toBe(root);
        expect(provider.get).toHaveBeenCalledWith("get_extensions", []);
    });
});
