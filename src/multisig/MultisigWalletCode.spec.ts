import { Cell } from "@ton/core";

it("decodes multisig code only when the first wallet is constructed", () => {
    const decode = jest.spyOn(Cell, "fromBase64");
    const codeHash =
        "5a55840263d27945feb55b53fa85afa4f9dd61ea573e1eeba1ecac9c96581881";
    const decodes = () =>
        decode.mock.results.filter(
            (result) =>
                result.type === "return" &&
                result.value.hash().toString("hex") === codeHash,
        ).length;
    try {
        const { MultisigWallet } =
            jest.requireActual<typeof import("../index")>("../index");
        expect(decodes()).toBe(0);

        const keys = [Buffer.alloc(32, 1), Buffer.alloc(32, 2)];
        const first = new MultisigWallet(keys, 0, 123, 2);
        expect(decodes()).toBe(1);
        expect(first.address.toRawString()).toBe(
            "0:725d2e279b1ff05663e1a48c8cacfd2e17a69e852fe2a5d2e7e329cf985baaf7",
        );

        const second = new MultisigWallet(keys, 0, 124, 2);
        expect(decodes()).toBe(1);
        expect(second.init.code).toBe(first.init.code);
    } finally {
        decode.mockRestore();
    }
});
