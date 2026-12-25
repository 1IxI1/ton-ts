import { retryTestRequest } from "./testUtils";
import { backoff, delayBreakable, exponentialBackoffDelay } from "./time";

describe("retry timers", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.spyOn(Math, "random").mockReturnValue(0.5);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it("grows the jitter range up to the failure cap", () => {
        const wait = (failures: number) =>
            exponentialBackoffDelay(failures, 500, 15_000, 50);
        expect(wait(1)).toBe(395);
        expect(wait(50)).toBe(7_500);
        expect(wait(100)).toBe(7_500);
    });

    it("backs off from the first failure and keeps retrying past the cap", async () => {
        let failures = 0;
        const request = jest.fn(async () => {
            if (failures++ < 51) {
                throw new Error("temporary failure");
            }
            return "ok";
        });
        const result = backoff(request, false);
        await jest.advanceTimersByTimeAsync(394);
        expect(request).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(1);
        expect(request).toHaveBeenCalledTimes(2);
        await jest.runAllTimersAsync();
        await expect(result).resolves.toBe("ok");
        expect(request).toHaveBeenCalledTimes(52);
        expect(jest.getTimerCount()).toBe(0);
    });

    it("removes the timer immediately on early resolution", async () => {
        const { promise, resolver } = delayBreakable(60_000);
        expect(jest.getTimerCount()).toBe(1);
        resolver();
        expect(jest.getTimerCount()).toBe(0);
        resolver();
        await expect(promise).resolves.toBeUndefined();
    });

    it("resolves on expiry and ignores a late cancellation", async () => {
        const { promise, resolver } = delayBreakable(100);
        const done = jest.fn();
        promise.then(done);
        await jest.advanceTimersByTimeAsync(99);
        expect(done).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        resolver();
        expect(done).toHaveBeenCalledTimes(1);
        expect(jest.getTimerCount()).toBe(0);
    });

    it("retries a transient test request failure once after 500 ms", async () => {
        const request = jest
            .fn()
            .mockRejectedValueOnce(new Error("temporary failure"))
            .mockResolvedValue("ok");
        const result = retryTestRequest(request);
        await jest.advanceTimersByTimeAsync(499);
        expect(request).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(1);
        expect(request).toHaveBeenCalledTimes(2);
        await expect(result).resolves.toBe("ok");
        expect(jest.getTimerCount()).toBe(0);
    });

    it("propagates the last test request error without scheduling another retry", async () => {
        const lastError = new Error("malformed response");
        const request = jest
            .fn()
            .mockRejectedValueOnce(new Error("temporary failure"))
            .mockRejectedValue(lastError);
        const result = expect(retryTestRequest(request)).rejects.toBe(
            lastError,
        );
        await jest.advanceTimersByTimeAsync(500);
        expect(request).toHaveBeenCalledTimes(2);
        expect(jest.getTimerCount()).toBe(0);
        await result;
    });
});
