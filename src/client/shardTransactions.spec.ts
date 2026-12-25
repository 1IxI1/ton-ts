import { Address } from "@ton/core";
import { AxiosAdapter } from "axios";
import { HttpApi } from "./api/HttpApi";
import { TonClient } from "./TonClient";

const endpoint = "https://example.invalid";
const block = { workchain: 0, seqno: 42, shard: "-9223372036854775808" };
const account = new Address(0, Buffer.alloc(32, 0x0a));
const other = new Address(0, Buffer.alloc(32, 0xbb));
const first = {
    account: account.toRawString(),
    lt: "9007199254740992",
    hash: Buffer.alloc(32, 1).toString("base64"),
};
const second = {
    account: account.toRawString(),
    lt: "9007199254740993",
    hash: Buffer.alloc(32, 2).toString("base64"),
};
const third = {
    account: other.toRawString(),
    lt: second.lt,
    hash: Buffer.alloc(32, 3).toString("base64"),
};

function page(incomplete: boolean, ...transactions: (typeof first)[]) {
    return {
        id: {
            "@type": "ton.blockIdExt",
            ...block,
            root_hash: "ab".repeat(32),
            file_hash: "cd".repeat(32),
        },
        req_count: 2,
        incomplete,
        transactions: transactions.map((tx) => ({
            "@type": "blocks.shortTxId",
            mode: 7,
            ...tx,
        })),
    };
}

function setup(...pages: ReturnType<typeof page>[]) {
    const calls: unknown[] = [];
    const httpAdapter: AxiosAdapter = async (config) => {
        const { method, params } = JSON.parse(config.data);
        expect(method).toBe("getBlockTransactions");
        const result = pages[calls.length];
        calls.push(params);
        if (!result) {
            throw Error("Unexpected request");
        }
        return {
            config,
            status: 200,
            statusText: "OK",
            headers: {},
            data: { ok: true, result },
        };
    };
    const client = new TonClient({ endpoint, httpAdapter });
    const load = async () => {
        const txs = await client.getShardTransactions(
            block.workchain,
            block.seqno,
            block.shard,
        );
        return txs.map((tx) => ({ ...tx, account: tx.account.toRawString() }));
    };
    return { calls, load, httpAdapter };
}

describe("Shard transactions", () => {
    it("uses the last account ID and exact LT, then caches the entire block", async () => {
        const { calls, load } = setup(
            page(true, first, { ...second, account: account.toString() }),
            page(false, third),
        );
        await expect(load()).resolves.toEqual([first, second, third]);
        await expect(load()).resolves.toEqual([first, second, third]);
        expect(calls).toEqual([
            block,
            {
                ...block,
                after_lt: second.lt,
                after_hash: account.hash.toString("hex"),
            },
        ]);
    });

    it("advances by LT within one account and returns a complete HttpApi result", async () => {
        const { httpAdapter } = setup(
            page(true, first),
            page(true, second),
            page(false, third),
        );
        const api = new HttpApi(endpoint, { adapter: httpAdapter });
        await expect(
            api.getBlockTransactions(block.workchain, block.seqno, block.shard),
        ).resolves.toEqual(page(false, first, second, third));
    });

    it("keeps both transactions for a raw and a friendly address", async () => {
        const { load } = setup(
            page(false, first, { ...second, account: account.toString() }),
        );
        await expect(load()).resolves.toEqual([first, second]);
    });

    it("rejects an empty incomplete page and allows retrying the block", async () => {
        const { calls, load } = setup(page(true), page(false));
        await expect(load()).rejects.toThrow(/empty/i);
        await expect(load()).resolves.toEqual([]);
        expect(calls).toEqual([block, block]);
    });

    it("stops a cycle even if the same cursor uses a different address format", async () => {
        const { calls, load } = setup(
            page(true, second),
            page(true, third),
            page(true, { ...second, account: account.toString() }),
            page(false, first),
        );
        await expect(load()).rejects.toThrow(/repeated cursor/i);
        expect(calls).toHaveLength(3);
        await expect(load()).resolves.toEqual([first]);
        expect(calls[3]).toEqual(block);
    });
});
