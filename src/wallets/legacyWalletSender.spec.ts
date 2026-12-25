import {
    beginCell,
    Cell,
    ContractProvider,
    ContractState,
    loadMessageRelaxed,
    TupleReader,
} from "@ton/core";
import { randomTestKey, testAddress } from "../utils/testUtils";
import { WalletContractV1R1 } from "./v1/r1";
import { WalletContractV1R2 } from "./v1/r2";
import { WalletContractV1R3 } from "./v1/r3";
import { WalletContractV2R1 } from "./v2/r1";
import { WalletContractV2R2 } from "./v2/r2";
import { WalletContractV3R1 } from "./v3/r1";
import { WalletContractV3R2 } from "./v3/r2";

function providerFor(state: ContractState["state"]) {
    return {
        getState: jest.fn(async () => ({
            state,
            balance: 0n,
            extracurrency: null,
            last: null,
        })),
        get: jest.fn(async () => ({
            stack: new TupleReader([{ type: "int", value: 17n }]),
        })),
        external: jest.fn<Promise<void>, [Cell]>().mockResolvedValue(undefined),
        internal: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    } satisfies ContractProvider;
}

const key = randomTestKey("legacy-wallet-sender");
const config = { workchain: 0, publicKey: key.publicKey };

for (const Wallet of [
    WalletContractV1R1,
    WalletContractV1R2,
    WalletContractV1R3,
    WalletContractV2R1,
    WalletContractV2R2,
    WalletContractV3R1,
    WalletContractV3R2,
]) {
    describe(Wallet.name, () => {
        const wallet = Wallet.create(config);

        it("preserves coins and extra currencies in sender transfers", async () => {
            const provider = providerFor({ type: "uninit" });
            const to = testAddress("recipient");
            await wallet.sender(provider, key.secretKey).send({
                to,
                value: 10_000_000n,
                extracurrency: { 100: 7n },
                bounce: false,
            });

            expect(provider.get).not.toHaveBeenCalled();
            expect(provider.external).toHaveBeenCalledTimes(1);
            const [[transfer]] = provider.external.mock.calls;
            const { info } = loadMessageRelaxed(transfer.refs[0].beginParse());
            if (info.type !== "internal") {
                throw new Error("Expected an internal message");
            }
            expect(info.dest.equals(to)).toBe(true);
            expect(info.bounce).toBe(false);
            expect(info.value.coins).toBe(10_000_000n);
            expect(info.value.other?.get(100)).toBe(7n);
        });

        it("reads the unsigned seqno from a single wallet snapshot", async () => {
            const data = beginCell()
                .storeUint(0x80000001, 32)
                .storeSlice(wallet.init.data.beginParse().skip(32))
                .endCell();
            const provider = providerFor({
                type: "active",
                code: wallet.init.code.toBoc({ crc32: false }),
                data: data.toBoc({ idx: true }),
            });

            expect(await wallet.getSeqno(provider)).toBe(0x80000001);
            expect(provider.getState).toHaveBeenCalledTimes(1);
            expect(provider.get).not.toHaveBeenCalled();
        });
    });
}

describe("Legacy wallet seqno fallback", () => {
    const wallet = WalletContractV3R2.create(config);
    const code = wallet.init.code.toBoc();
    const data = wallet.init.data.toBoc();

    it.each([
        { reason: "missing data", code, data: null },
        { reason: "invalid BoC", code, data: Buffer.from("invalid") },
        { reason: "truncated storage", code, data: Cell.EMPTY.toBoc() },
        { reason: "missing code", code: null, data },
        { reason: "different code", code: Cell.EMPTY.toBoc(), data },
    ])("uses the getter for $reason", async ({ code, data }) => {
        const provider = providerFor({ type: "active", code, data });
        expect(await wallet.getSeqno(provider)).toBe(17);
        expect(provider.get).toHaveBeenCalledWith("seqno", []);
        expect(provider.get).toHaveBeenCalledTimes(1);
    });

    it("returns zero for a frozen wallet without calling a getter", async () => {
        const provider = providerFor({
            type: "frozen",
            stateHash: Buffer.alloc(32),
        });
        expect(await wallet.getSeqno(provider)).toBe(0);
        expect(provider.get).not.toHaveBeenCalled();
    });
});
