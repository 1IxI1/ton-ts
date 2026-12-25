import {
    Address,
    beginCell,
    ContractProvider,
    ContractState,
    TupleBuilder,
    TupleReader,
} from "@ton/core";
import { JettonMaster } from "./JettonMaster";
import { JettonWallet } from "./JettonWallet";

const master = JettonMaster.create(new Address(0, Buffer.alloc(32, 1)));
const wallet = JettonWallet.create(new Address(0, Buffer.alloc(32, 2)));
const owner = new Address(0, Buffer.alloc(32, 3));
const walletCode = beginCell().storeUint(42, 8).endCell();
const largeAmount = (1n << 80n) + 1n;

function mockProvider(): jest.Mocked<ContractProvider> {
    return {
        get: jest.fn(),
        getState: jest.fn(),
        internal: jest.fn(),
        external: jest.fn(),
        open: jest.fn(),
        getTransactions: jest.fn(),
    };
}

describe("JettonMaster.getJettonData", () => {
    it.each([
        { type: "addr_std", admin: owner, mintable: false },
        { type: "addr_std", admin: owner, mintable: true },
        { type: "addr_none", admin: null, mintable: true },
    ])("reads all fields with $type and mintable=$mintable", async ({
        admin,
        mintable,
    }) => {
        const provider = mockProvider();
        const content = beginCell()
            .storeUint(1, 8)
            .storeStringTail("uri")
            .endCell();
        const tuple = new TupleBuilder();
        tuple.writeNumber(largeAmount);
        tuple.writeBoolean(mintable);
        tuple.writeSlice(beginCell().storeAddress(admin).endCell());
        tuple.writeCell(content);
        tuple.writeCell(walletCode);
        provider.get.mockResolvedValue({
            stack: new TupleReader(tuple.build()),
        });

        const data = await master.getJettonData(provider);
        expect(provider.get).toHaveBeenCalledWith("get_jetton_data", []);
        expect(data.totalSupply).toBe(largeAmount);
        expect(data.mintable).toBe(mintable);
        if (admin === null) {
            expect(data.adminAddress).toBeNull();
        } else {
            expect(data.adminAddress?.equals(admin)).toBe(true);
        }
        expect(data.content.equals(content)).toBe(true);
        expect(data.walletCode.equals(walletCode)).toBe(true);
    });
});

describe("JettonWallet.getBalance", () => {
    const active: ContractState = {
        balance: 123n,
        extracurrency: null,
        last: null,
        state: { type: "active", code: null, data: null },
    };

    it.each<ContractState["state"]>([
        { type: "uninit" },
        { type: "frozen", stateHash: Buffer.alloc(32) },
    ])("returns zero without running a getter for $type", async (state) => {
        const provider = mockProvider();
        provider.getState.mockResolvedValue({ ...active, state });
        await expect(wallet.getBalance(provider)).resolves.toBe(0n);
        expect(provider.get).not.toHaveBeenCalled();
    });

    it.each([
        0n,
        largeAmount,
    ])("reads an active balance of %s", async (balance) => {
        const provider = mockProvider();
        provider.getState.mockResolvedValue(active);
        const tuple = new TupleBuilder();
        tuple.writeNumber(balance);
        tuple.writeAddress(owner);
        tuple.writeAddress(master.address);
        tuple.writeCell(walletCode);
        provider.get.mockResolvedValue({
            stack: new TupleReader(tuple.build()),
        });

        await expect(wallet.getBalance(provider)).resolves.toBe(balance);
        expect(provider.get).toHaveBeenCalledWith("get_wallet_data", []);
        expect(provider.get).toHaveBeenCalledTimes(1);
    });

    it("propagates state lookup errors", async () => {
        const provider = mockProvider();
        const error = new Error("state lookup timed out");
        provider.getState.mockRejectedValue(error);
        await expect(wallet.getBalance(provider)).rejects.toBe(error);
        expect(provider.get).not.toHaveBeenCalled();
    });

    it("propagates getter errors", async () => {
        const provider = mockProvider();
        const error = new Error("get method timed out");
        provider.getState.mockResolvedValue(active);
        provider.get.mockRejectedValue(error);
        await expect(wallet.getBalance(provider)).rejects.toBe(error);
    });

    it("rejects a malformed balance", async () => {
        const provider = mockProvider();
        provider.getState.mockResolvedValue(active);
        provider.get.mockResolvedValue({
            stack: new TupleReader([{ type: "null" }]),
        });
        await expect(wallet.getBalance(provider)).rejects.toThrow();
    });
});
