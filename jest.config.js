const SINGLETHREADED =
    process.env.SINGLETHREADED === "1" || process.env.SINGLETHREADED === "true";
/**
 * @type {import("jest").Config}
 */
const config = {
    transform: {
        "^.+\\.ts": "@swc/jest",
    },
    testEnvironment: "node",
    testPathIgnorePatterns: ["/node_modules/", "/dist/"],
    collectCoverageFrom: ["src/**/*.{ts,js}"],
    testTimeout: 60000,
    setupFilesAfterEnv: ["./setup-jest.ts"],
    moduleNameMapper: {
        "^axios$": require.resolve("axios"),
    },
};

if (SINGLETHREADED) {
    /** setting value to undfined throws */
    config.maxWorkers = 1;
}

// Run `TEST_OFFLINE=1 yarn test` to skip live RPC tests.
if (process.env.TEST_OFFLINE === "1") {
    config.testPathIgnorePatterns = [
        ...(config.testPathIgnorePatterns ?? []),
        "<rootDir>/src/client/TonClient4?\\.spec\\.ts$",
        "<rootDir>/src/config/ConfigParser\\.spec\\.ts$",
        "<rootDir>/src/elector/ElectorContract\\.spec\\.ts$",
    ];
    // Keep the local Wallet V4 plugin tests in the same suite.
    config.testNamePattern =
        "^(?!WalletContractV4 plugins should return plugin in get methods$)";
}

module.exports = config;
