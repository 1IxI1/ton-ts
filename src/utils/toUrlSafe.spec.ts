import { Address, beginCell, serializeTuple, TupleItem } from "@ton/core";
import { TonClient4 } from "../client/TonClient4";
import { toUrlSafe } from "./toUrlSafe";

describe("toUrlSafe", () => {
    it.each([
        0, 1, 3, 32, 65536,
    ])("matches unpadded Base64URL for %i bytes", (size) => {
        // Each full group encodes as "++//".
        const bytes = Buffer.alloc(size, Buffer.from([0xfb, 0xef, 0xff]));
        expect(toUrlSafe(bytes.toString("base64"))).toBe(
            bytes.toString("base64url"),
        );
    });

    it("removes all equals signs and preserves characters outside the Base64 alphabet", () => {
        expect(toUrlSafe("=a+/=b== -_λ\n")).toBe("a-_b -_λ\n");
    });

    it("encodes a short runMethod argument as a Base64URL path segment", async () => {
        const cell = beginCell().storeUint(0xfffbff, 24).endCell();
        const args: TupleItem[] = [{ type: "cell", cell }];
        const boc = serializeTuple(args).toBoc({ idx: false, crc32: false });
        const base64 = boc.toString("base64");
        expect(base64).toContain("+");
        expect(base64).toContain("/");
        expect(base64).toContain("=");
        const urlArg = boc.toString("base64url");
        expect(urlArg.length).toBeLessThan(500);

        let url: string | undefined;
        const intercepted = new Error("Request intercepted");
        const client = new TonClient4({
            endpoint: "https://example.invalid",
            httpAdapter: async (config) => {
                url = config.url;
                throw intercepted;
            },
        });
        const address = new Address(0, Buffer.alloc(32));
        await expect(
            client.runMethod(1, address, "get_mask", args),
        ).rejects.toBe(intercepted);
        expect(url?.split("/").pop()).toBe(urlArg);
    });
});
