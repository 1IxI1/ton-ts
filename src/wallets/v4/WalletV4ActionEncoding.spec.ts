import {
    Address,
    beginCell,
    Cell,
    internal,
    SendMode,
    storeMessageRelaxed,
} from "@ton/core";
import { randomTestKey } from "../../utils/testUtils";
import { WalletContractV4, WalletV4BasicSendArgs } from "./WalletContractV4";
import {
    loadExtendedAction,
    OutActionWalletV4,
    storeExtendedAction,
} from "./WalletContractV4Actions";

function encode(action: OutActionWalletV4) {
    return beginCell().store(storeExtendedAction(action)).endCell();
}

function decode(cell: Cell) {
    const slice = cell.beginParse();
    const action = loadExtendedAction(slice);
    slice.endParse();
    return action;
}

describe("Wallet V4 sendMsg encoding", () => {
    const recipients = [0xaa, 0xbb].map(
        (byte) => new Address(0, Buffer.alloc(32, byte)),
    );
    const messages = recipients.map((to) => internal({ to, value: 1000n }));
    const [first, second] = messages.map((message) =>
        beginCell().store(storeMessageRelaxed(message)).endCell(),
    );

    it("preserves each mode and its corresponding message reference", () => {
        const cell = beginCell()
            .storeUint(0x000103, 24)
            .storeRef(first)
            .storeRef(second)
            .endCell();
        const action = decode(cell);
        if (action.type !== "sendMsg") throw new Error("Expected sendMsg");
        expect(action.sendModes).toEqual([1, 3]);
        expect(action).not.toHaveProperty("sendMode");
        expect(action.messages.map((m) => m.info.dest?.toString())).toEqual(
            recipients.map((address) => address.toString()),
        );
        expect(encode(action).equals(cell)).toBe(true);
    });

    it("keeps repeated zero modes before and after a different mode", () => {
        const cell = beginCell()
            .storeUint(0x0000000100, 40)
            .storeRef(first)
            .storeRef(second)
            .storeRef(first)
            .storeRef(second)
            .endCell();
        const action = decode(cell);
        expect(action).toMatchObject({
            type: "sendMsg",
            sendModes: [0, 0, 1, 0],
        });
        expect(encode(action).equals(cell)).toBe(true);
    });

    it("keeps a single sendMode for a uniform group", () => {
        const sendMode = SendMode.PAY_GAS_SEPARATELY;
        const cell = beginCell()
            .storeUint(0x000101, 24)
            .storeRef(first)
            .storeRef(second)
            .endCell();
        expect(
            encode({ type: "sendMsg", messages, sendMode }).equals(cell),
        ).toBe(true);
        const action = decode(cell);
        expect(action).toMatchObject({ type: "sendMsg", sendMode });
        expect(action).not.toHaveProperty("sendModes");
        expect(encode(action).equals(cell)).toBe(true);
    });

    it.each([
        [1, 3],
        [1, 1],
    ])("preserves decoded modes [%i, %i] through the transfer API", async (a, b) => {
        const bytes = Buffer.from([0, a, b]);
        const action = decode(
            beginCell()
                .storeBuffer(bytes)
                .storeRef(first)
                .storeRef(second)
                .endCell(),
        );
        if (action.type !== "sendMsg") throw new Error("Expected sendMsg");

        const { publicKey, secretKey } = randomTestKey("v4-transfer-modes");
        const wallet = WalletContractV4.create({ workchain: 0, publicKey });
        const base = { seqno: 37, timeout: 0 };
        const signer = async () => Buffer.alloc(64);
        const args: WalletV4BasicSendArgs = { ...base, ...action };
        const request = await wallet.createRequest({ ...base, signer, action });
        const transfer = await wallet.createTransfer({ ...args, signer });

        const external = jest
            .fn<Promise<void>, [Cell]>()
            .mockResolvedValue(undefined);
        await wallet.sendTransfer(
            {
                external,
                getState: jest.fn(),
                get: jest.fn(),
                internal: jest.fn(),
                open: jest.fn(),
                getTransactions: jest.fn(),
            },
            {
                ...base,
                secretKey,
                messages: args.messages,
                sendMode: args.sendMode,
                sendModes: args.sendModes,
            },
        );
        expect(external).toHaveBeenCalledTimes(1);

        for (const body of [request, transfer, external.mock.calls[0][0]]) {
            // Skip the signature, wallet ID, expiration and seqno.
            const slice = body.beginParse().skip(512 + 3 * 32);
            expect(slice.loadBuffer(3)).toEqual(bytes);
            expect(slice.loadRef().equals(first)).toBe(true);
            expect(slice.loadRef().equals(second)).toBe(true);
            slice.endParse();
        }
    });

    it("requires exactly one send mode per message", () => {
        for (const sendModes of [[1], [1, 2, 0]]) {
            expect(() =>
                encode({ type: "sendMsg", messages, sendModes }),
            ).toThrow(/sendModes/);
        }
    });

    it("rejects conflicting shared and per-message modes", () => {
        expect(() =>
            encode({
                type: "sendMsg",
                messages,
                sendMode: SendMode.NONE,
                sendModes: [1, 2],
            }),
        ).toThrow(/sendMode/);
    });

    it("writes only the opcode for an empty group", () => {
        const cell = encode({
            type: "sendMsg",
            messages: [],
            sendMode: SendMode.PAY_GAS_SEPARATELY,
        });
        expect(cell.equals(beginCell().storeUint(0, 8).endCell())).toBe(true);
        expect(decode(cell)).toStrictEqual({
            type: "sendMsg",
            messages: [],
            sendMode: undefined,
        });
    });

    it.each([
        {},
        { sendMode: null },
    ])("writes a zero mode for one message with %j", (options) => {
        const cell = encode({
            type: "sendMsg",
            messages: [messages[0]],
            ...options,
        });
        const expected = beginCell().storeUint(0, 16).storeRef(first).endCell();
        expect(cell.equals(expected)).toBe(true);
        expect(decode(cell)).toMatchObject({
            type: "sendMsg",
            sendMode: SendMode.NONE,
        });
    });
});

describe("Wallet V4 plugin encoding", () => {
    const hash = Buffer.from("0123456789abcdef".repeat(4), "hex");
    const address = new Address(-1, hash);
    for (const [type, opcode] of [
        ["addPlugin", 0x02],
        ["removePlugin", 0x03],
    ] as const) {
        it.each([
            0n,
            0xffff_ffff_ffff_ffffn,
        ])(`${type} with query ID %s`, (queryId) => {
            const action = { type, address, forwardAmount: 0x1234n };
            const expected = beginCell()
                .storeUint(opcode, 8)
                .storeUint(0xff, 8)
                .storeBuffer(hash)
                .storeUint(0x21234, 20) // Coins: two bytes, then 0x1234
                .storeUint(queryId, 64)
                .endCell();

            expect(encode({ ...action, queryId }).equals(expected)).toBe(true);
            if (queryId === 0n)
                expect(encode(action).equals(expected)).toBe(true);
            expect(decode(expected)).toMatchObject({
                type,
                address: { workChain: -1, hash },
                forwardAmount: 0x1234n,
                queryId: queryId === 0n ? undefined : queryId,
            });
        });
    }
});
