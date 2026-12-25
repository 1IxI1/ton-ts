import {
    Address,
    beginCell,
    loadMaybeExtraCurrency,
    storeExtraCurrency,
} from "@ton/core";
import { TonClient } from "./TonClient";

const address = new Address(0, Buffer.alloc(32, 1));
const hash = Buffer.alloc(32, 0xfb);
const account = {
    balance: "9007199254740993",
    state: "uninitialized",
    code: "",
    data: "",
    last_transaction_id: {
        "@type": "internal.transactionId",
        lt: "0",
        hash: "",
    },
    block_id: {
        "@type": "ton.blockIdExt",
        workchain: -1,
        shard: "-9223372036854775808",
        seqno: 1,
        root_hash: hash.toString("base64"),
        file_hash: hash.toString("base64"),
    },
    sync_utime: 123,
};

function success(result: unknown) {
    return { status: 200, data: JSON.stringify({ ok: true, result }) };
}

function mockClient(...responses: { status: number; data: string }[]) {
    const requests: { method: string; params: unknown }[] = [];
    const client = new TonClient({
        endpoint: "https://example.invalid/jsonRPC",
        httpAdapter: async (config) => {
            requests.push(JSON.parse(config.data));
            const response = responses.shift();
            if (
                !response ||
                config.validateStatus?.(response.status) === false
            ) {
                throw Error("Unexpected request or HTTP status");
            }
            return { config, headers: {}, statusText: "", ...response };
        },
    });
    return { client, requests };
}

describe("TonClient account state", () => {
    it.each([
        "base64",
        "hex",
    ] as const)("preserves a %s frozen hash", async (encoding) => {
        const frozen_hash = hash.toString(encoding);
        const response = success({ ...account, state: "frozen", frozen_hash });
        const { client } = mockClient(response, response);
        expect((await client.getContractState(address)).frozen_hash).toBe(
            frozen_hash,
        );
        expect((await client.provider(address).getState()).state).toEqual({
            type: "frozen",
            stateHash: hash,
        });
    });

    it("keeps reading a custom snapshot with no frozen hash", async () => {
        class SnapshotClient extends TonClient {
            async getContractState() {
                return {
                    balance: 42n,
                    state: "frozen" as const,
                    extra_currencies: undefined,
                    code: null,
                    data: null,
                    lastTransaction: null,
                    blockId: account.block_id,
                    timestampt: 1,
                };
            }
        }
        const client = new SnapshotClient({
            endpoint: "https://example.invalid",
            httpAdapter: async () => {
                throw Error("Unexpected RPC");
            },
        });
        expect(await client.getBalance(address)).toBe(42n);
        expect((await client.provider(address).getState()).state).toEqual({
            type: "frozen",
            stateHash: Buffer.alloc(0),
        });
    });

    it.each([
        Buffer.alloc(31).toString("base64"),
        Buffer.alloc(33).toString("base64"),
    ])("rejects an invalid frozen hash: %s", async (frozen_hash) => {
        const { client } = mockClient(
            success({ ...account, state: "frozen", frozen_hash }),
        );
        await expect(client.provider(address).getState()).rejects.toThrow(
            "frozen_hash",
        );
    });

    it("reads active accounts without a frozen hash", async () => {
        const code = beginCell().storeUint(42, 8).endCell().toBoc();
        const { client } = mockClient(
            success({
                ...account,
                state: "active",
                code: code.toString("base64"),
            }),
        );
        expect(await client.provider(address).getState()).toEqual({
            balance: 9007199254740993n,
            last: null,
            extracurrency: null,
            state: { type: "active", code, data: null },
        });
    });

    it("maps signed TonLib currency IDs to unsigned core dictionary keys", async () => {
        const extra_currencies = [
            { "@type": "extraCurrency", id: -1, amount: account.balance },
            { "@type": "extraCurrency", id: 100, amount: "42" },
            { "@type": "extraCurrency", id: -0x80000000, amount: "3" },
            { "@type": "extraCurrency", id: 0xfffffffe, amount: "4" },
        ];
        const response = success({ ...account, extra_currencies });
        const { client } = mockClient(response, response);
        expect(
            (await client.getContractState(address)).extra_currencies,
        ).toEqual(extra_currencies);
        const { extracurrency } = await client.provider(address).getState();
        expect(extracurrency).toEqual({
            [0xffffffff]: 9007199254740993n,
            100: 42n,
            [0x80000000]: 3n,
            [0xfffffffe]: 4n,
        });
        const cell = beginCell()
            .store(storeExtraCurrency(extracurrency!))
            .endCell();
        expect(loadMaybeExtraCurrency(cell.beginParse())).toEqual(
            extracurrency,
        );
    });

    it.each([
        -0x80000001, 0x100000000, 1.5,
    ])("rejects currency ID %s before conversion", async (id) => {
        const extra_currencies = [
            { "@type": "extraCurrency", id, amount: "1" },
        ];
        const { client } = mockClient(
            success({ ...account, extra_currencies }),
        );
        await expect(client.provider(address).getState()).rejects.toThrow(
            "Malformed response",
        );
    });
});

