import {
    Address,
    Cell,
    ContractProvider,
    internal,
    OutActionSendMsg,
    SendMode,
} from "@ton/core";
import { WalletContractV5Beta } from "./WalletContractV5Beta";
import { WalletContractV5R1 } from "./WalletContractV5R1";

const publicKey = Buffer.alloc(32);
const extensionAddress = new Address(0, Buffer.alloc(32, 1));
const messages = [
    internal({
        to: extensionAddress,
        value: 123n,
        extracurrency: { 7: 42n },
        bounce: false,
        body: "first",
    }),
    internal({ to: new Address(0, Buffer.alloc(32, 2)), value: 456n }),
];
const sendMode = SendMode.PAY_GAS_SEPARATELY;
const actions = messages.map<OutActionSendMsg>((outMsg) => ({
    type: "sendMsg",
    mode: sendMode,
    outMsg,
}));

type RequestBuilder = Pick<
    WalletContractV5R1,
    | "createTransfer"
    | "createRequest"
    | "createAddExtension"
    | "createRemoveExtension"
    | "sendTransfer"
>;

describe.each<{ name: string; wallet: RequestBuilder }>([
    { name: "V5R1", wallet: WalletContractV5R1.create({ publicKey }) },
    { name: "V5Beta", wallet: WalletContractV5Beta.create({ publicKey }) },
])("Wallet $name requests", ({ wallet }) => {
    const signed = {
        seqno: 17,
        timeout: 1900000000,
        signer: async () => Buffer.alloc(64, 3),
    };
    const extension = {
        authType: "extension" as const,
        seqno: 1,
        queryId: 0x123456789abcdef0n,
    };
    const reused = { ...extension, actions: [] };

    it("keeps all transfer messages when reusing request arguments", () => {
        const body = wallet.createTransfer({ ...reused, messages, sendMode });
        const expected = wallet.createRequest({ ...extension, actions });
        expect(body.equals(expected)).toBe(true);
    });

    it("keeps the add action when reusing request arguments", () => {
        const body = wallet.createAddExtension({ ...reused, extensionAddress });
        const expected = wallet.createRequest({
            ...extension,
            actions: [{ type: "addExtension", address: extensionAddress }],
        });
        expect(body.equals(expected)).toBe(true);
    });

    it("keeps the remove action when reusing request arguments", () => {
        const body = wallet.createRemoveExtension({
            ...reused,
            extensionAddress,
        });
        const expected = wallet.createRequest({
            ...extension,
            actions: [{ type: "removeExtension", address: extensionAddress }],
        });
        expect(body.equals(expected)).toBe(true);
    });

    it("omits seqno and timeout from extension requests", () => {
        const body = wallet.createRequest({ ...extension, actions });
        const other = wallet.createRequest({
            ...extension,
            seqno: 42,
            timeout: 1234,
            actions,
        });
        expect(body.equals(other)).toBe(true);
        const slice = body.beginParse();
        expect(slice.loadUint(32)).toBe(0x6578746e);
        if (wallet instanceof WalletContractV5R1) {
            expect(slice.loadUintBig(64)).toBe(extension.queryId);
        }
    });

    it("submits one external transfer with the requested arguments", async () => {
        const external = jest.fn<Promise<void>, [Cell]>();
        const provider: ContractProvider = {
            external,
            internal: jest.fn(),
            getState: jest.fn(),
            get: jest.fn(),
            open: jest.fn(),
            getTransactions: jest.fn(),
        };
        await wallet.sendTransfer(provider, { ...signed, messages, sendMode });
        expect(external).toHaveBeenCalledTimes(1);
        expect(provider.internal).not.toHaveBeenCalled();
        const body = external.mock.calls[0][0];
        const expected = await wallet.createRequest({
            ...signed,
            authType: "external",
            actions,
        });
        expect(body.beginParse().loadUint(32)).toBe(0x7369676e);
        expect(body.equals(expected)).toBe(true);
    });

    it("builds a signed internal transfer for delivery by another contract", async () => {
        const args = { ...signed, authType: "internal" as const };
        const body = await wallet.createTransfer({
            ...args,
            messages,
            sendMode,
        });
        const expected = await wallet.createRequest({ ...args, actions });
        expect(body.beginParse().loadUint(32)).toBe(0x73696e74);
        expect(body.equals(expected)).toBe(true);
    });
});
