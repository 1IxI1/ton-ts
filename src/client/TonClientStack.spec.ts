import { Address, beginCell } from "@ton/core";
import { TonClient } from "./TonClient";

const address = new Address(0, Buffer.alloc(32));

function clientWithStack(stack: unknown[]) {
    return new TonClient({
        endpoint: "https://example.invalid",
        httpAdapter: async (config) => ({
            config,
            status: 200,
            statusText: "OK",
            headers: {},
            data: { ok: true, result: { gas_used: 1, exit_code: 0, stack } },
        }),
    });
}

function numberEntry(value: string) {
    return {
        "@type": "tvm.stackEntryNumber",
        number: { "@type": "tvm.numberDecimal", number: value },
    };
}

function tuple(...elements: unknown[]) {
    return { "@type": "tvm.tuple", elements };
}

function list(...elements: unknown[]) {
    return { "@type": "tvm.list", elements };
}

describe("TonClient get method results", () => {
    it("preserves nested tuple item types and integer precision", async () => {
        const cell = beginCell().storeUint(42, 8).endCell();
        const slice = beginCell().storeBit(true).endCell();
        const result = tuple(
            numberEntry("9007199254740993"),
            {
                "@type": "tvm.stackEntryCell",
                cell: {
                    "@type": "tvm.cell",
                    bytes: cell.toBoc().toString("base64"),
                },
            },
            {
                "@type": "tvm.stackEntrySlice",
                slice: {
                    "@type": "tvm.slice",
                    bytes: slice.toBoc().toString("base64"),
                },
            },
            { "@type": "tvm.stackEntryTuple", tuple: tuple(numberEntry("-7")) },
        );
        const client = clientWithStack([["tuple", result]]);
        const { stack } = await client.runMethod(address, "get_data");
        const items = stack.readTuple();
        expect(items.readBigNumber()).toBe(9007199254740993n);
        expect(items.peek().type).toBe("cell");
        expect(items.readCell().equals(cell)).toBe(true);
        expect(items.peek().type).toBe("slice");
        expect(items.readCell().equals(slice)).toBe(true);
        expect(items.readTuple().readBigNumber()).toBe(-7n);
        expect(items.remaining).toBe(0);
    });

    it("distinguishes empty tuples from empty lists and null", async () => {
        const client = clientWithStack([
            ["tuple", tuple()],
            ["list", list()],
            ["null", null],
            [
                "tuple",
                tuple({ "@type": "tvm.stackEntryTuple", tuple: tuple() }),
            ],
        ]);
        const { stack } = await client.runMethod(address, "get_data");
        expect(stack.readTupleOpt()?.remaining).toBe(0);
        expect(stack.readLispList()).toEqual([]);
        expect(stack.readTupleOpt()).toBeNull();
        expect(stack.readTuple().readTuple().remaining).toBe(0);
    });

    it("reads a single plugin as a null-terminated list of tuples", async () => {
        const plugin = tuple(numberEntry("-1"), numberEntry("123"));
        const client = clientWithStack([
            ["list", list({ "@type": "tvm.stackEntryTuple", tuple: plugin })],
        ]);
        const { stack } = await client.runMethod(address, "get_plugin_list");
        expect(stack.readLispList()).toEqual([
            {
                type: "tuple",
                items: [
                    { type: "int", value: -1n },
                    { type: "int", value: 123n },
                ],
            },
        ]);
    });

    it("preserves the order of a list inside a tuple", async () => {
        const entries = list(
            numberEntry("3"),
            numberEntry("1"),
            numberEntry("2"),
        );
        const client = clientWithStack([
            ["tuple", tuple({ "@type": "tvm.stackEntryList", list: entries })],
        ]);
        const { stack } = await client.runMethodWithError(address, "get_data");
        expect(stack.readTuple().readLispList()).toEqual([
            { type: "int", value: 3n },
            { type: "int", value: 1n },
            { type: "int", value: 2n },
        ]);
    });
});
