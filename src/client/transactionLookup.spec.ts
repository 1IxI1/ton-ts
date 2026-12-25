import { Address, Transaction, toNano } from "@ton/core";
import { Blockchain } from "@ton/sandbox";
import { HTTPTransaction } from "./api/HttpApi";
import { TonClient } from "./TonClient";

function rpcTransaction(tx: Transaction): HTTPTransaction {
    return {
        data: tx.raw.toBoc().toString("base64"),
        transaction_id: {
            lt: tx.lt.toString(),
            hash: tx.hash().toString("base64"),
        },
        utime: tx.now,
        fee: tx.totalFees.coins.toString(),
        storage_fee: "0",
        other_fee: tx.totalFees.coins.toString(),
        out_msgs: [],
    };
}

function mockClient(
    reply: (
        method: string,
        params: unknown,
    ) => HTTPTransaction | HTTPTransaction[],
) {
    return new TonClient({
        endpoint: "https://example.invalid",
        httpAdapter: async (config) => {
            const { method, params } = JSON.parse(config.data);
            return {
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: { ok: true, result: reply(method, params) },
            };
        },
    });
}

describe("TonClient transaction lookup", () => {
    let source: Address;
    let destination: Address;
    let sent: Transaction;
    let received: Transaction;

    beforeAll(async () => {
        const blockchain = await Blockchain.create();
        blockchain.now = 1700000001;
        const sender = await blockchain.treasury("source");
        source = sender.address;
        destination = (await blockchain.treasury("destination")).address;
        const { transactions } = await sender.send({
            to: destination,
            value: toNano("1"),
        });
        [sent, received] = transactions;
    });

    it("locates the sending and receiving transactions of one message", async () => {
        const message = sent.outMessages.get(0)?.info;
        if (message?.type !== "internal") {
            throw Error("Expected an internal transfer");
        }
        const { createdLt } = message;
        const client = mockClient((method, params) => {
            expect(params).toEqual({
                source: source.toString(),
                destination: destination.toString(),
                created_lt: createdLt.toString(),
            });
            if (method === "tryLocateSourceTx") {
                return rpcTransaction(sent);
            }
            expect(method).toBe("tryLocateResultTx");
            return rpcTransaction(received);
        });

        const from = await client.tryLocateSourceTx(
            source,
            destination,
            createdLt.toString(),
        );
        const to = await client.tryLocateResultTx(
            source,
            destination,
            createdLt.toString(),
        );
        expect(from).toMatchObject({ address: sent.address, lt: sent.lt });
        expect(to).toMatchObject({
            address: received.address,
            lt: received.lt,
        });
        expect(from.outMessages.get(0)?.info).toMatchObject({ createdLt });
        expect(to.inMessage?.info).toMatchObject({ createdLt });
        expect(to.outMessagesCount).toBe(0);
    });

    it.each([
        "hex",
        "base64",
        "base64url",
    ] as const)("finds a transaction by LT and %s hash", async (encoding) => {
        const lt = received.lt.toString();
        const hash = received.hash();
        const client = mockClient((method, params) => {
            expect(method).toBe("getTransactions");
            expect(params).toEqual({
                address: destination.toString(),
                lt,
                hash: hash.toString("hex"),
                limit: 1,
            });
            return [rpcTransaction(received)];
        });
        const tx = await client.getTransaction(
            destination,
            lt,
            hash.toString(encoding),
        );
        expect(tx?.hash()).toEqual(hash);
    });

    it("sends the same hex cursor for all hash encodings", async () => {
        const hash = sent.hash();
        const hex = hash.toString("hex");
        const client = mockClient((_, params) => {
            expect(params).toMatchObject({ hash: hex });
            return [rpcTransaction(sent)];
        });
        for (const cursor of [
            hex,
            hex.toUpperCase(),
            hash.toString("base64"),
            hash.toString("base64url"),
        ]) {
            const [tx] = await client.getTransactions(source, {
                lt: sent.lt.toString(),
                hash: cursor,
                limit: 1,
                inclusive: true,
            });
            expect(tx.hash()).toEqual(hash);
        }
    });

    it("returns null if the result is empty or either ID component differs", async () => {
        const { lt, hash } = rpcTransaction(sent).transaction_id;
        const client = mockClient(() => [rpcTransaction(sent)]);
        expect(
            await client.getTransaction(
                source,
                lt,
                received.hash().toString("base64"),
            ),
        ).toBeNull();
        expect(
            await client.getTransaction(source, received.lt.toString(), hash),
        ).toBeNull();
        expect(
            await mockClient(() => []).getTransaction(source, lt, hash),
        ).toBeNull();
    });

    it("rejects hashes of the wrong length before making a request", async () => {
        const reply = jest.fn(() => []);
        const client = mockClient(reply);
        const lt = sent.lt.toString();
        const hash = Buffer.alloc(31).toString("base64");
        await expect(client.getTransaction(source, lt, hash)).rejects.toThrow(
            /transaction hash/i,
        );
        await expect(
            client.getTransactions(source, { lt, hash, limit: 1 }),
        ).rejects.toThrow(/transaction hash/i);
        expect(reply).not.toHaveBeenCalled();
    });
});
