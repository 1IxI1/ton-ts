import {
    Address,
    beginCell,
    Cell,
    internal,
    OutAction,
    OutActionSendMsg,
    ReserveMode,
    SendMode,
    storeOutList,
} from "@ton/core";
import {
    loadOutListExtendedV5Beta,
    storeOutListExtendedV5Beta,
} from "./WalletV5BetaActions";
import { OutActionAddExtension, OutActionWalletV5 } from "./WalletV5OutActions";

const address = new Address(0, Buffer.alloc(32, 1));
const add: OutActionAddExtension = { type: "addExtension", address };
const messages: OutActionSendMsg[] = [
    {
        type: "sendMsg",
        mode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
        outMsg: internal({ to: address, value: 1n }),
    },
    {
        type: "sendMsg",
        mode: SendMode.PAY_GAS_SEPARATELY,
        outMsg: internal({ to: address, value: 2n }),
    },
];

function encode(actions: OutActionWalletV5[]) {
    return beginCell().store(storeOutListExtendedV5Beta(actions)).endCell();
}

function outList(actions: OutAction[]) {
    return beginCell()
        .storeBit(0)
        .storeRef(beginCell().store(storeOutList(actions)))
        .endCell();
}

function prependExtension(tail: Cell) {
    return beginCell()
        .storeBit(1)
        .storeUint(0x1c40db9f, 32)
        .storeAddress(address)
        .storeRef(tail)
        .endCell();
}

describe("Wallet V5Beta action lists", () => {
    it("keeps the reference to an empty OutList", () => {
        const cell = encode([]);
        expect(cell.toBoc()).toEqual(outList([]).toBoc());
        expect(loadOutListExtendedV5Beta(cell.beginParse())).toEqual([]);
    });

    it("preserves message order and modes with and without an extension", () => {
        const tail = outList(messages);
        expect(encode(messages).toBoc()).toEqual(tail.toBoc());
        const cell = encode([add, ...messages]);
        expect(cell.toBoc()).toEqual(prependExtension(tail).toBoc());
        expect(loadOutListExtendedV5Beta(cell.beginParse())).toMatchObject([
            { type: "addExtension", address: { hash: address.hash } },
            {
                type: "sendMsg",
                mode: 3,
                outMsg: { info: { value: { coins: 1n } } },
            },
            {
                type: "sendMsg",
                mode: 1,
                outMsg: { info: { value: { coins: 2n } } },
            },
        ]);
    });

    it("preserves the original encoding and order of 255 extensions", () => {
        const actions = Array.from(
            { length: 255 },
            (_, i): OutActionAddExtension => ({
                type: "addExtension",
                address: new Address(0, Buffer.alloc(32, i)),
            }),
        );
        const cell = encode(actions);
        expect(cell.hash().toString("hex")).toBe(
            "d47a891b28fb2374220b8155fe1e749970dc246c9f698fafe30de65eb333d5cc",
        );
        expect(loadOutListExtendedV5Beta(cell.beginParse())).toMatchObject(
            actions.map(({ type, address }) => ({
                type,
                address: { hash: address.hash },
            })),
        );
    });

    it("rejects extensions following a sendMsg", () => {
        expect(() => encode([...messages, add])).toThrow(
            "all extended actions",
        );
        expect(() => encode([add, ...messages, add])).toThrow(
            "all extended actions",
        );
    });

    it.each<OutAction>([
        {
            type: "reserve",
            mode: ReserveMode.THIS_AMOUNT,
            currency: { coins: 1n },
        },
        {
            type: "changeLibrary",
            mode: 1,
            libRef: { type: "ref", library: Cell.EMPTY },
        },
        { type: "setCode", newCode: Cell.EMPTY },
    ])("rejects $type between messages in a regular or mixed list", (action) => {
        const tail = outList([messages[0], action, messages[1]]);
        for (const cell of [tail, prependExtension(tail)]) {
            expect(() => loadOutListExtendedV5Beta(cell.beginParse())).toThrow(
                "only sendMsg actions are allowed",
            );
        }
    });
});
