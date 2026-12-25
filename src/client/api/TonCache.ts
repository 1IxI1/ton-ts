/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface TonCache {
    set(namespace: string, key: string, value: string | null): Promise<void>;
    get(namespace: string, key: string): Promise<string | null>;
}

const MAX_CACHE_ENTRIES = 128;

export class InMemoryCache implements TonCache {
    private readonly cache = new Map<string, string>();

    set = async (namespace: string, key: string, value: string | null) => {
        const cacheKey = namespace + "$$" + key;
        this.cache.delete(cacheKey);
        if (value !== null) {
            this.cache.set(cacheKey, value);
            if (this.cache.size > MAX_CACHE_ENTRIES) {
                this.cache.delete(this.cache.keys().next().value!);
            }
        }
    };

    get = async (namespace: string, key: string) => {
        const cacheKey = namespace + "$$" + key;
        const value = this.cache.get(cacheKey);
        if (value !== undefined) {
            // Map iterates in insertion order, so move hits to the end.
            this.cache.delete(cacheKey);
            this.cache.set(cacheKey, value);
        }
        return value ?? null;
    };
}
