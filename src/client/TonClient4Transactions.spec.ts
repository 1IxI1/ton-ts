import { Address, Cell } from "@ton/core";
import type { InternalAxiosRequestConfig } from "axios";
import { ParsedTransaction, TonClient4 } from "./TonClient4";

const address = new Address(0, Buffer.alloc(32));
const hash = Buffer.alloc(32, 0xfb);
const previousHash = Buffer.alloc(32, 0x0a);
const lt = 9007199254740993n;
const block = {
    workchain: 0,
    seqno: 1,
    shard: "-9223372036854775808",
    rootHash: hash.toString("base64"),
    fileHash: hash.toString("base64"),
};
const body = Cell.EMPTY.toBoc().toString("base64");
const transaction = {
    address: address.toString(),
    lt: lt.toString(),
    hash: hash.toString("base64"),
    prevTransaction: {
        lt: (lt - 1n).toString(),
        hash: previousHash.toString("hex").slice(1),
    },
    time: 100,
    outMessagesCount: 2,
    oldStatus: "uninitialized",
    newStatus: "active",
    fees: "1",
    update: { oldHash: block.rootHash, newHash: block.fileHash },
    inMessage: {
        body,
        info: {
            type: "external-in",
            dest: address.toString(),
            src: null,
            importFee: "0",
        },
        init: null,
    },
    outMessages: [
        {
            body,
            info: {
                type: "internal",
                value: "10",
                dest: address.toString(),
                src: address.toString(),
                bounced: false,
                bounce: true,
                ihrDisabled: true,
                createdAt: 100,
                createdLt: (lt + 1n).toString(),
                fwdFee: "1",
                ihrFee: "0",
            },
            init: null,
        },
        {
            body,
            info: { type: "external-out", dest: { bits: 8, data: "ab" } },
            init: null,
        },
    ],
    parsed: {
        seqno: 0,
        body: { type: "payload", cell: body },
        status: "success",
        dest: null,
        kind: "out",
        amount: "-10",
        resolvedAddress: address.toString(),
        bounced: false,
        mentioned: [],
    },
    operation: {
        address: address.toString(),
        items: [
            { kind: "token", amount: "20" },
            { kind: "ton", amount: "-10" },
        ],
        op: { type: "jetton::transfer" },
    },
} satisfies ParsedTransaction;

function mockClient(data: unknown) {
    const requests: InternalAxiosRequestConfig[] = [];
    const client = new TonClient4({
        endpoint: "https://example.invalid",
        httpAdapter: async (config) => {
            requests.push(config);
            return { config, data, status: 200, statusText: "OK", headers: {} };
        },
    });
    return { client, requests };
}

describe("TonClient4 account transactions", () => {
    it("stops at the end of history or a zero count without a request", async () => {
        const { client, requests } = mockClient(null);
        const zeroHash = Buffer.alloc(32);
        const empty = { blocks: [], transactions: [] };
        expect(
            await client.getAccountTransactions(address, 0n, zeroHash),
        ).toEqual([]);
        expect(
            await client.getAccountTransactionsParsed(address, 0n, zeroHash),
        ).toEqual(empty);
        expect(
            await client.getAccountTransactionsParsed(address, lt, hash, 0),
        ).toEqual(empty);
        expect(requests).toHaveLength(0);
    });

    it("accepts an empty BoC only for an empty block list", async () => {
        const { client } = mockClient({ blocks: [], boc: "" });
        expect(await client.getAccountTransactions(address, lt, hash)).toEqual(
            [],
        );
        const invalid = mockClient({ blocks: [block], boc: "" });
        await expect(
            invalid.client.getAccountTransactions(address, lt, hash),
        ).rejects.toThrow();
    });

    const deploy = { code: body, data: body };
    const plain = { ...deploy, splitDepth: null, special: null };
    const full = {
        ...deploy,
        splitDepth: 0,
        special: { tick: false, tock: true },
    };

    it.each([
        { init: deploy, expected: plain },
        { init: plain, expected: plain },
        { init: full, expected: full },
        { init: null, expected: null },
    ])("parses incoming and outgoing messages with init $init", async ({
        init,
        expected,
    }) => {
        const page = (state: typeof init) => ({
            blocks: [block],
            transactions: [
                {
                    ...transaction,
                    inMessage: { ...transaction.inMessage, init: state },
                    outMessages: [
                        { ...transaction.outMessages[0], init: state },
                        transaction.outMessages[1],
                    ],
                },
            ],
        });
        const { client } = mockClient(page(init));
        expect(
            await client.getAccountTransactionsParsed(address, lt, hash),
        ).toStrictEqual(page(expected));
    });

    it("preserves both hash encodings and accepts the padded previous hash as a cursor", async () => {
        const { client, requests } = mockClient({
            blocks: [block],
            transactions: [transaction],
        });
        const { transactions } = await client.getAccountTransactionsParsed(
            address,
            lt,
            hash,
        );
        const { hash: currentHash, prevTransaction } = transactions[0];
        expect(currentHash).toBe(hash.toString("base64"));
        expect(prevTransaction.hash).toBe(
            previousHash.toString("hex").slice(1),
        );
        await client.getAccountTransactionsParsed(
            address,
            BigInt(prevTransaction.lt),
            Buffer.from(prevTransaction.hash.padStart(64, "0"), "hex"),
            1,
        );
        expect(requests[0].params).toEqual({ count: 20 });
        expect(requests[1].params).toEqual({ count: 1 });
        expect(requests[1].url).toBe(
            `https://example.invalid/account/${address}/tx/parsed/${lt - 1n}/${previousHash.toString("base64url")}`,
        );
    });

    it.each([
        { info: { ...transaction.inMessage.info, type: "unknown" } },
        { init: { ...deploy, special: { tick: true } } },
        { init: { ...deploy, splitDepth: "0" } },
        { init: { data: body } },
    ])("rejects invalid message fields %j", async (fields) => {
        const inMessage = { ...transaction.inMessage, ...fields };
        const { client } = mockClient({
            blocks: [block],
            transactions: [{ ...transaction, inMessage }],
        });
        await expect(
            client.getAccountTransactionsParsed(address, lt, hash),
        ).rejects.toThrow();
    });
});
