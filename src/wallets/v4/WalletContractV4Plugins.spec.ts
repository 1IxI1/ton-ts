import "@ton/test-utils";
import { beginCell, toNano } from "@ton/core";
import { Blockchain } from "@ton/sandbox";
import { randomTestKey } from "../../utils/testUtils";
import { WalletContractV4 } from "./WalletContractV4";

const forwardAmount = toNano("0.1");
const queryId = 0x123456789abcdef0n;

function pluginBody(op: number) {
    return beginCell().storeUint(op, 32).storeUint(queryId, 64);
}

async function setup() {
    const blockchain = await Blockchain.create();
    const key = randomTestKey("v4-owner");
    const wallet = blockchain.openContract(
        WalletContractV4.create({ workchain: 0, publicKey: key.publicKey }),
    );
    const plugin = await blockchain.treasury("plugin");
    await plugin.send({
        to: wallet.address,
        init: wallet.init,
        value: toNano("1"),
    });

    const request = {
        seqno: 0,
        secretKey: key.secretKey,
        action: {
            type: "addPlugin" as const,
            address: plugin.address,
            forwardAmount,
            queryId,
        },
    };
    return { blockchain, wallet, plugin, request };
}

describe("WalletContractV4 plugins", () => {
    it("installs the specified plugin when reusing another request", async () => {
        const { wallet, plugin, request } = await setup();
        const args = {
            ...request,
            action: { type: "sendMsg" as const, messages: [] },
            address: plugin.address,
            forwardAmount,
            queryId,
        };
        const result = await wallet.sendAddPlugin(args);
        expect(result.transactions).toHaveTransaction({
            from: wallet.address,
            to: plugin.address,
            value: forwardAmount,
            body: pluginBody(0x6e6f7465).endCell(),
            success: true,
        });
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(true);
        const plugins = await wallet.getPluginsArray();
        expect(plugins).toHaveLength(1);
        expect(plugins[0]).toEqualAddress(plugin.address);
    });

    it("removes a plugin when reusing the installation request", async () => {
        const { wallet, plugin, request } = await setup();
        await wallet.sendRequest(request);
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(true);

        const result = await wallet.sendRemovePlugin({
            ...request,
            seqno: 1,
            address: plugin.address,
            forwardAmount,
            queryId,
        });
        expect(result.transactions).toHaveTransaction({
            from: wallet.address,
            to: plugin.address,
            value: forwardAmount,
            body: pluginBody(0x64737472).endCell(),
            success: true,
        });
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(false);
        expect(await wallet.getPluginsArray()).toEqual([]);
    });

    it("deploys the specified plugin even with an earlier action in the arguments", async () => {
        const { blockchain, wallet, request } = await setup();
        const plugin = await blockchain.treasury("new-plugin", {
            predeploy: false,
            resetBalanceIfZero: false,
        });
        const body = beginCell().storeUint(42, 32).endCell();
        const result = await wallet.sendAddAndDeployPlugin({
            ...request,
            workchain: plugin.address.workChain,
            stateInit: plugin.init,
            body,
            forwardAmount,
        });
        expect(result.transactions).toHaveTransaction({
            from: wallet.address,
            to: plugin.address,
            value: forwardAmount,
            body,
            deploy: true,
            success: true,
        });
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(true);
    });

    it("answers a funds request from an installed plugin", async () => {
        const { wallet, plugin, request } = await setup();
        await wallet.sendRequest(request);
        const toncoinsToWithdraw = toNano("0.25");
        const result = await wallet.sendPluginRequestFunds(plugin.getSender(), {
            forwardAmount,
            toncoinsToWithdraw,
            queryId,
        });
        expect(result.transactions).toHaveTransaction({
            from: plugin.address,
            to: wallet.address,
            value: forwardAmount,
            body: pluginBody(0x706c7567)
                .storeCoins(toncoinsToWithdraw)
                .storeBit(false)
                .endCell(),
            success: true,
        });
        expect(result.transactions).toHaveTransaction({
            from: wallet.address,
            to: plugin.address,
            value: (amount) => (amount ?? 0n) >= toncoinsToWithdraw,
            body: pluginBody(0xf06c7567).endCell(),
            success: true,
        });
    });

    it("removes the plugin that requested its own removal", async () => {
        const { wallet, plugin, request } = await setup();
        await wallet.sendRequest(request);
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(true);

        const result = await wallet.sendPluginRemovePlugin(
            plugin.getSender(),
            forwardAmount,
            queryId,
        );
        expect(result.transactions).toHaveTransaction({
            from: plugin.address,
            to: wallet.address,
            value: forwardAmount,
            body: pluginBody(0x64737472).endCell(),
            success: true,
        });
        expect(await wallet.getIsPluginInstalled(plugin.address)).toBe(false);
        expect(await wallet.getPluginsArray()).toEqual([]);
    });
});
