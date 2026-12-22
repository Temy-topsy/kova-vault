export { Client } from "./client";
export * from "./types";

export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6",
  },
} as const;