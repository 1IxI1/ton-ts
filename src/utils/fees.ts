import { Cell, loadCommonMessageInfoRelaxed } from "@ton/core";
import { MsgPrices, StoragePrices } from "../config/ConfigParser";

//
// Source: https://github.com/ton-foundation/ton/blob/ae5c0720143e231c32c3d2034cfe4e533a16d969/crypto/block/transaction.cpp#L425
//

export function computeStorageFees(data: {
    now: number;
    lastPaid: number;
    storagePrices: StoragePrices[];
    storageStat: { cells: number; bits: number; publicCells: number };
    special: boolean;
    masterchain: boolean;
}) {
    const { lastPaid, now, storagePrices, storageStat, special, masterchain } =
        data;
    if (
        now <= lastPaid ||
        storagePrices.length === 0 ||
        now < storagePrices[0].utime_since ||
        special
    ) {
        return BigInt(0);
    }
    let upto = Math.max(lastPaid, storagePrices[0].utime_since);
    let total = BigInt(0);
    for (let i = 0; i < storagePrices.length && upto < now; i++) {
        let valid_until =
            i < storagePrices.length - 1
                ? Math.min(now, storagePrices[i + 1].utime_since)
                : now;
        let payment = BigInt(0);
        if (upto < valid_until) {
            let delta = valid_until - upto;
            payment +=
                BigInt(storageStat.cells) *
                (masterchain
                    ? storagePrices[i].mc_cell_price_ps
                    : storagePrices[i].cell_price_ps);
            payment +=
                BigInt(storageStat.bits) *
                (masterchain
                    ? storagePrices[i].mc_bit_price_ps
                    : storagePrices[i].bit_price_ps);
            payment = payment * BigInt(delta);
        }
        upto = valid_until;
        total += payment;
    }

    return shr16ceil(total);
}

//
// Source: https://github.com/ton-foundation/ton/blob/ae5c0720143e231c32c3d2034cfe4e533a16d969/crypto/block/transaction.cpp#L1218
//

export function computeFwdFees(
    msgPrices: MsgPrices,
    cells: bigint,
    bits: bigint,
) {
    return (
        msgPrices.lumpPrice +
        shr16ceil(msgPrices.bitPrice * bits + msgPrices.cellPrice * cells)
    );
}

//
// Source: https://github.com/ton-foundation/ton/blob/ae5c0720143e231c32c3d2034cfe4e533a16d969/crypto/block/transaction.cpp#L761
//

export function computeGasPrices(
    gasUsed: bigint,
    prices: { flatLimit: bigint; flatPrice: bigint; price: bigint },
) {
    if (gasUsed <= prices.flatLimit) {
        return prices.flatPrice;
    } else {
        //  td::rshift(gas_price256 * (gas_used - cfg.flat_gas_limit), 16, 1) + cfg.flat_gas_price
        return (
            prices.flatPrice +
            ((prices.price * (gasUsed - prices.flatLimit)) >> 16n)
        );
    }
}

//
// Source: https://github.com/ton-foundation/ton/blob/ae5c0720143e231c32c3d2034cfe4e533a16d969/crypto/block/transaction.cpp#L530
//

export function computeExternalMessageFees(msgPrices: MsgPrices, cell: Cell) {
    return computeReferencedFees(msgPrices, cell);
}

/**
 * Prices the supplied message layout. Filling in the sender, value or fees
 * during the action phase can move inline StateInit or body data into refs.
 */
export function computeMessageForwardFees(msgPrices: MsgPrices, cell: Cell) {
    const slice = cell.beginParse();
    const info = loadCommonMessageInfoRelaxed(slice);
    // Since global version 10 the extra currency dictionary in the header
    // is excluded. The remaining refs preserve the original init/body layout.
    const fees = computeReferencedFees(msgPrices, cell, slice.offsetRefs);
    if (info.type === "external-out") {
        return { fees, remaining: 0n };
    }

    const actionFee = (fees * BigInt(msgPrices.firstFrac)) >> 16n;
    return { fees: actionFee, remaining: fees - actionFee };
}

function computeReferencedFees(
    msgPrices: MsgPrices,
    cell: Cell,
    offsetRefs = 0,
) {
    // The lump price covers the message root, including all inline bits.
    if (cell.refs.length === offsetRefs) {
        return msgPrices.lumpPrice;
    }

    const pending = cell.refs.slice(offsetRefs);
    const seen = new Set<string>();
    let bits = 0;
    while (pending.length > 0) {
        const ref = pending.pop()!;
        const hash = ref.hash().toString("hex");
        if (seen.has(hash)) {
            continue;
        }
        seen.add(hash);
        bits += ref.bits.length;
        pending.push(...ref.refs);
    }
    return computeFwdFees(msgPrices, BigInt(seen.size), BigInt(bits));
}

function shr16ceil(src: bigint) {
    let rem = src % 65536n;
    let res = src >> 16n;
    if (rem !== 0n) {
        res += 1n;
    }
    return res;
}
