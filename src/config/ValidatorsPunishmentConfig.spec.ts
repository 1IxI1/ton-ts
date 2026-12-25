/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { beginCell } from "@ton/core";
import { configParse40 } from "./ConfigParser";

describe("configParse40", () => {
    it.each([
        0n,
        0x01000000n,
        0x40000000n,
        0xffffffffn,
    ])("reads proportional fine %s as uint32 and preserves field alignment", (fine) => {
        const slice = beginCell()
            .storeUint(0x01, 8)
            .storeCoins(101_000_000_000n)
            .storeUint(fine, 32)
            .storeUint(256, 16)
            .storeUint(512, 16)
            .storeUint(60, 16)
            .storeUint(3600, 16)
            .storeUint(1024, 16)
            .storeUint(768, 16)
            .storeUint(1200, 16)
            .storeUint(384, 16)
            .storeUint(320, 16)
            .endCell()
            .beginParse();

        expect(configParse40(slice)).toEqual({
            defaultFlatFine: 101_000_000_000n,
            defaultProportionaFine: fine,
            severityFlatMult: 256,
            severityProportionalMult: 512,
            unfunishableInterval: 60,
            longInterval: 3600,
            longFlatMult: 1024,
            longProportionalMult: 768,
            mediumInterval: 1200,
            mediumFlatMult: 384,
            mediumProportionalMult: 320,
        });
        slice.endParse();
    });
});
