import { AxiosError } from "axios";

describe("Jest setup", () => {
    test.skip.each([[1]])("skips row %i", () => {
        throw new Error("A skipped row must not run");
    });

    it("preserves each on Jest's test modifiers", () => {
        expect(test.only.each).toBe(fit.each);
        expect(it.concurrent.skip.each).toBe(xit.each);
        expect(it.concurrent.skip).toBe(test.skip);
        expect(test.concurrent.only.failing.each).toEqual(expect.any(Function));
    });

    it("waits for an asynchronous done callback", (done) => {
        setImmediate(done);
    });

    test.failing("reports an error passed to done", (done) => {
        setImmediate(done, new Error("Expected callback failure"));
    });

    let context: unknown;
    beforeEach(function (this: unknown) {
        context = this;
    });

    it("receives the hook context and no arguments", function (this: unknown) {
        expect(this).toBe(context);
        expect(arguments).toHaveLength(0);
    });

    describe("Axios errors", () => {
        const error = new AxiosError(
            "Request failed",
            undefined,
            undefined,
            {},
        );

        test.failing("propagates the rejection", () => Promise.reject(error));

        afterEach(() => {
            expect(error.request).toBeNull();
        });
    });
});
