import type { StorageUsed } from "@ton/core";
import type { TonClient4 } from "../client/TonClient4";
import { computeStorageFees } from "./fees";

describe("computeStorageFees", () => {
    const change = 1_700_000_000;
    const first = {
        utime_since: 0,
        bit_price_ps: 1n,
        cell_price_ps: 500n,
        mc_bit_price_ps: 1000n,
        mc_cell_price_ps: 500000n,
    };
    const second = {
        ...first,
        utime_since: change,
        cell_price_ps: 1000n,
        mc_cell_price_ps: 1000000n,
    };
    const params = {
        storagePrices: [first, second],
        storageStat: { cells: 1, bits: 100, publicCells: 0 },
        special: false,
        masterchain: false,
    };

    it("charges only the unpaid seconds after a price change", () => {
        const lastPaid = change + 65536;
        const now = lastPaid + 10;
        expect(computeStorageFees({ ...params, lastPaid, now })).toBe(1n);
    });

    it("uses the new price from the exact change time", () => {
        const lastPaid = change;
        const now = change + 65536;
        expect(computeStorageFees({ ...params, lastPaid, now })).toBe(1100n);
    });

    it("rounds the sum of both periods once on each chain", () => {
        const interval = { lastPaid: change - 65537, now: change + 65537 };
        // Each period contributes its full price plus a fraction for one extra second.
        expect(computeStorageFees({ ...params, ...interval })).toBe(1701n);
        expect(
            computeStorageFees({ ...params, ...interval, masterchain: true }),
        ).toBe(1700026n);
    });

    it("excludes time before the first price and ignores future prices", () => {
        const storagePrices = [
            second,
            { ...first, utime_since: change + 70000 },
        ];
        const lastPaid = change - 1;
        const now = change + 65536;
        expect(
            computeStorageFees({ ...params, storagePrices, lastPaid, now }),
        ).toBe(1100n);
    });

    it("charges nothing when lastPaid is zero", () => {
        expect(
            computeStorageFees({ ...params, lastPaid: 0, now: change }),
        ).toBe(0n);
    });

    it("accepts TonClient4 and @ton/core usage without publicCells", () => {
        type Account = Awaited<
            ReturnType<TonClient4["getAccount" | "getAccountLite"]>
        >["account"];
        const used: NonNullable<Account["storageStat"]>["used"] = {
            cells: 1,
            bits: 100,
        };
        const core: StorageUsed = { cells: 1n, bits: 100n };
        const interval = { ...params, lastPaid: 1, now: 65537 };
        expect(computeStorageFees({ ...interval, storageStat: used })).toBe(
            600n,
        );
        expect(computeStorageFees({ ...interval, storageStat: core })).toBe(
            600n,
        );
    });
});