describe("TonClient balance", () => {
    it.each([
        0,
        "0",
        Number.MAX_SAFE_INTEGER,
        account.balance,
    ])("requests only the balance for %p", async (balance) => {
        const { client, requests } = mockClient(success(balance));
        expect(await client.getBalance(address)).toBe(BigInt(balance));
        expect(requests).toEqual([
            expect.objectContaining({
                method: "getAddressBalance",
                params: { address: address.toString() },
            }),
        ]);
    });

    it.each([
        {
            status: 404,
            data: '{"ok":false,"code":404,"error":"method is not supported"}',
        },
        {
            status: 200,
            data: '{"error":{"code":-32601,"message":"Method not found"}}',
        },
        {
            status: 400,
            data: '{"error":{"code":-32601,"message":"Method not found"}}',
        },
    ])("falls back when the gateway lacks getAddressBalance ($status)", async (failure) => {
        const { client, requests } = mockClient(
            failure,
            success({ ...account, balance: 0 }),
            success({ ...account, balance: 1 }),
            success({ ...account, balance: 2 }),
            success("3"),
        );
        jest.useFakeTimers();
        try {
            expect(await client.getBalance(address)).toBe(0n);
            expect(await client.getBalance(address)).toBe(1n);
            expect(await client.getBalance(address)).toBe(2n);
            jest.advanceTimersByTime(60_000);
            expect(await client.getBalance(address)).toBe(3n);
        } finally {
            jest.useRealTimers();
        }
        expect(requests.map((r) => r.method)).toEqual([
            "getAddressBalance",
            "getAddressInformation",
            "getAddressInformation",
            "getAddressInformation",
            "getAddressBalance",
        ]);
    });

    it("does not retry invalid arguments", async () => {
        const { client, requests } = mockClient({
            status: 400,
            data: '{"error":{"code":-32602}}',
        });
        await expect(client.getBalance(address)).rejects.toThrow("-32602");
        expect(requests).toHaveLength(1);
    });

    it("does not retry a rate-limited balance request", async () => {
        const { client, requests } = mockClient({
            status: 200,
            data: '{"ok":false,"code":429}',
        });
        await expect(client.getBalance(address)).rejects.toThrow("429");
        expect(requests).toHaveLength(1);
    });

    it("rejects unsafe JSON numbers before converting either balance to bigint", async () => {
        const rawNumber = (result: unknown) => ({
            status: 200,
            data: success(result).data.replace(
                `"${account.balance}"`,
                account.balance,
            ),
        });
        const { client } = mockClient(
            rawNumber(account.balance),
            rawNumber(account),
        );
        await expect(client.getBalance(address)).rejects.toThrow(/balance/i);
        await expect(client.getContractState(address)).rejects.toThrow(
            /balance/i,
        );
    });
});
