#![no_std]

pub mod errors;
pub mod events;
pub mod storage;
pub mod types;

use soroban_sdk::auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation};
use soroban_sdk::{
    contract, contractclient, contractimpl, token, vec, Address, BytesN, Env, IntoVal, Symbol,
};

pub use errors::EscrowError;
pub use types::{Config, Invoice, InvoiceStatus};

/// Basis points denominator (10_000 = 100%).
const BPS_DENOMINATOR: i128 = 10_000;
/// Maximum allowed platform fee on principal (1_000 bps = 10%).
const MAX_FEE_BPS: u32 = 1_000;
/// Maximum allowed protocol share of accrued yield (10_000 bps = 100%).
const MAX_YIELD_FEE_BPS: u32 = 10_000;

/// Modular yield adapter interface compatible with Blend v2.1 and the deterministic Testnet vault.
#[contractclient(name = "YieldVaultClient")]
pub trait YieldVaultInterface {
    fn deposit(env: Env, from: Address, amount: i128) -> i128;
    fn withdraw(env: Env, to: Address, shares: i128) -> i128;
    fn accrued_yield(env: Env, shares: i128) -> i128;
}

#[contract]
pub struct EscrowContract;

#[contractimpl]
impl EscrowContract {
    /// Initializes the escrow contract with admin/arbiter, treasury, fee rates, and yield vault.
    pub fn initialize(
        env: Env,
        admin: Address,
        treasury: Address,
        fee_bps: u32,
        yield_fee_bps: u32,
        yield_vault: Address,
    ) -> Result<(), EscrowError> {
        if storage::has_config(&env) {
            return Err(EscrowError::AlreadyInitialized);
        }

        admin.require_auth();

        if fee_bps > MAX_FEE_BPS || yield_fee_bps > MAX_YIELD_FEE_BPS {
            return Err(EscrowError::InvalidFeeBps);
        }

        let config = Config {
            admin: admin.clone(),
            treasury: treasury.clone(),
            fee_bps,
            yield_fee_bps,
            yield_vault: yield_vault.clone(),
        };

        storage::set_config(&env, &config);
        events::emit_init(&env, admin, treasury, fee_bps, yield_fee_bps, yield_vault);

        Ok(())
    }

    /// Creates a new dollar invoice committing to an off-chain AES-GCM encrypted payload hash
    /// and symmetric anti-griefing timelock durations.
    pub fn create_invoice(
        env: Env,
        freelancer: Address,
        token: Address,
        amount: i128,
        metadata_hash: BytesN<32>,
        delivery_deadline_secs: u64,
        review_window_secs: u64,
    ) -> Result<u64, EscrowError> {
        let _ = storage::get_config(&env)?;
        freelancer.require_auth();

        if amount <= 0 {
            return Err(EscrowError::InvalidAmount);
        }

        if delivery_deadline_secs == 0 || review_window_secs == 0 {
            return Err(EscrowError::InvalidDuration);
        }

        let invoice_id = storage::next_invoice_id(&env)?;
        let invoice = Invoice {
            id: invoice_id,
            freelancer: freelancer.clone(),
            client: None,
            token: token.clone(),
            amount,
            yield_shares: 0,
            metadata_hash: metadata_hash.clone(),
            delivery_hash: BytesN::from_array(&env, &[0u8; 32]),
            status: InvoiceStatus::Created,
            created_at: env.ledger().timestamp(),
            funded_at: 0,
            delivered_at: 0,
            delivery_deadline_secs,
            review_window_secs,
        };

        storage::set_invoice(&env, &invoice);
        events::emit_created(
            &env,
            invoice_id,
            freelancer,
            token,
            amount,
            metadata_hash,
            delivery_deadline_secs,
            review_window_secs,
        );

        Ok(invoice_id)
    }

