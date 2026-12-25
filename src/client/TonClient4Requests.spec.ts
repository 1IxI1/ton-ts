import {
    beginCell,
    Cell,
    contractAddress,
    loadMessage,
    parseTuple,
    serializeTuple,
    TupleItem,
    TupleReader,
} from "@ton/core";
import { InternalAxiosRequestConfig } from "axios";
import { TonClient4, TonClient4Parameters } from "./TonClient4";

const endpoint = "https://example.test/v4";
const init = { code: beginCell().storeUint(42, 8).endCell(), data: Cell.EMPTY };
const address = contractAddress(0, init);
const block = {
    seqno: 42,
    workchain: -1,
    shard: "0",
    fileHash: "",
    rootHash: "",
};
const latest = { last: block, init: block, stateRootHash: "", now: 0 };
const sent = { [`post ${endpoint}/send`]: { status: 1 } };
const runUrl = `${endpoint}/block/7/${address}/run/get_nft_content`;
const runResult = {
    exitCode: 0,
    resultRaw: null,
    block: { ...block, seqno: 7 },
    shardBlock: { ...block, workchain: 0 },
};

function mockClient(
    responses: Record<string, unknown>,
    options?: Partial<TonClient4Parameters>,
) {
    const requests: InternalAxiosRequestConfig[] = [];
    const client = new TonClient4({
        endpoint,
        ...options,
        async httpAdapter(config) {
            const route = `${config.method} ${config.url}`;
            if (!(route in responses)) {
                throw new Error(`Unexpected request: ${route}`);
            }
            requests.push(config);
            return {
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: responses[route],
            };
        },
    });
    return { client, requests };
}

function nftArgs(size: number): TupleItem[] {
    return [
        { type: "int", value: 1n },
        {
            type: "cell",
            cell: beginCell().storeStringTail("x".repeat(size)).endCell(),
        },
    ];
}

function externalInit(request: InternalAxiosRequestConfig) {
    const { boc } = JSON.parse(request.data);
    return loadMessage(Cell.fromBase64(boc).beginParse()).init;
}

describe("TonClient4 requests", () => {
    it.each([
        { suffix: "///", timeout: undefined, expected: 5000 },
        { suffix: "/", timeout: 1234, expected: 1234 },
        { suffix: "", timeout: 0, expected: 0 },
    ])("preserves the endpoint prefix and timeout ($timeout)", async ({
        suffix,
        timeout,
        expected,
    }) => {
        const { client, requests } = mockClient(
            { [`get ${endpoint}/block/latest`]: latest, ...sent },
            { endpoint: endpoint + suffix, timeout },
        );
        await client.getLastBlock();
        await client.sendMessage(Cell.EMPTY.toBoc());
        expect(requests.map((r) => r.timeout)).toEqual([expected, expected]);
    });

    it("keeps an empty stack out of the URL at the requested block", async () => {
        const { client, requests } = mockClient({
            [`get ${endpoint}/block/7/${address}/run/seqno`]: runResult,
        });
        await client.providerAt(7, address).get("seqno", []);
        await client.runMethod(7, address, "seqno");
        expect(requests).toHaveLength(2);
    });

    it("uses a URL-safe GET argument at the 500-character limit", async () => {
        const args = nftArgs(333);
        const param = serializeTuple(args)
            .toBoc({ idx: false, crc32: false })
            .toString("base64url");
        expect(param).toHaveLength(500);
        const { client, requests } = mockClient({
            [`get ${runUrl}/${param}`]: runResult,
        });
        await client.runMethod(7, address, "get_nft_content", args);
        expect(requests).toHaveLength(1);
    });

    it("posts the stack as plain base64 one byte beyond the limit", async () => {
        const args = nftArgs(334);
        const { client, requests } = mockClient(
            { [`post ${runUrl}`]: runResult },
            { timeout: 0 },
        );
        await client.runMethod(7, address, "get_nft_content", args);
        expect(requests).toHaveLength(1);
        const [request] = requests;
        expect(request.timeout).toBe(0);
        expect(request.headers.get("Content-Type")).toBe("text/plain");
        const boc = Buffer.from(request.data, "base64");
        expect(boc.toString("base64url")).toHaveLength(502);
        expect(request.data).toBe(boc.toString("base64"));
        const reader = new TupleReader(parseTuple(Cell.fromBoc(boc)[0]));
        expect(reader.readBigNumber()).toBe(1n);
        expect(reader.readCell().beginParse().loadStringTail()).toBe(
            "x".repeat(334),
        );
        expect(reader.remaining).toBe(0);
    });

    it.each([
        "provider",
        "providerAt",
    ])("%s sends without fetching a block when init is absent", async (kind) => {
        const { client, requests } = mockClient(sent);
        const provider =
            kind === "provider"
                ? client.provider(address)
                : client.providerAt(7, address);
        const send = jest.fn();
        await provider.internal({ send }, { value: 1n });
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ to: address, value: 1n, init: null }),
        );
        expect(requests).toHaveLength(0);
        await provider.external(Cell.EMPTY);
        expect(requests).toHaveLength(1);
        expect(externalInit(requests[0])).toBeNull();
    });

    it.each([
        "active",
        "uninit",
    ])("providerAt checks the latest state before sending to an %s account", async (type) => {
        const { client, requests } = mockClient({
            [`get ${endpoint}/block/latest`]: latest,
            [`get ${endpoint}/block/42/${address}/lite`]: {
                account: {
                    state: { type, codeHash: "", dataHash: "" },
                    balance: { coins: "0", currencies: {} },
                    last: null,
                    storageStat: null,
                },
            },
            ...sent,
        });
        const provider = client.providerAt(7, address, init);
        const expected = type === "active" ? null : init;
        const send = jest.fn();
        await provider.internal({ send }, { value: 1n });
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ init: expected }),
        );
        expect(requests).toHaveLength(2);
        await provider.external(Cell.EMPTY);
        expect(requests).toHaveLength(5);
        const attached = externalInit(requests[4]);
        if (expected) {
            expect(attached?.code?.equals(expected.code)).toBe(true);
            expect(attached?.data?.equals(expected.data)).toBe(true);
        } else {
            expect(attached).toBeNull();
        }
    });
});
