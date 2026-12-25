/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

export function exponentialBackoffDelay(
    currentFailureCount: number,
    minDelay: number,
    maxDelay: number,
    maxFailureCount: number,
) {
    let maxDelayRet =
        minDelay +
        ((maxDelay - minDelay) / maxFailureCount) *
            Math.min(currentFailureCount, maxFailureCount);
    return Math.round(Math.random() * maxDelayRet);
}

export async function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export function delayBreakable(ms: number) {
    let finish: (() => void) | undefined;
    const resolver = () => {
        finish?.();
        finish = undefined;
    };
    const promise = new Promise((resolve) => {
        const timer = setTimeout(resolver, ms);
        finish = () => {
            clearTimeout(timer);
            resolve(undefined);
        };
    });
    return { promise, resolver };
}

const promise = new Promise(() => {});

export function forever() {
    return promise;
}

export async function backoff<T>(
    callback: () => Promise<T>,
    log: boolean,
): Promise<T> {
    let currentFailureCount = 0;
    const minDelay = 500;
    const maxDelay = 15000;
    const maxFailureCount = 50;
    while (true) {
        try {
            return await callback();
        } catch (e) {
            if (currentFailureCount > 3) {
                if (log) {
                    console.warn(e);
                }
            }
            if (currentFailureCount < maxFailureCount) {
                currentFailureCount++;
            }

            let waitForRequest = exponentialBackoffDelay(
                currentFailureCount,
                minDelay,
                maxDelay,
                maxFailureCount,
            );
            await delay(waitForRequest);
        }
    }
}