    /// Funds an invoice escrow in stablecoins and routes principal into the configured yield vault.
    pub fn fund_escrow(env: Env, client: Address, invoice_id: u64) -> Result<(), EscrowError> {
        client.require_auth();

        let config = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        if invoice.status != InvoiceStatus::Created {
            return Err(EscrowError::InvalidStatus);
        }

        let escrow_address = env.current_contract_address();
        let token_client = token::Client::new(&env, &invoice.token);
        token_client.transfer(&client, &escrow_address, &invoice.amount);

        // Explicitly authorize the yield vault to pull principal from this escrow contract.
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: invoice.token.clone(),
                    fn_name: Symbol::new(&env, "transfer"),
                    args: (
                        escrow_address.clone(),
                        config.yield_vault.clone(),
                        invoice.amount,
                    )
                        .into_val(&env),
                },
                sub_invocations: vec![&env],
            }),
        ]);

        let vault_client = YieldVaultClient::new(&env, &config.yield_vault);
        let yield_shares = vault_client.deposit(&escrow_address, &invoice.amount);

        invoice.client = Some(client.clone());
        invoice.yield_shares = yield_shares;
        invoice.status = InvoiceStatus::Funded;
        invoice.funded_at = env.ledger().timestamp();

        storage::set_invoice(&env, &invoice);
        events::emit_funded(&env, invoice_id, client, invoice.amount, yield_shares);

        Ok(())
    }

    /// Records cryptographic proof of delivery for a funded invoice and starts the client review window.
    pub fn submit_delivery(
        env: Env,
        freelancer: Address,
        invoice_id: u64,
        delivery_hash: BytesN<32>,
    ) -> Result<(), EscrowError> {
        freelancer.require_auth();

        let _ = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        if freelancer != invoice.freelancer {
            return Err(EscrowError::Unauthorized);
        }

        if invoice.status != InvoiceStatus::Funded {
            return Err(EscrowError::InvalidStatus);
        }

        let delivered_at = env.ledger().timestamp();
        invoice.delivery_hash = delivery_hash.clone();
        invoice.delivered_at = delivered_at;
        invoice.status = InvoiceStatus::Delivered;

        storage::set_invoice(&env, &invoice);
        events::emit_delivered(&env, invoice_id, freelancer, delivery_hash, delivered_at);

        Ok(())
    }

    /// Allows the freelancer to claim payout after the client review window expires without dispute.
    pub fn claim_auto_release(
        env: Env,
        freelancer: Address,
        invoice_id: u64,
    ) -> Result<(), EscrowError> {
        freelancer.require_auth();

        let config = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        if freelancer != invoice.freelancer {
            return Err(EscrowError::Unauthorized);
        }

        if invoice.status != InvoiceStatus::Delivered {
            return Err(EscrowError::InvalidStatus);
        }

        let release_at = invoice
            .delivered_at
            .checked_add(invoice.review_window_secs)
            .ok_or(EscrowError::Overflow)?;
        if env.ledger().timestamp() < release_at {
            return Err(EscrowError::TimelockNotExpired);
        }

        release_invoice_funds(&env, &config, &mut invoice)
    }

    /// Allows the client to reclaim 100% of principal plus accrued yield if the freelancer misses
    /// the delivery deadline without submitting proof of delivery.
    pub fn claim_auto_refund(
        env: Env,
        client: Address,
        invoice_id: u64,
    ) -> Result<(), EscrowError> {
        client.require_auth();

        let config = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        let stored_client = invoice.client.as_ref().ok_or(EscrowError::Unauthorized)?;
        if *stored_client != client {
            return Err(EscrowError::Unauthorized);
        }

        if invoice.status != InvoiceStatus::Funded {
            return Err(EscrowError::InvalidStatus);
        }

        let refund_at = invoice
            .funded_at
            .checked_add(invoice.delivery_deadline_secs)
            .ok_or(EscrowError::Overflow)?;
        if env.ledger().timestamp() < refund_at {
            return Err(EscrowError::TimelockNotExpired);
        }

        refund_invoice_funds(&env, &config, &mut invoice)
    }

    /// Approves delivery, withdraws principal plus yield, splits fees, and pays the freelancer.
    /// Callable while the invoice is Funded or Delivered.
    pub fn approve_release(env: Env, client: Address, invoice_id: u64) -> Result<(), EscrowError> {
        client.require_auth();

        let config = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        if invoice.status != InvoiceStatus::Funded && invoice.status != InvoiceStatus::Delivered {
            return Err(EscrowError::InvalidStatus);
        }

        let stored_client = invoice.client.as_ref().ok_or(EscrowError::Unauthorized)?;
        if *stored_client != client {
            return Err(EscrowError::Unauthorized);
        }

        release_invoice_funds(&env, &config, &mut invoice)
    }

    /// Freezes a funded or delivered escrow in a disputed state. Callable only by the freelancer or client.
    pub fn raise_dispute(env: Env, caller: Address, invoice_id: u64) -> Result<(), EscrowError> {
        caller.require_auth();

        let _ = storage::get_config(&env)?;
        let mut invoice = storage::get_invoice(&env, invoice_id)?;

        if invoice.status != InvoiceStatus::Funded && invoice.status != InvoiceStatus::Delivered {
            return Err(EscrowError::InvalidStatus);
        }

        let is_freelancer = caller == invoice.freelancer;
        let is_client = invoice.client.as_ref() == Some(&caller);
        if !is_freelancer && !is_client {
            return Err(EscrowError::Unauthorized);
        }

        invoice.status = InvoiceStatus::Disputed;
        storage::set_invoice(&env, &invoice);
        events::emit_disputed(&env, invoice_id, caller);

        Ok(())
    }

    /// Resolves a disputed escrow by releasing to the freelancer or refunding the client.
    pub fn resolve_dispute(
        env: Env,
        admin: Address,
        invoice_id: u64,
        release_to_freelancer: bool,
    ) -> Result<(), EscrowError> {
        admin.require_auth();

        let config = storage::get_config(&env)?;
        if admin != config.admin {
            return Err(EscrowError::Unauthorized);
        }

        let mut invoice = storage::get_invoice(&env, invoice_id)?;
        if invoice.status != InvoiceStatus::Disputed {
            return Err(EscrowError::InvalidStatus);
        }

        if release_to_freelancer {
            release_invoice_funds(&env, &config, &mut invoice)
        } else {
            refund_invoice_funds(&env, &config, &mut invoice)
        }
    }

    /// Returns the stored invoice record for `invoice_id`.
    pub fn get_invoice(env: Env, invoice_id: u64) -> Result<Invoice, EscrowError> {
        storage::get_invoice(&env, invoice_id)
    }

    /// Returns the global escrow configuration.
    pub fn get_config(env: Env) -> Result<Config, EscrowError> {
        storage::get_config(&env)
    }
}

