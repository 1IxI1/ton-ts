import { beginCell, Cell, ContractProvider, TupleReader } from "@ton/core";
import { WalletContractV4 } from "./WalletContractV4";

const wallet = WalletContractV4.create({
    workchain: 0,
    publicKey: Buffer.alloc(32),
});
const code = wallet.init.code.toBoc({ idx: true, crc32: false });
const data = beginCell()
    .storeUint(0xfedcba98, 32)
    .storeSlice(wallet.init.data.beginParse().skip(32))
    .endCell()
    .toBoc();

function providerFor(
    code: Buffer | null,
    data: Buffer | null,
): ContractProvider {
    return {
        getState: jest.fn(async () => ({
            balance: 0n,
            extracurrency: null,
            last: null,
            state: { type: "active" as const, code, data },
        })),
        get: jest.fn(async () => ({
            stack: new TupleReader([{ type: "int", value: 17n }]),
        })),
        external: jest.fn(),
        internal: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    };
}

describe("WalletContractV4 seqno", () => {
    it("reads the unsigned seqno from a V4R2 snapshot without another call", async () => {
        const provider = providerFor(code, data);
        expect(await wallet.getSeqno(provider)).toBe(0xfedcba98);
        expect(provider.getState).toHaveBeenCalledTimes(1);
        expect(provider.get).not.toHaveBeenCalled();
    });

    it.each([
        ["unknown code", Cell.EMPTY.toBoc(), data],
        ["missing code", null, data],
        ["missing data", code, null],
        ["invalid code BoC", Buffer.alloc(1), data],
        ["invalid data BoC", code, Buffer.alloc(1)],
        ["short data cell", code, Cell.EMPTY.toBoc()],
    ] as const)("uses the getter for %s", async (_, code, data) => {
        const provider = providerFor(code, data);
        expect(await wallet.getSeqno(provider)).toBe(17);
        expect(provider.get).toHaveBeenCalledWith("seqno", []);
    });
});
