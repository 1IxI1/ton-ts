import { Cell, SendMode } from "@ton/core";
import { WalletContractV2R2 } from "../v2/r2";
import { WalletContractV3R2 } from "../v3/r2";
import { WalletContractV4 } from "../v4/WalletContractV4";
import { WalletContractV5Beta } from "../v5beta/WalletContractV5Beta";
import { WalletContractV5R1 } from "../v5r1/WalletContractV5R1";

describe("Wallet transfer valid_until", () => {
    const config = { workchain: 0, publicKey: Buffer.alloc(32) };
    const v2 = WalletContractV2R2.create(config);
    const v3 = WalletContractV3R2.create(config);
    const v4 = WalletContractV4.create(config);
    const v5beta = WalletContractV5Beta.create(config);
    const v5r1 = WalletContractV5R1.create(config);
    const transfer = {
        secretKey: Buffer.alloc(64),
        sendMode: SendMode.PAY_GAS_SEPARATELY,
        messages: [],
    };

    beforeAll(() => {
        jest.spyOn(Date, "now").mockReturnValue(1_700_000_000_999);
    });

    afterAll(() => {
        jest.restoreAllMocks();
    });

    for (const seqno of [0, 1]) {
        it.each([
            [0, 0],
            [1_800_000_000, 1_800_000_000],
            [undefined, 1_700_000_060],
            [null, 1_700_000_060],
        ])(`packs timeout %s with seqno ${seqno}`, (timeout, expected) => {
            const args = { ...transfer, seqno, timeout };
            const body = v2.createTransfer(args).beginParse().skip(512);
            expect(body.loadUint(32)).toBe(seqno);
            expect(body.loadUint(32)).toBe(expected);

            function checkHeader(cell: Cell, prefixBits: number) {
                const slice = cell.beginParse().skip(prefixBits);
                expect(slice.loadUint(32)).toBe(expected);
                expect(slice.loadUint(32)).toBe(seqno);
            }

            // V3/V4 start with a signature, V5 with an opcode, then wallet ID.
            checkHeader(v3.createTransfer(args), 512 + 32);
            checkHeader(v4.createTransfer(args), 512 + 32);
            checkHeader(v5beta.createTransfer(args), 32 + 80);
            checkHeader(v5r1.createTransfer(args), 32 + 32);
        });
    }

    it("rejects NaN instead of using the default timeout", () => {
        const args = { ...transfer, seqno: 1, timeout: NaN };
        expect(() => v2.createTransfer(args)).toThrow();
        expect(() => v3.createTransfer(args)).toThrow();
        expect(() => v4.createTransfer(args)).toThrow();
        expect(() => v5beta.createTransfer(args)).toThrow();
        expect(() => v5r1.createTransfer(args)).toThrow();
    });
});
