import { Cell, SendMode } from "@ton/core";
import { WalletContractV3R2 } from "../v3/r2";
import { WalletContractV4 } from "../v4/WalletContractV4";
import { WalletContractV5Beta } from "../v5beta/WalletContractV5Beta";
import { WalletContractV5R1 } from "../v5r1/WalletContractV5R1";
import { SendArgsSignable } from "./singer";

describe("Wallet transfer signature size", () => {
    const config = { workchain: 0, publicKey: Buffer.alloc(32) };
    const v3 = WalletContractV3R2.create(config);
    const v4 = WalletContractV4.create(config);
    const v5beta = WalletContractV5Beta.create(config);
    const v5r1 = WalletContractV5R1.create(config);
    const transfer = {
        seqno: 1,
        timeout: 1_800_000_000,
        sendMode: SendMode.PAY_GAS_SEPARATELY,
        messages: [],
    };
    type Args = typeof transfer & SendArgsSignable;

    const layouts = [
        ["V3", "front", (args: Args) => v3.createTransfer(args)],
        ["V4", "front", (args: Args) => v4.createTransfer(args)],
        ["V5 Beta", "tail", (args: Args) => v5beta.createTransfer(args)],
        ["V5R1", "tail", (args: Args) => v5r1.createTransfer(args)],
    ] as const;

    for (const [version, position, create] of layouts) {
        it.each([
            0, 63, 65,
        ])(`${version} rejects a %i-byte response`, async (size) => {
            const signer = async () => Buffer.alloc(size);
            await expect(create({ ...transfer, signer })).rejects.toThrow(
                /Buffer length/,
            );
        });

        it(`${version} stores exactly 512 bits at the ${position}`, async () => {
            const response = Buffer.alloc(64, 0xa5);
            const signer = jest.fn(async (_payload: Cell) => response);
            const body = await create({ ...transfer, signer });
            const [payload] = signer.mock.calls[0];
            const slice = body.beginParse();
            expect(slice.remainingBits).toBe(payload.bits.length + 512);
            if (position === "tail") {
                slice.skip(payload.bits.length);
            }
            expect(slice.loadBuffer(64)).toEqual(response);
        });
    }
});
