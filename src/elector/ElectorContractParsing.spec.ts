import {
    beginCell,
    Cell,
    ContractProvider,
    Dictionary,
    TupleItem,
    TupleReader,
} from "@ton/core";
import { ElectorContract } from "./ElectorContract";

const elector = ElectorContract.create();
const electionId = 1689276168;

function provider(result: TupleItem, data = Cell.EMPTY): ContractProvider {
    return {
        get: jest.fn(async () => ({ stack: new TupleReader([result]) })),
        getState: async () => ({
            balance: 0n,
            extracurrency: null,
            last: null,
            state: { type: "active", code: null, data: data.toBoc() },
        }),
        external: jest.fn(),
        internal: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    };
}

function int(value: number | bigint): TupleItem {
    return { type: "int", value: BigInt(value) };
}

function tuple(...items: TupleItem[]): TupleItem {
    return { type: "tuple", items };
}

function list(items: TupleItem[]): TupleItem {
    return items.reduceRight<TupleItem>((tail, head) => tuple(head, tail), {
        type: "null",
    });
}

function complaint(
    id: number,
    key: string,
    rewardHash: string,
    votes: number[] = [],
) {
    const details = tuple(
        int(BigInt("0x" + key)),
        { type: "cell", cell: Cell.EMPTY },
        int(1689280000),
        int(2),
        int(BigInt("0x" + rewardHash)),
        int(73166159686n),
        int(101000000000n),
        int(0),
    );
    return tuple(
        int(id),
        tuple(details, list(votes.map(int)), int(1n << 240n), int(-123n)),
    );
}

describe("ElectorContract complaints", () => {
    it.each([
        ["0a", "ef"],
        ["00", "ef"],
        ["ab", "0a"],
        ["ab", "00"],
    ])("preserves key prefix 0x%s and reward address prefix 0x%s", async (keyPrefix, rewardPrefix) => {
        const key = keyPrefix + "bc".repeat(31);
        const rewardHash = rewardPrefix + "de".repeat(31);
        const source = provider(list([complaint(1, key, rewardHash)]));
        const [result] = await elector.getComplaints(source, electionId);
        expect(result.publicKey).toEqual(Buffer.from(key, "hex"));
        expect(result.rewardAddress.workChain).toBe(-1);
        expect(result.rewardAddress.hash).toEqual(
            Buffer.from(rewardHash, "hex"),
        );
    });

    it("keeps complaints and votes in list order", async () => {
        const key = "ab".repeat(32);
        const reward = "cd".repeat(32);
        const votes = Array.from({ length: 300 }, (_, i) => i);
        const source = provider(
            list([complaint(1, key, reward), complaint(2, key, reward, votes)]),
        );
        const results = await elector.getComplaints(source, electionId);
        expect(source.get).toHaveBeenCalledWith("list_complaints", [
            int(electionId),
        ]);
        expect(results.map(({ id, votes }) => ({ id, votes }))).toEqual([
            { id: 1n, votes: [] },
            { id: 2n, votes },
        ]);
        expect(results[1].vsetId).toBe(1n << 240n);
        expect(results[1].remainingWeight).toBe(-123n);
    });

    it("accepts an empty complaint list", async () => {
        expect(
            await elector.getComplaints(provider(list([])), electionId),
        ).toEqual([]);
    });
});

function electionState(elect: Cell | null) {
    const credits = Dictionary.empty(
        Dictionary.Keys.BigUint(256),
        Dictionary.Values.BigVarUint(4),
    ).set(7n, 123n);
    return beginCell()
        .storeMaybeRef(elect)
        .storeDict(credits)
        .storeDict(null) // past elections
        .storeCoins(0)
        .storeUint(0, 32)
        .storeUint(0, 256)
        .endCell();
}

describe("ElectorContract current election", () => {
    it("returns null between elections even when credits are present", async () => {
        const source = provider(int(0), electionState(null));
        expect(await elector.getElectionEntities(source)).toBeNull();
        expect(await elector.getActiveElectionId(source)).toBeNull();
    });

    it("returns an open election before the first stake", async () => {
        const elect = beginCell()
            .storeUint(electionId, 32)
            .storeUint(1689267976, 32)
            .storeCoins(300000000000000n)
            .storeCoins(0)
            .storeDict(null) // members
            .storeBit(false) // failed
            .storeBit(false) // finished
            .endCell();
        const source = provider(int(electionId), electionState(elect));
        expect(await elector.getElectionEntities(source)).toEqual({
            startWorkTime: electionId,
            endElectionsTime: 1689267976,
            minStake: 300000000000000n,
            allStakes: 0n,
            entities: [],
        });
        expect(await elector.getActiveElectionId(source)).toBe(electionId);
        expect(source.get).toHaveBeenCalledWith("active_election_id", []);
    });
});
