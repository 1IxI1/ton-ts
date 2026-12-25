import {
    beginCell,
    Builder,
    loadOutList,
    OutActionSendMsg,
    Slice,
    storeOutList,
} from "@ton/core";
import {
    isOutActionBasic,
    isOutActionExtended,
    OutActionAddExtension,
    OutActionExtended,
    OutActionRemoveExtension,
    OutActionSetIsPublicKeyEnabled,
} from "./WalletV5OutActions";

const outActionSetIsPublicKeyEnabledTag = 0x20cbb95a;
function storeOutActionSetIsPublicKeyEnabled(
    action: OutActionSetIsPublicKeyEnabled,
) {
    return (builder: Builder) => {
        builder
            .storeUint(outActionSetIsPublicKeyEnabledTag, 32)
            .storeUint(action.isEnabled ? 1 : 0, 1);
    };
}

const outActionAddExtensionTag = 0x1c40db9f;
function storeOutActionAddExtension(action: OutActionAddExtension) {
    return (builder: Builder) => {
        builder
            .storeUint(outActionAddExtensionTag, 32)
            .storeAddress(action.address);
    };
}

const outActionRemoveExtensionTag = 0x5eaef4a4;
function storeOutActionRemoveExtension(action: OutActionRemoveExtension) {
    return (builder: Builder) => {
        builder
            .storeUint(outActionRemoveExtensionTag, 32)
            .storeAddress(action.address);
    };
}

export function storeOutActionExtendedV5Beta(action: OutActionExtended) {
    switch (action.type) {
        case "setIsPublicKeyEnabled":
            return storeOutActionSetIsPublicKeyEnabled(action);
        case "addExtension":
            return storeOutActionAddExtension(action);
        case "removeExtension":
            return storeOutActionRemoveExtension(action);
        default:
            throw new Error(
                "Unknown action type" + (action as OutActionExtended)?.type,
            );
    }
}

export function loadOutActionV5BetaExtended(slice: Slice): OutActionExtended {
    const tag = slice.loadUint(32);

    switch (tag) {
        case outActionSetIsPublicKeyEnabledTag:
            return {
                type: "setIsPublicKeyEnabled",
                isEnabled: !!slice.loadUint(1),
            };
        case outActionAddExtensionTag:
            return {
                type: "addExtension",
                address: slice.loadAddress(),
            };
        case outActionRemoveExtensionTag:
            return {
                type: "removeExtension",
                address: slice.loadAddress(),
            };
        default:
            throw new Error(
                `Unknown extended out action tag 0x${tag.toString(16)}`,
            );
    }
}

export function storeOutListExtendedV5Beta(
    actions: (OutActionExtended | OutActionSendMsg)[],
) {
    const extended: OutActionExtended[] = [];
    for (const action of actions) {
        if (!isOutActionExtended(action)) {
            break;
        }
        extended.push(action);
    }
    const messages = extended.length ? actions.slice(extended.length) : actions;
    if (!messages.every(isOutActionBasic)) {
        throw new Error(
            "Can't serialize actions list: all extended actions must be placed before out actions",
        );
    }

    return (builder: Builder) => {
        // Build from the OutList up, writing only the head inline.
        let tail = (extended.length === 0 ? builder : beginCell())
            .storeUint(0, 1)
            .storeRef(beginCell().store(storeOutList(messages)));
        for (let i = extended.length - 1; i >= 0; i--) {
            tail = (i === 0 ? builder : beginCell())
                .storeUint(1, 1)
                .store(storeOutActionExtendedV5Beta(extended[i]))
                .storeRef(tail);
        }
    };
}

export function loadOutListExtendedV5Beta(
    slice: Slice,
): (OutActionExtended | OutActionSendMsg)[] {
    const actions: (OutActionExtended | OutActionSendMsg)[] = [];

    while (slice.loadUint(1)) {
        const action = loadOutActionV5BetaExtended(slice);
        actions.push(action);

        slice = slice.loadRef().beginParse();
    }

    for (const action of loadOutList(slice.loadRef().beginParse())) {
        if (action.type !== "sendMsg") {
            throw new Error(
                "Can't deserialize actions list: only sendMsg actions are allowed for wallet v5",
            );
        }
        actions.push(action);
    }

    return actions;
}
