import { Address, beginCell, Cell, internal, SendMode } from "@ton/core";
import {
    loadOutListExtendedV5R1,
    storeOutListExtendedV5R1,
} from "./WalletV5R1Actions";

describe("Wallet V5R1 action list", () => {
    it("leaves a reference after an empty request unread", () => {
        const slice = beginCell()
            .storeUint(0, 2)
            .storeRef(Cell.EMPTY)
            .endCell()
            .beginParse();

        expect(loadOutListExtendedV5R1(slice)).toEqual([]);
        expect(slice.loadRef()).toBe(Cell.EMPTY);
        slice.endParse();
    });

    it("ignores an action-like reference after a sendMsg-only request", () => {
        const request = storeOutListExtendedV5R1([
            {
                type: "sendMsg",
                mode: SendMode.NONE,
                outMsg: internal({
                    to: new Address(0, Buffer.alloc(32, 1)),
                    value: 1n,
                }),
            },
        ]);
        const next = beginCell().storeUint(0x04, 8).storeBit(true).endCell();
        const slice = beginCell()
            .store(request)
            .storeRef(next)
            .endCell()
            .beginParse();

        const actions = loadOutListExtendedV5R1(slice);
        expect(actions.map((action) => action.type)).toEqual(["sendMsg"]);
        expect(slice.loadRef()).toBe(next);
        slice.endParse();
    });

    it.each([1, 64])("preserves cell layout and order (n=%i)", (count) => {
        const actions = Array.from({ length: count }, (_, i) => ({
            type: "addExtension" as const,
            address: new Address(0, Buffer.alloc(32, i + 1)),
        }));
        let slice = beginCell()
            .store(storeOutListExtendedV5R1(actions))
            .endCell()
            .beginParse();

        expect(slice.loadUint(2)).toBe(0b01);
        for (const [i, action] of actions.entries()) {
            if (i > 0) {
                const next = slice.loadRef();
                slice.endParse();
                slice = next.beginParse();
            }
            expect(slice.loadUint(8)).toBe(0x02);
            expect(slice.loadAddress().equals(action.address)).toBe(true);
        }
        slice.endParse();
    });
});
