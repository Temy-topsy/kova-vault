export { Client } from "./client";
export * from "./types";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCKXPGUDG4TWOP5MCMK3WIUMBJ3MHLQZMH5ITSK4Z5SQUJTGMW4ASGPL",
  },
} as const;