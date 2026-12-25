import {
    Address,
    beginCell,
    Cell,
    external,
    internal,
    MessageRelaxed,
    storeMessage,
    storeMessageRelaxed,
} from "@ton/core";
import { computeExternalMessageFees, computeMessageForwardFees } from "./fees";

const prices = {
    lumpPrice: 1_000_000n,
    bitPrice: 65_536_000n,
    cellPrice: 6_553_600_000n,
    ihrPriceFactor: 0,
    firstFrac: 21845,
    nextFrac: 0,
};
const to = new Address(0, Buffer.alloc(32, 1));
const value = 1_400_000_000n;

function forward(message: MessageRelaxed, forceRef = false) {
    const cell = beginCell()
        .store(storeMessageRelaxed(message, { forceRef }))
        .endCell();
    return computeMessageForwardFees(prices, cell);
}

function total(message: MessageRelaxed, forceRef = false) {
    const { fees, remaining } = forward(message, forceRef);
    return fees + remaining;
}

describe("message fees", () => {
    it("charges for the body root only when stored by reference", () => {
        const body = beginCell().storeUint(42, 8).endCell();
        const message = internal({ to, value, body });
        expect(total(message)).toBe(1_000_000n);
        expect(total(message, true)).toBe(1_108_000n);
    });

    it("uses the supplied layout before and after the sender is filled in", () => {
        const message = internal({ to, value, body: "x".repeat(60) });
        const src = new Address(0, Buffer.alloc(32, 2));
        expect(total(message)).toBe(1_000_000n);
        // Adding src moves the 512-bit comment into its own cell.
        expect(total({ ...message, info: { ...message.info, src } })).toBe(
            1_612_000n,
        );
    });

    it("counts shared cells once across StateInit and body", () => {
        const code = beginCell().storeUint(1, 8).endCell();
        const data = beginCell().storeUint(2, 8).endCell();
        const body = beginCell().storeRef(code).endCell();
        const message = internal({ to, value, init: { code, data }, body });
        expect(total(message)).toBe(1_216_000n);
        // forceRef adds a 5-bit StateInit cell and a zero-bit body cell.
        expect(total(message, true)).toBe(1_421_000n);
    });

    it("excludes the extra currency dictionary from the header since version 10", () => {
        const body = beginCell().storeRef(Cell.EMPTY).endCell();
        const message = internal({ to, value, extracurrency: { 7: 1n }, body });
        expect(total(message)).toBe(1_100_000n);
    });

    it("deduplicates imported subtrees by content", () => {
        const subtree = () =>
            beginCell().storeUint(42, 8).storeRef(Cell.EMPTY).endCell();
        const shared = subtree();
        const body = beginCell()
            .storeRef(shared)
            .storeRef(shared)
            .storeRef(subtree())
            .endCell();
        const cell = beginCell()
            .store(storeMessage(external({ to, body })))
            .endCell();
        expect(computeExternalMessageFees(prices, cell)).toBe(1_208_000n);
    });

    it("splits the fee only for internal messages", () => {
        expect(forward(internal({ to, value }))).toEqual({
            fees: 333_328n,
            remaining: 666_672n,
        });
        const message: MessageRelaxed = {
            info: { type: "external-out", createdAt: 0, createdLt: 0n },
            body: Cell.EMPTY,
        };
        expect(forward(message)).toEqual({ fees: 1_000_000n, remaining: 0n });
    });
});
