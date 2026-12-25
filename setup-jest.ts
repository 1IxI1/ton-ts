import { isAxiosError } from "axios";

const wrapFlat =
    (original: jest.It) =>
    (...args: Parameters<jest.It>) => {
        const clbk = args[1];
        // Jest uses the callback's arity to decide whether to pass done.
        if (typeof clbk !== "function" || clbk.length > 0) {
            return original(...args);
        }

        args[1] = function (this: unknown, ...args: unknown[]) {
            const res = Reflect.apply(clbk, this, args);
            if (res instanceof Promise) {
                return res.catch((err) => {
                    // axios errors contains node (request + response)
                    // each of them is reqursive as hell
                    // so we need to strip them
                    if (isAxiosError(err)) {
                        err.request = null;
                        err.response = undefined;
                        throw err;
                    } else throw err;
                });
            }

            return res;
        };

        return original(...args);
    };

const recursiveKeys = ["only", "failing", "skip", "concurrent"] as const;
const wrapped = new WeakMap<jest.It, jest.It>();
const wrap = (original: jest.It): jest.It => {
    // Jest shares functions between aliases such as test.skip and test.concurrent.skip.
    const existing = wrapped.get(original);
    if (existing) {
        return existing;
    }

    const modified = Object.assign(wrapFlat(original), original);
    wrapped.set(original, modified);

    for (const key of recursiveKeys) {
        if (key in original) {
            modified[key] = wrap(original[key]);
        }
    }

    return modified;
};
globalThis.test = wrap(test);
globalThis.it = wrap(it);
