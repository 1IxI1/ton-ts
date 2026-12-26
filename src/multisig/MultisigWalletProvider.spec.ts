import { beginCell, Cell, internal, loadMessage } from "@ton/core";
import { keyPairFromSeed, sign } from "@ton/crypto";
import { Blockchain } from "@ton/sandbox";
import { TonClient } from "../client/TonClient";
import { MultisigOrderBuilder } from "./MultisigOrderBuilder";
import { MultisigWallet } from "./MultisigWallet";

const owner = keyPairFromSeed(Buffer.alloc(32, 1));
const keys = [keyPairFromSeed(Buffer.alloc(32, 2)).publicKey, owner.publicKey];

function createOrder(wallet: MultisigWallet) {
    const builder = new MultisigOrderBuilder(wallet.walletId);
    builder.addMessage(internal({ to: wallet.address, value: 10000000n }), 3);
    return builder.build();
}

function activeClient(wallet: MultisigWallet) {
    const client = new TonClient({ endpoint: "https://example.invalid" });
    const read = jest.spyOn(client, "getContractState").mockResolvedValue({
        state: "active",
        balance: 1000000000n,
        extra_currencies: [],
        code: wallet.init.code!.toBoc(),
        data: wallet.init.data!.toBoc(),
        lastTransaction: null,
        blockId: { workchain: 0, shard: "0", seqno: 1 },
        timestampt: 0,
    });
    const send = jest.spyOn(client, "sendFile").mockResolvedValue(undefined);
    return { client, read, send };
}

describe("MultisigWallet providers", () => {
    it("accepts both direct and opened wallets in addSignature", () => {
        const wallet = new MultisigWallet(keys, 0, 123, 2);
        const { client } = activeClient(wallet);
        const order = createOrder(wallet);
        const signature = sign(order.payload.hash(), owner.secretKey);

        order.addSignature(1, signature, wallet);
        expect(order.signatures[1]).toEqual(signature);
        order.clearSignatures();
        order.addSignature(1, signature, client.open(wallet));
        expect(order.signatures[1]).toEqual(signature);
    });

    it("maps public keys to owner IDs directly and through client.open", () => {
        const wallet = new MultisigWallet(keys, 0, 123, 2);
        const { client } = activeClient(wallet);
        const opened = client.open(wallet);
        const reversed = [keys[1], keys[0]];

        expect(reversed.map(wallet.getOwnerIdByPubkey, wallet)).toEqual([1, 0]);
        expect(reversed.map(opened.getOwnerIdByPubkey, opened)).toEqual([1, 0]);
    });

    it("uses the supplied provider and sends identical bodies directly and through client.open", async () => {
        const wallet = new MultisigWallet(keys, 0, 123, 2);
        const { client, send } = activeClient(wallet);
        wallet.provider = client.provider(wallet.address);
        const fallback = jest.spyOn(wallet.provider, "external");
        const provider = client.provider(wallet.address);
        const opened = client.open(wallet);
        expect(wallet.getOwnerIdByPubkey(owner.publicKey)).toBe(1);
        expect(opened.getOwnerIdByPubkey(owner.publicKey)).toBe(1);

        const order = createOrder(wallet);
        const cell = order.toCell(1);
        const signature = sign(cell.hash(), owner.secretKey);
        await wallet.sendOrder(order, owner.secretKey, provider);
        await wallet.sendOrderWithoutSecretKey(order, signature, 1, provider);
        await opened.sendOrder(order, owner.secretKey);
        await opened.sendOrderWithoutSecretKey(order, signature, 1);

        expect(fallback).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledTimes(4);
        const expected = beginCell()
            .storeBuffer(signature)
            .storeSlice(cell.asSlice())
            .endCell();
        for (const [boc] of send.mock.calls) {
            const message = loadMessage(Cell.fromBoc(boc)[0].beginParse());
            expect(message.body.equals(expected)).toBe(true);
        }
    });

    it("retains the pending order counter without changing the initial state", async () => {
        const chain = await Blockchain.create();
        const deployer = await chain.treasury("deployer");
        const wallet = new MultisigWallet(keys, 0, 123, 2);
        await deployer.send({
            to: wallet.address,
            init: wallet.init,
            value: 1000000000n,
        });
        await chain
            .openContract(wallet)
            .sendOrder(createOrder(wallet), owner.secretKey);

        const restored = await MultisigWallet.fromAddress(wallet.address, {
            provider: chain.provider(wallet.address),
        });
        expect(restored.owners.get(1)).toEqual(
            Buffer.concat([owner.publicKey, Buffer.from([1])]),
        );
        expect(restored.owners.get(0)).toEqual(wallet.owners.get(0));
        expect(restored.init.data!.equals(wallet.init.data!)).toBe(true);
        expect(restored.address.equals(wallet.address)).toBe(true);
    });

    it("reads state only once when sending multiple orders after fromAddress", async () => {
        const wallet = new MultisigWallet(keys, 0, 123, 2);
        const { client, read, send } = activeClient(wallet);
        const restored = await MultisigWallet.fromAddress(wallet.address, {
            client,
        });
        const order = createOrder(restored);
        await restored.sendOrder(order, owner.secretKey);
        await restored.sendOrderWithoutSecretKey(
            order,
            sign(order.toCell(1).hash(), owner.secretKey),
            1,
        );
        expect(read).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(2);
    });
});
