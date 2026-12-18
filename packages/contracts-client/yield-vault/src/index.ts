export { Client } from "./client";
export * from "./types";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC",
  },
} as const;