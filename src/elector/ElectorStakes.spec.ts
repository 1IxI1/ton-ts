import {
    Address,
    beginCell,
    Cell,
    ContractProvider,
    Dictionary,
    TupleBuilder,
    TupleItem,
    TupleReader,
} from "@ton/core";
import { ElectorContract } from "./ElectorContract";

function providerReturning(item: TupleItem): ContractProvider {
    return {
        get: jest.fn(async () => ({ stack: new TupleReader([item]) })),
        getState: jest.fn(),
        external: jest.fn(),
        internal: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    };
}

describe("ElectorContract stakes", () => {
    const elector = ElectorContract.create();
    const hash = Buffer.from(`80${"00".repeat(30)}01`, "hex");

    it.each([
        0n,
        9007199254740993n,
    ])("passes an unsigned masterchain hash and returns %s exactly", async (stake) => {
        const provider = providerReturning({ type: "int", value: stake });
        const address = new Address(-1, hash);
        expect(await elector.getReturnedStake(provider, address)).toBe(stake);
        expect(provider.get).toHaveBeenCalledWith("compute_returned_stake", [
            { type: "int", value: (1n << 255n) + 1n },
        ]);
    });

    it("rejects a basechain address before querying the elector", async () => {
        const provider = providerReturning({ type: "int", value: 0n });
        await expect(
            elector.getReturnedStake(provider, new Address(0, hash)),
        ).rejects.toThrow("Only masterchain addresses could have stake");
        expect(provider.get).not.toHaveBeenCalled();
    });

    it("preserves unsigned decimal participant keys and frozen stakes", async () => {
        const keys = [0n, 1n, (1n << 255n) + 1n, (1n << 256n) - 1n];
        const stake = 9007199254740993n;
        const weight = (1n << 63n) + 1n;
        const entries = Dictionary.empty(Dictionary.Keys.BigUint(256), {
            serialize: (value: Cell, builder) =>
                builder.storeSlice(value.beginParse()),
            parse: (slice) => slice.asCell(),
        });
        for (const [i, key] of keys.entries()) {
            entries.set(
                key,
                beginCell()
                    .storeBuffer(Buffer.alloc(32, i + 1))
                    .storeUint(weight, 64)
                    .storeCoins(stake)
                    .storeBit(false) // banned
                    .endCell(),
            );
        }

        const entry = new TupleBuilder();
        entry.writeNumber(1688620808);
        entry.writeNumber(1688719112);
        entry.writeNumber(32768);
        entry.writeNumber(1n << 255n); // vset_hash
        entry.writeCell(beginCell().storeDictDirect(entries).endCell());
        entry.writeNumber(stake * BigInt(keys.length));
        entry.writeNumber(123n);
        entry.writeCell(null); // complaints
        const provider = providerReturning({
            type: "tuple",
            items: [{ type: "tuple", items: entry.build() }, { type: "null" }],
        });

        const [election] = await elector.getPastElections(provider);
        expect(provider.get).toHaveBeenCalledWith("past_elections", []);
        expect(election.stakeHeld).toBe(32768);
        expect(election.totalStake).toBe(stake * BigInt(keys.length));
        expect(election.bonuses).toBe(123n);
        expect(election.frozen.size).toBe(keys.length);
        for (const [i, key] of keys.entries()) {
            expect(election.frozen.get(key.toString(10))).toMatchObject({
                address: { workChain: -1, hash: Buffer.alloc(32, i + 1) },
                weight,
                stake,
            });
        }
    });
});
