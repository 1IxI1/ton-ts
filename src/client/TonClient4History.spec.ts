import { Address, beginCell, Dictionary, Transaction } from "@ton/core";
import { TonClient4 } from "./TonClient4";

const address = new Address(0, Buffer.alloc(32));
const block = {
    workchain: 0,
    seqno: 1,
    shard: "0",
    rootHash: "",
    fileHash: "",
};

function transaction(lt: bigint, prev?: Transaction): Transaction {
    const raw = beginCell().storeUint(lt, 64).endCell();
    return {
        address: 0n,
        lt,
        prevTransactionLt: prev?.lt ?? 0n,
        prevTransactionHash: prev
            ? BigInt("0x" + prev.hash().toString("hex"))
            : 0n,
        now: 0,
        outMessagesCount: 0,
        oldStatus: "active",
        endStatus: "active",
        outMessages: Dictionary.empty(),
        totalFees: { coins: 0n },
        stateUpdate: { oldHash: Buffer.alloc(32), newHash: Buffer.alloc(32) },
        description: {
            type: "storage",
            storagePhase: {
                storageFeesCollected: 0n,
                statusChange: "unchanged",
            },
        },
        raw,
        hash: () => raw.hash(),
    };
}

function history(...pages: Transaction[][]) {
    const client = new TonClient4({ endpoint: "" });
    const load = jest
        .spyOn(client, "getAccountTransactions")
        .mockRejectedValue(new Error("Unexpected page request"));
    for (const page of pages) {
        load.mockResolvedValueOnce(page.map((tx) => ({ block, tx })));
    }
    return { provider: client.provider(address), load };
}

describe("TonClient4 provider.getTransactions", () => {
    const d = transaction(10n);
    const c = transaction(20n, d);
    const b = transaction(30n, c);
    const a = transaction(40n, b);

    it.each([
        undefined,
        1,
        10,
    ])("includes the only transaction with limit %s", async (limit) => {
        const { provider } = history([d]);
        expect(
            await provider.getTransactions(address, d.lt, d.hash(), limit),
        ).toEqual([d]);
    });

    it("returns an empty first page", async () => {
        const { provider } = history([]);
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), 3),
        ).toEqual([]);
    });

    it.each([
        { reason: "an empty page", page: [] },
        { reason: "a repeated boundary", page: [b] },
        { reason: "a repeated page", page: [a, b] },
    ])("keeps earlier transactions on $reason", async ({ page }) => {
        const { provider, load } = history([a, b], page);
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), 3),
        ).toEqual([a, b]);
        expect(load).toHaveBeenNthCalledWith(2, address, b.lt, b.hash());
    });

    it("counts the shared boundary once when applying the limit", async () => {
        const { provider, load } = history([a, b], [b, c, d]);
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), 3),
        ).toEqual([a, b, c]);
        expect(load).toHaveBeenNthCalledWith(2, address, b.lt, b.hash());
    });

    it("keeps the first item of a non-overlapping page", async () => {
        const { provider } = history([a, b], [c, d]);
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), 4),
        ).toEqual([a, b, c, d]);
    });

    it("stops at the oldest transaction even below the limit", async () => {
        const { provider, load } = history([c, d]);
        expect(
            await provider.getTransactions(address, c.lt, c.hash(), 10),
        ).toEqual([c, d]);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it.each([
        { limit: undefined, expected: [a, b] },
        { limit: 1, expected: [a] },
        { limit: 2, expected: [a, b] },
    ])("loads only the first page with limit $limit", async ({
        limit,
        expected,
    }) => {
        const { provider } = history([a, b]);
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), limit),
        ).toEqual(expected);
    });

    it.each([0, -1])("skips requests for limit %i", async (limit) => {
        const { provider, load } = history();
        expect(
            await provider.getTransactions(address, a.lt, a.hash(), limit),
        ).toEqual([]);
        expect(load).not.toHaveBeenCalled();
    });
});
