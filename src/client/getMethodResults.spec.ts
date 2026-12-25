import { Address, serializeTuple, TupleItem } from "@ton/core";
import { AxiosAdapter } from "axios";
import { TonClient } from "./TonClient";
import { TonClient4 } from "./TonClient4";

const address = new Address(0, Buffer.alloc(32));

function respond(data: unknown): AxiosAdapter {
    return async (config) => ({
        config,
        status: 200,
        statusText: "OK",
        headers: {},
        data,
    });
}

describe("TonClient get method results", () => {
    function createClient(exitCode: number) {
        return new TonClient({
            endpoint: "https://example.invalid",
            httpAdapter: respond({
                ok: true,
                result: {
                    gas_used: 120,
                    exit_code: exitCode,
                    stack: [["num", "7"]],
                },
            }),
        });
    }

    it.each([0, 1])("accepts exit code %i", async (exitCode) => {
        const client = createClient(exitCode);
        for (const method of ["runMethod", "callGetMethod"] as const) {
            const result = await client[method](address, "seqno");
            expect(result.gas_used).toBe(120);
            expect(result.stack.readNumber()).toBe(7);
        }
        const { stack } = await client.provider(address).get("seqno", []);
        expect(stack.readNumber()).toBe(7);
    });

    it.each([11, -14])("rejects exit code %i", async (exitCode) => {
        const client = createClient(exitCode);
        const error = new Error(
            `Unable to execute get method. Got exit_code: ${exitCode}`,
        );
        for (const method of ["runMethod", "callGetMethod"] as const) {
            await expect(client[method](address, "seqno")).rejects.toThrow(
                error,
            );
        }
        await expect(client.provider(address).get("seqno", [])).rejects.toThrow(
            error,
        );
    });

    it.each([0, 1, 11, -14])("preserves exit code %i", async (exitCode) => {
        const client = createClient(exitCode);
        for (const method of [
            "runMethodWithError",
            "callGetMethodWithError",
        ] as const) {
            const result = await client[method](address, "seqno");
            const code: number = result.exit_code;
            expect(code).toBe(exitCode);
            expect(result.gas_used).toBe(120);
            expect(result.stack.readNumber()).toBe(7);
        }
    });
});

describe("TonClient4 get method results", () => {
    function createClient(exitCode: number, resultRaw: string | null) {
        const block = {
            workchain: -1,
            seqno: 42,
            shard: "8000000000000000",
            rootHash: "",
            fileHash: "",
        };
        return new TonClient4({
            endpoint: "https://example.invalid",
            httpAdapter: respond({
                exitCode,
                resultRaw,
                block,
                shardBlock: { ...block, workchain: 0 },
            }),
        });
    }

    it.each([0, 1])("reuses the reader for exit code %i", async (exitCode) => {
        const items: TupleItem[] = [
            { type: "int", value: 7n },
            { type: "int", value: 8n },
        ];
        const client = createClient(
            exitCode,
            serializeTuple(items).toBoc().toString("base64"),
        );
        const method = await client.runMethod(42, address, "get_pair");
        jest.spyOn(client, "runMethod").mockResolvedValueOnce(method);
        const { stack } = await client
            .providerAt(42, address)
            .get("get_pair", []);
        expect(stack).toBe(method.reader);
        expect(stack.readNumber()).toBe(7);
        expect(stack.readNumber()).toBe(8);
        expect(method.result).toEqual(items);
    });

    it.each([11, -14])("provider rejects exit code %i", async (exitCode) => {
        const client = createClient(exitCode, null);
        await expect(
            client.providerAt(42, address).get("seqno", []),
        ).rejects.toThrow(new Error(`Exit code: ${exitCode}`));
    });
});
