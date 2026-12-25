# TON JS Client

[![Version npm](https://img.shields.io/npm/v/@ton/ton.svg?logo=npm)](https://www.npmjs.com/package/@ton/ton)

Cross-platform client for TON blockchain.

## Features

- 🚀 Create new wallets
- 🍰 Get balance
- ✈️ Transfers

## Install

```bash
yarn add @ton/ton @ton/crypto @ton/core buffer
```

#### Browser polyfill

If your browser bundle doesn't provide a global `Buffer`, create a separate module
using the `buffer` package installed above:

```js
// polyfills.js
import { Buffer } from "buffer";

globalThis.Buffer ??= Buffer;
```

Import it first in your entry point so it runs before the SDK loads:

```js
import "./polyfills.js";
import { WalletContractV4 } from "@ton/ton";
```

## Usage

This example creates a temporary V4 wallet and signs a transfer to its own
address. It runs offline and prints the hash of the signed message body.
It sends nothing and discards the keys on exit. Do not fund this wallet.

```ts
import { TonClient, WalletContractV4, internal } from "@ton/ton";
import { mnemonicNew, mnemonicToPrivateKey } from "@ton/crypto";

async function main(endpoint?: string) {
  const mnemonic = await mnemonicNew();
  const keyPair = await mnemonicToPrivateKey(mnemonic);
  const wallet = WalletContractV4.create({
    workchain: 0, // basechain
    publicKey: keyPair.publicKey,
  });

  let seqno = 0; // A new wallet starts at zero.
  if (endpoint) {
    const client = new TonClient({ endpoint });
    const contract = client.open(wallet);
    const balance = await contract.getBalance();
    seqno = await contract.getSeqno();
    console.log({ balance, seqno });
  }

  const transfer = wallet.createTransfer({
    seqno,
    secretKey: keyPair.secretKey,
    messages: [
      internal({
        to: wallet.address,
        value: "1.5",
        body: "Hello world",
      }),
    ],
  });
  console.log("Transfer body hash:", transfer.hash().toString("hex"));
}

main().catch(console.error);
```

To read the balance and sequence number before signing, pass one of these
JSON-RPC endpoints to `main`:

- Testnet: https://testnet.toncenter.com/api/v2/jsonRPC
- Mainnet: https://toncenter.com/api/v2/jsonRPC

`getBalance()` returns a `bigint` in the smallest unit. In those units,
`value: "1.5"` is `1_500_000_000n`. For an existing wallet, use the current
sequence number from `getSeqno()` when creating a transfer.

## Formatting

We use `biome` as our formatter. It's prettier compatible and fast

IDE Setup: [VSCode](https://marketplace.visualstudio.com/items?itemName=biomejs.biome), [Zed](https://biomejs.dev/reference/zed/)

```sh
yarn run format
```

## Testing

Run the Wallet V4 action serialization tests offline from the repository root:

```sh
yarn test --runTestsByPath src/wallets/v4/WalletContractV4Actions.spec.ts
```

### Debugging in tests

`SINGLETHREADED=1` limits Jest to one worker for debugging. The full suite
below still includes tests that make network requests.

```sh
SINGLETHREADED=1 yarn run test
```

### Coverage report

We use test coverage to eliminate blind spots in our tests.

#### How to?

The goal is to make all functions runned at least once

1. Build a coverage report

```sh
yarn run coverage
```

2. Coverage report is build to the `/coverage` directory

3. Open `/coverage/index.html` to check the report

## Acknowledgements

This library is developed by the [Whales Corp.](https://tonwhales.com/) and maintained by [Dan Volkov](https://github.com/dvlkv).

## License

MIT
