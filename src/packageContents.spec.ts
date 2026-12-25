import { basename, resolve } from "node:path";
import ts from "typescript";
import * as parsers from "./config/ConfigParser";
import * as ton from "./index";

describe("package contents", () => {
    it.each([
        "configParse6",
        "configParse7",
        "configParse9",
        "configParse10",
        "configParse14",
        "configParse31",
        "configParse44",
        "configParse45",
        "configParseBlockLimits",
        "loadJettonBridgeParams",
    ] as const)("exports %s from the package root", (name) => {
        expect(ton[name]).toBe(parsers[name]);
    });

    it("keeps test modules out of the distribution build", () => {
        const root = resolve(__dirname, "..");
        const { config, error } = ts.readConfigFile(
            resolve(root, "tsconfig.build.json"),
            ts.sys.readFile,
        );
        expect(error).toBeUndefined();
        const { fileNames, errors } = ts.parseJsonConfigFileContent(
            config,
            ts.sys,
            root,
        );
        expect(errors).toEqual([]);
        const files = fileNames.map((file) => basename(file));
        expect(files).toContain("index.ts");
        expect(files).toContain("ConfigParser.ts");
        expect(
            files.filter((file) => /\.(spec|test|trait)\.ts$/.test(file)),
        ).toEqual([]);
        for (const helper of [
            "createTestClient.ts",
            "createTestClient4.ts",
            "testUtils.ts",
            "testWallets.ts",
        ]) {
            expect(files).not.toContain(helper);
        }
    });
});
