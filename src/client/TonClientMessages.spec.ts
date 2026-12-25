import {
    beginCell,
    contractAddress,
    external,
    StateInit,
    storeMessage,
} from "@ton/core";
import { TonClient } from "./TonClient";

const init = {
    code: beginCell().storeUint(1, 8).endCell(),
    data: beginCell().storeUint(2, 8).endCell(),
};
const address = contractAddress(0, init);
const body = beginCell().storeUint(42, 32).endCell();

function mockClient(results: Record<string, unknown>) {
    const calls: { method: string; params: unknown }[] = [];
    const client = new TonClient({
        endpoint: "https://example.invalid/jsonRPC",
        httpAdapter: async (config) => {
            const { method, params } = JSON.parse(config.data);
            calls.push({ method, params });
            if (!(method in results)) {
                throw new Error(`Unexpected RPC: ${method}`);
            }
            return {
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: { ok: true, result: results[method] },
            };
        },
    });
    return { client, calls };
}

function sendBocCall(init: StateInit | null) {
    const message = external({ to: address, body, init });
    const boc = beginCell().store(storeMessage(message)).endCell().toBoc();
    return { method: "sendBoc", params: { boc: boc.toString("base64") } };
}

describe("TonClient message fees", () => {
    const fees = {
        "@type": "fees",
        in_fwd_fee: 1,
        storage_fee: 2,
        gas_fee: 3,
        fwd_fee: 4,
    };

    it.each([
        {
            destination_fees: [
                { ...fees, gas_fee: 7 },
                { ...fees, gas_fee: 5 },
            ],
        },
        { destination_fees: [] },
        {},
    ])("preserves the fee breakdown for %j", async (destinations) => {
        const result = {
            "@type": "query.fees",
            source_fees: fees,
            ...destinations,
        };
        const { client, calls } = mockClient({ estimateFee: result });
        const estimate = await client.estimateExternalMessageFee(address, {
            body,
            initCode: init.code,
            initData: init.data,
            ignoreSignature: false,
        });
        expect(estimate).toStrictEqual(result);
        expect(calls).toEqual([
            {
                method: "estimateFee",
                params: {
                    address: address.toString(),
                    body: body.toBoc().toString("base64"),
                    init_code: init.code.toBoc().toString("base64"),
                    init_data: init.data.toBoc().toString("base64"),
                    ignore_chksig: false,
                },
            },
        ]);
    });
});

describe("TonClient StateInit selection", () => {
    const sendBoc = { "@type": "ok" };

    it("resolves deployment using the client's state provider", async () => {
        const { client, calls } = mockClient({});
        const lookup = jest
            .spyOn(client, "getContractState")
            .mockResolvedValue({
                state: "active",
                code: init.code.toBoc(),
                data: init.data.toBoc(),
                balance: 1n,
                extra_currencies: undefined,
                lastTransaction: null,
                blockId: { workchain: 0, shard: "0", seqno: 1 },
                timestampt: 1,
            });
        const send = jest.fn(async () => {});
        await client.provider(address, init).internal({ send }, { value: 1n });
        expect(lookup).toHaveBeenCalledWith(address);
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ init: null }),
        );
        expect(calls).toEqual([]);
    });

    it.each([
        { address },
        { address, init: null },
    ])("sends without a state lookup when init is absent (%#)", async (contract) => {
        const { client, calls } = mockClient({ sendBoc });
        await client.sendExternalMessage(contract, body);
        expect(calls).toEqual([sendBocCall(null)]);
    });

    it.each([
        { state: "active", expected: null },
        { state: "uninitialized", expected: init },
        { state: "frozen", expected: init },
    ])("resolves init for a $state account on each send", async ({
        state,
        expected,
    }) => {
        const hash = Buffer.alloc(32).toString("base64");
        const { client, calls } = mockClient({
            sendBoc,
            getAddressInformation: {
                state,
                balance: "1000",
                code:
                    state === "active"
                        ? init.code.toBoc().toString("base64")
                        : "",
                data:
                    state === "active"
                        ? init.data.toBoc().toString("base64")
                        : "",
                frozen_hash: state === "frozen" ? hash : "",
                last_transaction_id: {
                    "@type": "internal.transactionId",
                    lt: "0",
                    hash,
                },
                block_id: {
                    "@type": "ton.blockIdExt",
                    workchain: 0,
                    shard: "-9223372036854775808",
                    seqno: 1,
                    root_hash: hash,
                    file_hash: hash,
                },
                sync_utime: 1,
            },
        });
        const provider = client.provider(address, init);
        const send = jest.fn(async () => {});
        await client.sendExternalMessage({ address, init }, body);
        await provider.external(body);
        await provider.internal({ send }, { value: 1n, body });

        const lookup = {
            method: "getAddressInformation",
            params: { address: address.toString() },
        };
        const broadcast = sendBocCall(expected);
        expect(calls).toEqual([lookup, broadcast, lookup, broadcast, lookup]);
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ to: address, init: expected }),
        );
    });
});
