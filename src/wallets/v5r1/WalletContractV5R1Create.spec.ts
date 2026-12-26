import { loadWalletIdV5R1, WalletContractV5R1 } from "../WalletContractV5R1";

describe("WalletContractV5R1.create with a decoded wallet ID", () => {
    const publicKey = Buffer.alloc(32);

    it("uses the client context's workchain even with a conflicting argument", () => {
        const walletId = loadWalletIdV5R1(8388369n, -239);
        const wallet = WalletContractV5R1.create({ publicKey, walletId });
        expect(wallet.address.toRawString()).toBe(
            "-1:40af2094ba40a2783a1f212761444e342c263efe0638557b66b275f9c45b0e5c",
        );

        const conflicting = WalletContractV5R1.create({
            publicKey,
            walletId,
            workchain: 0,
        });
        expect(conflicting.address.equals(wallet.address)).toBe(true);
    });

    it("uses the supplied workchain for custom context zero", () => {
        const wallet = WalletContractV5R1.create({
            publicKey,
            walletId: loadWalletIdV5R1(-239n, -239),
            workchain: -1,
        });
        expect(wallet.address.toRawString()).toBe(
            "-1:bece1f6b548546cec7efb343281d07de6d8e7b5e10b613c8f52fcc0986dd9dbc",
        );

        const partial = WalletContractV5R1.create({
            publicKey,
            walletId: { context: 0 },
            workchain: -1,
        });
        expect(partial.address.equals(wallet.address)).toBe(true);
    });
});
