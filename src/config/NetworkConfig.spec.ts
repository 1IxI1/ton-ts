import { beginCell, Dictionary } from "@ton/core";
import {
    configParse12,
    configParse29,
    configParseBlockLimits,
} from "./ConfigParser";

function consensusConfig(tag: number, header: number) {
    const cell = beginCell()
        .storeUint(tag, 8)
        .storeUint(header, 8)
        .storeUint(3, 8); // round_candidates
    for (const value of [100, 200, 4, 5, 6, 1024, 2048]) {
        cell.storeUint(value, 32);
    }
    if (tag >= 0xd8) {
        cell.storeUint(0x1234, 16);
    }
    if (tag === 0xd9) {
        cell.storeUint(0x87654321, 32);
    }
    return cell.endCell().beginParse();
}

describe("Network configuration", () => {
    it.each([
        [0x00, false, false],
        [0x01, false, true],
        [0x02, true, false],
        [0x03, true, true],
    ] as const)("decodes both consensus v4 switches for header %i", (header, useQuic, newCatchainIds) => {
        const slice = consensusConfig(0xd9, header);
        expect(configParse29(slice)).toMatchObject({
            flags: 0,
            useQuic,
            newCatchainIds,
            roundCandidates: 3,
            protoVersion: 0x1234,
            catchainMaxBlocksCoeff: 0x87654321,
        });
        slice.endParse();
    });

    it.each([0xd7, 0xd8])("keeps all seven flag bits for tag %i", (tag) => {
        // Set the low reserved bit to distinguish it from v4's QUIC bit.
        const slice = consensusConfig(tag, 0x02);
        const config = configParse29(slice);
        expect(config).toMatchObject({ flags: 1, newCatchainIds: false });
        expect(config).not.toHaveProperty("useQuic");
        slice.endParse();
    });

    it("indexes workchain descriptors by signed 32-bit IDs", () => {
        function descriptor(version: number) {
            return beginCell()
                .storeUint(0xa6, 8)
                .storeUint(0, 32) // enabled_since
                .storeUint(0, 24) // split depths
                .storeUint(0xe000, 16) // basic, active, accept_msgs, flags
                .storeBuffer(Buffer.alloc(64)) // zerostate hashes
                .storeUint(version, 32)
                .storeUint(1, 4) // wfmt_basic
                .storeInt(-1, 32)
                .storeUint(0, 64)
                .endCell().bits;
        }

        const base = descriptor(1);
        const dict = Dictionary.empty(
            Dictionary.Keys.Uint(32),
            Dictionary.Values.BitString(base.length),
        );
        dict.set(0, base);
        dict.set(0xfffffffe, descriptor(2));
        const slice = beginCell().storeDict(dict).endCell().beginParse();
        const workchains = configParse12(slice);
        expect(new Set(workchains.keys())).toEqual(new Set([0, -2]));
        expect(workchains.get(0)?.version).toBe(1);
        expect(workchains.get(-2)?.version).toBe(2);
        slice.endParse();
    });

    it("reads collated data and imported queue limits in block_limits_v2", () => {
        const cell = beginCell().storeUint(0x5e, 8);
        for (const underload of [10, 20, 30, 40]) {
            cell.storeUint(0xc3, 8)
                .storeUint(underload, 32)
                .storeUint(underload + 1, 32)
                .storeUint(underload + 2, 32);
        }
        const slice = cell
            .storeUint(0xd3, 8)
            .storeUint(0x80000000, 32)
            .storeUint(512, 32)
            .endCell()
            .beginParse();
        expect(configParseBlockLimits(slice)).toEqual({
            bytes: { underload: 10, softLimit: 11, hardLimit: 12 },
            gas: { underload: 20, softLimit: 21, hardLimit: 22 },
            ltDelta: { underload: 30, softLimit: 31, hardLimit: 32 },
            collatedData: { underload: 40, softLimit: 41, hardLimit: 42 },
            importedMsgQueue: { maxBytes: 0x80000000, maxMsgs: 512 },
        });
        slice.endParse();
    });
});
