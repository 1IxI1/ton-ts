import { Cell, internal } from "@ton/core";
import { testAddress } from "../utils/testUtils";
import { MultisigOrder } from "./MultisigOrder";
import { MultisigOrderBuilder } from "./MultisigOrderBuilder";

function buildOrder(messageCount: number) {
    const builder = new MultisigOrderBuilder(123);
    for (let i = 0; i < messageCount; i++) {
        builder.addMessage(
            internal({ to: testAddress("recipient"), value: BigInt(i + 1) }),
            3,
        );
    }
    return builder.build();
}

describe("MultisigOrder serialization", () => {
    it.each([0, 1, 2])("round-trips an order with %i signatures", (count) => {
        const order = buildOrder(3);
        for (let i = 0; i < count; i++) {
            order.signatures[i] = Buffer.alloc(64, i + 1);
        }

        const inner = order.toCell();
        const restored = MultisigOrder.fromCell(Cell.fromBoc(inner.toBoc())[0]);
        expect(restored.payload.equals(order.payload)).toBe(true);
        expect(restored.signatures).toEqual(order.signatures);

        const wire = order.toCell(0).beginParse();
        expect(wire.loadUint(8)).toBe(0);
        expect(wire.asCell().equals(inner)).toBe(true);
    });

    it("allows four messages only with an empty signature list", () => {
        const order = buildOrder(4);
        expect(order.toCell(0).refs).toHaveLength(4);
        const restored = MultisigOrder.fromCell(order.toCell());
        expect(restored.payload.equals(order.payload)).toBe(true);

        order.signatures[1] = Buffer.alloc(64, 1);
        expect(() => order.toCell()).toThrow("at most 3 messages");
        expect(() => order.toCell(0)).toThrow("at most 3 messages");
    });
});
