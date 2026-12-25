import { Address } from "@ton/core";
import { HttpApi, HTTPTransaction } from "./HttpApi";

const address = new Address(0, Buffer.alloc(32));
const transactions: HTTPTransaction[] = [3, 2, 1].map((lt) => ({
    transaction_id: {
        lt: String(lt),
        hash: Buffer.alloc(32, lt).toString("base64"),
    },
    data: "",
    utime: lt,
    fee: "0",
    storage_fee: "0",
    other_fee: "0",
    out_msgs: [],
}));
const cursor = transactions[0].transaction_id;

function mockApi() {
    const requests: unknown[] = [];
    const api = new HttpApi("https://example.invalid", {
        adapter: async (config) => {
            const { params } = JSON.parse(config.data);
            requests.push(params);
            return {
                config,
                status: 200,
                statusText: "OK",
                headers: {},
                data: { ok: true, result: transactions.slice(0, params.limit) },
            };
        },
    });
    return { api, requests };
}

describe("HttpApi.getTransactions pagination", () => {
    it.each([
        false,
        true,
    ])("reuses inclusive options without forwarding inclusive (frozen: %s)", async (frozen) => {
        const { api, requests } = mockApi();
        const opts = {
            ...cursor,
            limit: 1,
            inclusive: true,
            archival: false,
            to_lt: "1",
        };
        if (frozen) {
            Object.freeze(opts);
        }

        const first = await api.getTransactions(address, opts);
        const second = await api.getTransactions(address, opts);

        expect(first).toEqual([transactions[0]]);
        expect(second).toEqual(first);
        const params = {
            address: address.toString(),
            lt: cursor.lt,
            hash: expect.any(String),
            limit: 1,
            archival: false,
            to_lt: "1",
        };
        expect(requests).toEqual([params, params]);
    });

    it("reads pagination options from class getters like ordinary fields", async () => {
        const { api, requests } = mockApi();
        const fields = { ...cursor, limit: 1, to_lt: "1", archival: false };
        class Page {
            get limit() {
                return fields.limit;
            }
            get lt() {
                return fields.lt;
            }
            get hash() {
                return fields.hash;
            }
            get to_lt() {
                return fields.to_lt;
            }
            get archival() {
                return fields.archival;
            }
        }

        const expected = await api.getTransactions(address, fields);
        const actual = await api.getTransactions(address, new Page());

        expect(expected).toEqual([transactions[1]]);
        expect(actual).toEqual(expected);
        expect(requests[1]).toEqual(requests[0]);
    });

    it("keeps the first transaction when a cursor is added in flight", async () => {
        const { api, requests } = mockApi();
        const opts = { limit: 2 };
        const page = api.getTransactions(address, opts);
        Object.assign(opts, cursor);

        expect(await page).toEqual(transactions.slice(0, 2));
        expect(requests).toEqual([{ address: address.toString(), limit: 2 }]);
    });

    it("skips the cursor when it is cleared in flight", async () => {
        const { api, requests } = mockApi();
        const opts: Parameters<HttpApi["getTransactions"]>[1] = {
            ...cursor,
            limit: 2,
        };
        const page = api.getTransactions(address, opts);
        delete opts.lt;
        delete opts.hash;

        expect(await page).toEqual(transactions.slice(1));
        expect(requests).toEqual([
            {
                address: address.toString(),
                lt: cursor.lt,
                hash: expect.any(String),
                limit: 3,
            },
        ]);
    });
});
