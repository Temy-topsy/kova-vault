use soroban_sdk::{contracttype, Env};

use crate::errors::EscrowError;
use crate::types::{Config, Invoice};

/// Instance storage TTL threshold (~1 day at 5 seconds per ledger).
pub const INSTANCE_TTL_THRESHOLD: u32 = 17_280;
/// Instance storage TTL bump (~30 days).
pub const INSTANCE_TTL_BUMP: u32 = 518_400;
/// Persistent storage TTL threshold (~1 day).
pub const PERSISTENT_TTL_THRESHOLD: u32 = 17_280;
/// Persistent storage TTL bump (~30 days).
pub const PERSISTENT_TTL_BUMP: u32 = 518_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    InvoiceCount,
    Invoice(u64),
}

pub fn has_config(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::Config)
}

pub fn get_config(env: &Env) -> Result<Config, EscrowError> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(EscrowError::NotInitialized)
}

pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
}

pub fn next_invoice_id(env: &Env) -> Result<u64, EscrowError> {
    let current: u64 = env
        .storage()
        .instance()
        .get(&DataKey::InvoiceCount)
        .unwrap_or(0);
    let next = current.checked_add(1).ok_or(EscrowError::Overflow)?;
    env.storage().instance().set(&DataKey::InvoiceCount, &next);
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
    Ok(next)
}

pub fn get_invoice(env: &Env, invoice_id: u64) -> Result<Invoice, EscrowError> {
    env.storage()
        .persistent()
        .get(&DataKey::Invoice(invoice_id))
        .ok_or(EscrowError::InvoiceNotFound)
}

pub fn set_invoice(env: &Env, invoice: &Invoice) {
    let key = DataKey::Invoice(invoice.id);
    env.storage().persistent().set(&key, invoice);
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
}
