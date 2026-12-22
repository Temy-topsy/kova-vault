use soroban_sdk::{contracttype, Address, BytesN};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum InvoiceStatus {
    Created = 0,
    Funded = 1,
    Disputed = 2,
    Released = 3,
    Refunded = 4,
    Delivered = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub id: u64,
    pub freelancer: Address,
    pub client: Option<Address>,
    pub token: Address,
    pub amount: i128,
    pub yield_shares: i128,
    pub metadata_hash: BytesN<32>,
    pub delivery_hash: BytesN<32>,
    pub status: InvoiceStatus,
    pub created_at: u64,
    pub funded_at: u64,
    pub delivered_at: u64,
    pub delivery_deadline_secs: u64,
    pub review_window_secs: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub treasury: Address,
    pub fee_bps: u32,
    pub yield_fee_bps: u32,
    pub yield_vault: Address,
}
