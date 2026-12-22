use soroban_sdk::{contractevent, Address, BytesN, Env};

#[contractevent(topics = ["escrow", "init"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowInitEvent {
    pub admin: Address,
    pub treasury: Address,
    pub fee_bps: u32,
    pub yield_fee_bps: u32,
    pub yield_vault: Address,
}

#[contractevent(topics = ["escrow", "created"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceCreatedEvent {
    pub invoice_id: u64,
    pub freelancer: Address,
    pub token: Address,
    pub amount: i128,
    pub metadata_hash: BytesN<32>,
    pub delivery_deadline_secs: u64,
    pub review_window_secs: u64,
}

#[contractevent(topics = ["escrow", "funded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceFundedEvent {
    pub invoice_id: u64,
    pub client: Address,
    pub amount: i128,
    pub yield_shares: i128,
}

#[contractevent(topics = ["escrow", "delivered"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceDeliveredEvent {
    pub invoice_id: u64,
    pub freelancer: Address,
    pub delivery_hash: BytesN<32>,
    pub delivered_at: u64,
}

#[contractevent(topics = ["escrow", "disputed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceDisputedEvent {
    pub invoice_id: u64,
    pub caller: Address,
}

#[contractevent(topics = ["escrow", "released"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceReleasedEvent {
    pub invoice_id: u64,
    pub freelancer: Address,
    pub freelancer_payout: i128,
    pub treasury_payout: i128,
    pub yield_earned: i128,
}

#[contractevent(topics = ["escrow", "refunded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceRefundedEvent {
    pub invoice_id: u64,
    pub client: Address,
    pub refund_amount: i128,
}

pub fn emit_init(
    env: &Env,
    admin: Address,
    treasury: Address,
    fee_bps: u32,
    yield_fee_bps: u32,
    yield_vault: Address,
) {
    EscrowInitEvent {
        admin,
        treasury,
        fee_bps,
        yield_fee_bps,
        yield_vault,
    }
    .publish(env);
}

pub fn emit_created(
    env: &Env,
    invoice_id: u64,
    freelancer: Address,
    token: Address,
    amount: i128,
    metadata_hash: BytesN<32>,
    delivery_deadline_secs: u64,
    review_window_secs: u64,
) {
    InvoiceCreatedEvent {
        invoice_id,
        freelancer,
        token,
        amount,
        metadata_hash,
        delivery_deadline_secs,
        review_window_secs,
    }
    .publish(env);
}

pub fn emit_funded(
    env: &Env,
    invoice_id: u64,
    client: Address,
    amount: i128,
    yield_shares: i128,
) {
    InvoiceFundedEvent {
        invoice_id,
        client,
        amount,
        yield_shares,
    }
    .publish(env);
}

pub fn emit_delivered(
    env: &Env,
    invoice_id: u64,
    freelancer: Address,
    delivery_hash: BytesN<32>,
    delivered_at: u64,
) {
    InvoiceDeliveredEvent {
        invoice_id,
        freelancer,
        delivery_hash,
        delivered_at,
    }
    .publish(env);
}

pub fn emit_disputed(env: &Env, invoice_id: u64, caller: Address) {
    InvoiceDisputedEvent { invoice_id, caller }.publish(env);
}

pub fn emit_released(
    env: &Env,
    invoice_id: u64,
    freelancer: Address,
    freelancer_payout: i128,
    treasury_payout: i128,
    yield_earned: i128,
) {
    InvoiceReleasedEvent {
        invoice_id,
        freelancer,
        freelancer_payout,
        treasury_payout,
        yield_earned,
    }
    .publish(env);
}

pub fn emit_refunded(env: &Env, invoice_id: u64, client: Address, refund_amount: i128) {
    InvoiceRefundedEvent {
        invoice_id,
        client,
        refund_amount,
    }
    .publish(env);
}
