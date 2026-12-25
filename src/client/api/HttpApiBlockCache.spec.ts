import { HttpApi } from "./HttpApi";

const shard = "-9223372036854775808";

function setup(beforeResponse?: (seqno: number) => void | Promise<void>) {
    const calls: number[] = [];
    const api = new HttpApi("https://example.invalid", {
        adapter: async (config) => {
            const { method, params } = JSON.parse(config.data);
            calls.push(params.seqno);
            await beforeResponse?.(params.seqno);
            const id = {
                "@type": "ton.blockIdExt",
                workchain: 0,
                shard,
                ...params,
                root_hash: "root",
                file_hash: "file",
            };
            const result =
                method === "shards"
                    ? { shards: [id] }
                    : {
                          id,
                          req_count: 1,
                          incomplete: false,
                          transactions: [
                              {
                                  "@type": "blocks.shortTxId",
                                  mode: 7,
                                  account: "0:" + "00".repeat(32),
                                  lt: "100",
                                  hash: "tx",
                              },
                          ],
                      };
            return {
                config,
                data: { ok: true, result },
                status: 200,
                statusText: "OK",
                headers: {},
            };
        },
    });
    return { api, calls };
}

describe.each(["shards", "getBlockTransactions"])("%s cache", (method) => {
    const read = (api: HttpApi, seqno: number) =>
        method === "shards"
            ? api.getShards(seqno)
            : api.getBlockTransactions(0, seqno, shard);

    it("shares one failure for a key, isolates other keys and allows retry", async () => {
        const error = new Error("429");
        let fail = true;
        const { api, calls } = setup((seqno) => {
            if (seqno === 2 && fail) {
                throw error;
            }
        });
        const [success, ...failed] = await Promise.allSettled([
            read(api, 1),
            read(api, 2),
            read(api, 2),
        ]);
        expect(success.status).toBe("fulfilled");
        expect(failed).toEqual([
            { status: "rejected", reason: error },
            { status: "rejected", reason: error },
        ]);
        fail = false;
        await Promise.all([read(api, 1), read(api, 2), read(api, 2)]);
        expect(calls).toEqual([1, 2, 2]);
    });

    it("resolves hits and independent misses while another block is pending", async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const { api, calls } = setup((seqno) =>
            seqno === 2 ? gate : undefined,
        );
        await read(api, 1);
        const hit = read(api, 1);
        const slow = read(api, 2);
        const fast = read(api, 3);
        const ready = await Promise.race([
            Promise.all([hit, fast]).then(() => true),
            new Promise<boolean>((resolve) =>
                setImmediate(() => resolve(false)),
            ),
        ]);
        const duplicate = read(api, 2);
        release();
        await Promise.all([slow, duplicate, hit, fast]);
        expect(ready).toBe(true);
        expect(calls).toEqual([1, 2, 3]);
    });
});

describe("HttpApi block cache", () => {
    it("keeps mutable results independent for concurrent and later callers", async () => {
        const { api, calls } = setup();
        const [a, b, first, second] = await Promise.all([
            api.getShards(1),
            api.getShards(1),
            api.getBlockTransactions(0, 1, shard),
            api.getBlockTransactions(0, 1, shard),
        ]);
        a[0].seqno = 2;
        a.pop();
        first.id.seqno = 2;
        first.transactions[0].hash = "changed";
        first.transactions.pop();
        expect(b[0].seqno).toBe(1);
        expect(second.id.seqno).toBe(1);
        expect(second.transactions[0].hash).toBe("tx");
        expect(await api.cache.get("ton-shard", "1")).toBe(JSON.stringify(b));
        expect(await api.getShards(1)).toEqual(b);
        expect(await api.getBlockTransactions(0, 1, shard)).toEqual(second);
        expect(calls).toEqual([1, 1]);
    });

    it("keys blocks by workchain, shard and seqno and honors public cache deletion", async () => {
        const { api, calls } = setup();
        const other = "4611686018427387904";
        const results = await Promise.all([
            api.getBlockTransactions(0, 1, shard),
            api.getBlockTransactions(-1, 1, shard),
            api.getBlockTransactions(0, 1, other),
        ]);
        expect(results.map((r) => [r.id.workchain, r.id.shard])).toEqual([
            [0, shard],
            [-1, shard],
            [0, other],
        ]);
        await api.cache.set("ton-shard-tx", `0:${shard}:1`, null);
        await api.getBlockTransactions(0, 1, shard);
        await api.getBlockTransactions(-1, 1, shard);
        expect(calls).toHaveLength(4);
    });

    it("evicts the least recently used entry across both namespaces", async () => {
        const { api, calls } = setup();
        await api.getShards(1);
        await api.getBlockTransactions(0, 2, shard);
        for (let seqno = 3; seqno <= 128; seqno++) {
            await api.getShards(seqno);
        }
        await api.getShards(1);
        await api.getShards(129);
        expect(await api.cache.get("ton-shard-tx", `0:${shard}:2`)).toBeNull();
        await api.getShards(1);
        expect(calls).toHaveLength(129);
        await api.getBlockTransactions(0, 2, shard);
        expect(calls).toHaveLength(130);
    });
});