fn release_invoice_funds(
    env: &Env,
    config: &Config,
    invoice: &mut Invoice,
) -> Result<(), EscrowError> {
    let escrow_address = env.current_contract_address();
    let vault_client = YieldVaultClient::new(env, &config.yield_vault);
    let total_withdrawn = vault_client.withdraw(&escrow_address, &invoice.yield_shares);

    let (freelancer_payout, treasury_payout, yield_earned) = compute_release_payouts(
        invoice.amount,
        total_withdrawn,
        config.fee_bps,
        config.yield_fee_bps,
    )?;

    let token_client = token::Client::new(env, &invoice.token);
    if treasury_payout > 0 {
        token_client.transfer(&escrow_address, &config.treasury, &treasury_payout);
    }
    if freelancer_payout > 0 {
        token_client.transfer(&escrow_address, &invoice.freelancer, &freelancer_payout);
    }

    invoice.status = InvoiceStatus::Released;
    invoice.yield_shares = 0;
    storage::set_invoice(env, invoice);
    events::emit_released(
        env,
        invoice.id,
        invoice.freelancer.clone(),
        freelancer_payout,
        treasury_payout,
        yield_earned,
    );

    Ok(())
}

fn refund_invoice_funds(
    env: &Env,
    config: &Config,
    invoice: &mut Invoice,
) -> Result<(), EscrowError> {
    let client = invoice.client.clone().ok_or(EscrowError::Unauthorized)?;
    let escrow_address = env.current_contract_address();
    let vault_client = YieldVaultClient::new(env, &config.yield_vault);
    let total_withdrawn = vault_client.withdraw(&escrow_address, &invoice.yield_shares);

    if total_withdrawn > 0 {
        let token_client = token::Client::new(env, &invoice.token);
        token_client.transfer(&escrow_address, &client, &total_withdrawn);
    }

    invoice.status = InvoiceStatus::Refunded;
    invoice.yield_shares = 0;
    storage::set_invoice(env, invoice);
    events::emit_refunded(env, invoice.id, client, total_withdrawn);

    Ok(())
}

fn compute_release_payouts(
    principal: i128,
    total_withdrawn: i128,
    fee_bps: u32,
    yield_fee_bps: u32,
) -> Result<(i128, i128, i128), EscrowError> {
    let (principal_returned, yield_earned) = if total_withdrawn >= principal {
        let yield_part = total_withdrawn
            .checked_sub(principal)
            .ok_or(EscrowError::Overflow)?;
        (principal, yield_part)
    } else {
        (total_withdrawn, 0)
    };

    let platform_fee = principal_returned
        .checked_mul(fee_bps as i128)
        .ok_or(EscrowError::Overflow)?
        .checked_div(BPS_DENOMINATOR)
        .ok_or(EscrowError::Overflow)?;

    let yield_fee = yield_earned
        .checked_mul(yield_fee_bps as i128)
        .ok_or(EscrowError::Overflow)?
        .checked_div(BPS_DENOMINATOR)
        .ok_or(EscrowError::Overflow)?;

    let treasury_payout = platform_fee
        .checked_add(yield_fee)
        .ok_or(EscrowError::Overflow)?;

    let freelancer_payout = total_withdrawn
        .checked_sub(treasury_payout)
        .ok_or(EscrowError::Overflow)?;

    Ok((freelancer_payout, treasury_payout, yield_earned))
}
