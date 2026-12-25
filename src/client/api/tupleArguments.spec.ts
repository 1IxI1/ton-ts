import { Address, beginCell, TupleBuilder, TupleItem } from "@ton/core";
import { TonClient } from "../TonClient";

async function requestStack(items: TupleItem[]): Promise<unknown> {
    let stack: unknown;
    const client = new TonClient({
        endpoint: "https://example.invalid/api/v2/jsonRPC",
        httpAdapter: async (config) => {
            stack = JSON.parse(config.data).params.stack;
            return {
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: {
                    ok: true,
                    result: { exit_code: 0, gas_used: 1, stack: [] },
                },
            };
        },
    });
    await client.runMethod(
        new Address(0, Buffer.alloc(32)),
        "get_value",
        items,
    );
    return stack;
}

describe("TonClient tuple arguments", () => {
    const cell = beginCell().storeUint(42, 8).endCell();
    const slice = beginCell().storeBit(true).storeRef(cell).endCell();
    const cellBoc = cell.toBoc().toString("base64");
    const sliceBoc = slice.toBoc().toString("base64");

    it("keeps empty tuples distinct and preserves legacy argument tags", async () => {
        const args = new TupleBuilder();
        args.writeNumber(7);
        args.writeCell(cell);
        args.writeTuple([]);
        args.writeSlice(slice);
        args.writeBuilder(cell);

        expect(await requestStack(args.build())).toEqual([
            ["num", "7"],
            ["tvm.Cell", cellBoc],
            ["tuple", { "@type": "tvm.tuple", elements: [] }],
            ["tvm.Slice", sliceBoc],
            ["tvm.Builder", cellBoc],
        ]);
    });

    it("encodes ordered tuple elements as typed Tonlib entries recursively", async () => {
        const nested = new TupleBuilder();
        nested.writeCell(cell);
        nested.writeSlice(slice);
        const tuple = new TupleBuilder();
        tuple.writeNumber(-9007199254740993n);
        tuple.writeNumber(0);
        tuple.writeTuple(nested.build());
        const args = new TupleBuilder();
        args.writeTuple(tuple.build());

        const nestedElements = [
            {
                "@type": "tvm.stackEntryCell",
                cell: { "@type": "tvm.cell", bytes: cellBoc },
            },
            {
                "@type": "tvm.stackEntrySlice",
                slice: { "@type": "tvm.slice", bytes: sliceBoc },
            },
        ];
        const elements = [
            {
                "@type": "tvm.stackEntryNumber",
                number: {
                    "@type": "tvm.numberDecimal",
                    number: "-9007199254740993",
                },
            },
            {
                "@type": "tvm.stackEntryNumber",
                number: { "@type": "tvm.numberDecimal", number: "0" },
            },
            {
                "@type": "tvm.stackEntryTuple",
                tuple: { "@type": "tvm.tuple", elements: nestedElements },
            },
        ];
        expect(await requestStack(args.build())).toEqual([
            ["tuple", { "@type": "tvm.tuple", elements }],
        ]);
    });

    it.each<TupleItem>([
        { type: "null" },
        { type: "nan" },
        { type: "builder", cell },
    ])("rejects unsupported tuple element $type", async (item) => {
        await expect(
            requestStack([{ type: "tuple", items: [item] }]),
        ).rejects.toThrow("Unsupported stack item type: " + item.type);
    });
});
