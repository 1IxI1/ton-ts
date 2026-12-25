import { Address, Cell } from "@ton/core";
import { TonClient4 } from "./TonClient4";

const endpoint = "https://example.invalid";
const address = new Address(0, Buffer.alloc(32, 1));
const hash = Buffer.alloc(32, 2).toString("base64");
const block = {
    seqno: 42,
    workchain: 0,
    shard: "-9223372036854775808",
    rootHash: hash,
    fileHash: hash,
};
const account = {
    state: { type: "uninit" },
    balance: { coins: "123", currencies: {} },
    last: null,
    storageStat: null,
};

function createClient(respond: (url: string) => unknown) {
    return new TonClient4({
        endpoint,
        httpAdapter: async (config) => ({
            config,
            status: 200,
            statusText: "OK",
            headers: {},
            data: await respond(config.url!),
        }),
    });
}

describe("TonClient4 account state", () => {
    it.each([
        { type: "active", codeHash: hash, dataHash: hash },
        { type: "active", codeHash: hash, dataHash: null },
        { type: "active", codeHash: null, dataHash: hash },
        { type: "active", codeHash: null, dataHash: null },
        { type: "uninit" },
        { type: "frozen", stateHash: hash },
    ])("determines deployment from the lite state %j", async (state) => {
        const client = createClient(() => ({ account: { ...account, state } }));
        const lite = await client.getAccountLite(block.seqno, address);
        expect(lite.account.state).toEqual(state);
        expect(await client.isContractDeployed(block.seqno, address)).toBe(
            state.type === "active",
        );
    });

    it("normalizes empty currencies only in the provider", async () => {
        const client = createClient(() => ({ account, block }));
        const raw = await client.getAccount(block.seqno, address);
        expect(raw.account.balance.currencies).toEqual({});
        const state = await client.providerAt(block.seqno, address).getState();
        expect(state.extracurrency).toBeNull();
    });

    it("shares only the pending fixed-block read and returns independent states", async () => {
        const boc = Cell.EMPTY.toBoc().toString("base64");
        const active = {
            ...account,
            state: { type: "active", code: boc, data: boc },
            balance: {
                coins: "123",
                currencies: { 4294967279: "9007199254740993" },
            },
            last: { lt: "9007199254740995", hash },
        };
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const request = jest.fn(async () => {
            await gate;
            return { account: active, block };
        });
        const provider = createClient(request).providerAt(block.seqno, address);
        const first = provider.getState();
        const second = provider.getState();
        release();
        const [a, b] = await Promise.all([first, second]);
        expect(request).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledWith(`${endpoint}/block/42/${address}`);
        expect(a).toEqual(b);
        expect(a.extracurrency).toEqual({ 4294967279: 9007199254740993n });
        expect(a.extracurrency).not.toBe(b.extracurrency);
        expect(a.last?.lt).toBe(9007199254740995n);
        expect(a.last?.hash).not.toBe(b.last?.hash);
        if (a.state.type !== "active" || b.state.type !== "active") {
            throw Error("Expected active accounts");
        }
        expect(a.state.code).not.toBe(b.state.code);
        expect(a.state.data).not.toBe(b.state.data);
        await provider.getState();
        expect(request).toHaveBeenCalledTimes(2);
    });

    it("clears a failed shared read so the next call can retry", async () => {
        const request = jest
            .fn(() => ({ account, block }))
            .mockImplementationOnce(() => {
                throw Error("Unavailable");
            });
        const provider = createClient(request).providerAt(block.seqno, address);
        await Promise.all([
            expect(provider.getState()).rejects.toThrow("Unavailable"),
            expect(provider.getState()).rejects.toThrow("Unavailable"),
        ]);
        expect((await provider.getState()).balance).toBe(123n);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it("resolves the latest block separately for concurrent live reads", async () => {
        let seqno = block.seqno;
        const request = jest.fn((url: string) => {
            if (url.endsWith("/block/latest")) {
                return {
                    last: { ...block, workchain: -1, seqno: seqno++ },
                    init: block,
                    stateRootHash: hash,
                    now: 1,
                };
            }
            return { account, block };
        });
        const provider = createClient(request).provider(address);
        await Promise.all([provider.getState(), provider.getState()]);
        expect(request).toHaveBeenCalledTimes(4);
        expect(request).toHaveBeenCalledWith(`${endpoint}/block/42/${address}`);
        expect(request).toHaveBeenCalledWith(`${endpoint}/block/43/${address}`);
    });
});
