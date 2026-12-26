import { internal } from "@ton/core";
import { testAddress } from "../utils/testUtils";
import { MultisigOrderBuilder } from "./MultisigOrderBuilder";

function buildOrder(queryId: bigint, value: bigint) {
    const builder = new MultisigOrderBuilder(123);
    builder.addMessage(internal({ to: testAddress("recipient"), value }), 3);
    builder.queryId = queryId;
    return builder.build();
}

describe("MultisigOrder.unionSignatures", () => {
    it("merges independently built orders with equal payloads", () => {
        const order = buildOrder(1n, 100n);
        const other = buildOrder(1n, 100n);
        expect(order.payload).not.toBe(other.payload);
        expect(order.payload.equals(other.payload)).toBe(true);
        order.signatures[0] = Buffer.alloc(64, 1);
        other.signatures[1] = Buffer.alloc(64, 2);

        order.unionSignatures(other);

        expect(order.signatures).toEqual({
            0: Buffer.alloc(64, 1),
            1: Buffer.alloc(64, 2),
        });
        expect(other.signatures).toEqual({ 1: Buffer.alloc(64, 2) });
    });

    it.each([
        { field: "query ID", queryId: 2n, value: 100n },
        { field: "message", queryId: 1n, value: 101n },
    ])("leaves both orders unchanged when the $field differs", ({
        queryId,
        value,
    }) => {
        const order = buildOrder(1n, 100n);
        const other = buildOrder(queryId, value);
        order.signatures[0] = Buffer.alloc(64, 1);
        other.signatures[0] = Buffer.alloc(64, 2);
        other.signatures[1] = Buffer.alloc(64, 3);
        const signatures = order.signatures;
        const otherSignatures = other.signatures;
        const before = order.toCell();
        const otherBefore = other.toCell();

        expect(() => order.unionSignatures(other)).toThrow(
            "different payloads",
        );
        expect(order.signatures).toBe(signatures);
        expect(other.signatures).toBe(otherSignatures);
        expect(order.toCell().equals(before)).toBe(true);
        expect(other.toCell().equals(otherBefore)).toBe(true);
    });
});
