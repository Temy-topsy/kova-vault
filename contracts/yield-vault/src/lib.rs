#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
};

/// Precision scalar for the vault share exchange rate (1.0 = 1_000_000_000).
const RATE_SCALE: i128 = 1_000_000_000;
/// Basis points denominator (10_000 = 100%).
const BPS_DENOMINATOR: i128 = 10_000;
/// Seconds in a 365-day year used for deterministic APY accrual.
const SECONDS_PER_YEAR: i128 = 31_536_000;
/// Maximum allowed APY in basis points (100%).
const MAX_APY_BPS: u32 = 10_000;

/// Instance storage TTL threshold (~1 day at 5 seconds per ledger).
const INSTANCE_TTL_THRESHOLD: u32 = 17_280;
/// Instance storage TTL bump (~30 days).
const INSTANCE_TTL_BUMP: u32 = 518_400;
/// Persistent storage TTL threshold (~1 day).
const PERSISTENT_TTL_THRESHOLD: u32 = 17_280;
/// Persistent storage TTL bump (~30 days).
const PERSISTENT_TTL_BUMP: u32 = 518_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InvalidApyBps = 4,
    InsufficientShares = 5,
    InsufficientLiquidity = 6,
    Unauthorized = 7,
    Overflow = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultState {
    pub admin: Address,
    pub token: Address,
    pub apy_bps: u32,
    pub exchange_rate: i128,
    pub last_update_ts: u64,
    pub total_shares: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum VaultDataKey {
    State,
    ShareBalance(Address),
}

#[contractevent(topics = ["vault", "init"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultInitEvent {
    pub admin: Address,
    pub token: Address,
    pub apy_bps: u32,
}

#[contractevent(topics = ["vault", "deposit"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultDepositEvent {
    pub from: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent(topics = ["vault", "withdraw"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultWithdrawEvent {
    pub to: Address,
    pub shares: i128,
    pub total_amount: i128,
}

#[contract]
pub struct YieldVaultContract;

#[contractimpl]
impl YieldVaultContract {
    /// Initializes the deterministic Testnet yield vault with an admin, underlying token, and APY.
    pub fn initialize(
        env: Env,
        admin: Address,
        token: Address,
        apy_bps: u32,
    ) -> Result<(), VaultError> {
        if env.storage().instance().has(&VaultDataKey::State) {
            return Err(VaultError::AlreadyInitialized);
        }

        admin.require_auth();

        if apy_bps > MAX_APY_BPS {
            return Err(VaultError::InvalidApyBps);
        }

        let state = VaultState {
            admin: admin.clone(),
            token: token.clone(),
            apy_bps,
            exchange_rate: RATE_SCALE,
            last_update_ts: env.ledger().timestamp(),
            total_shares: 0,
        };

        write_state(&env, &state);
        VaultInitEvent {
            admin,
            token,
            apy_bps,
        }
        .publish(&env);

        Ok(())
    }

    /// Deposits underlying tokens into the vault and mints yield-bearing shares to `from`.
    pub fn deposit(env: Env, from: Address, amount: i128) -> Result<i128, VaultError> {
        from.require_auth();

        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let mut state = read_state(&env)?;
        let now = env.ledger().timestamp();
        let current_rate = compute_current_rate(&state, now)?;

        state.exchange_rate = current_rate;
        state.last_update_ts = now;

        let shares = assets_to_shares(amount, current_rate)?;
        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let vault_address = env.current_contract_address();
        let token_client = token::Client::new(&env, &state.token);
        token_client.transfer(&from, &vault_address, &amount);

        let existing_shares = read_share_balance(&env, &from);
        let updated_shares = existing_shares
            .checked_add(shares)
            .ok_or(VaultError::Overflow)?;
        write_share_balance(&env, &from, updated_shares);

        state.total_shares = state
            .total_shares
            .checked_add(shares)
            .ok_or(VaultError::Overflow)?;
        write_state(&env, &state);

        VaultDepositEvent {
            from,
            amount,
            shares,
        }
        .publish(&env);

        Ok(shares)
    }

    /// Burns `shares` belonging to `to` and transfers principal plus accrued yield to `to`.
    pub fn withdraw(env: Env, to: Address, shares: i128) -> Result<i128, VaultError> {
        to.require_auth();

        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let mut state = read_state(&env)?;
        let existing_shares = read_share_balance(&env, &to);
        if existing_shares < shares {
            return Err(VaultError::InsufficientShares);
        }

        let now = env.ledger().timestamp();
        let current_rate = compute_current_rate(&state, now)?;

        state.exchange_rate = current_rate;
        state.last_update_ts = now;

        let total_amount = shares_to_assets(shares, current_rate)?;
        let vault_address = env.current_contract_address();
        let token_client = token::Client::new(&env, &state.token);

        if token_client.balance(&vault_address) < total_amount {
            return Err(VaultError::InsufficientLiquidity);
        }

        let remaining_shares = existing_shares
            .checked_sub(shares)
            .ok_or(VaultError::Overflow)?;
        write_share_balance(&env, &to, remaining_shares);

        state.total_shares = state
            .total_shares
            .checked_sub(shares)
            .ok_or(VaultError::Overflow)?;
        write_state(&env, &state);

        token_client.transfer(&vault_address, &to, &total_amount);

        VaultWithdrawEvent {
            to,
            shares,
            total_amount,
        }
        .publish(&env);

        Ok(total_amount)
    }

    /// Returns the deterministic accrued yield above 1:1 par for `shares` at the current ledger time.
    pub fn accrued_yield(env: Env, shares: i128) -> Result<i128, VaultError> {
        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let state = read_state(&env)?;
        let current_rate = compute_current_rate(&state, env.ledger().timestamp())?;
        let total_value = shares_to_assets(shares, current_rate)?;

        if total_value > shares {
            total_value
                .checked_sub(shares)
                .ok_or(VaultError::Overflow)
        } else {
            Ok(0)
        }
    }

    /// Previews the total underlying asset value (principal + yield) redeemable for `shares`.
    pub fn preview_withdraw(env: Env, shares: i128) -> Result<i128, VaultError> {
        if shares <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let state = read_state(&env)?;
        let current_rate = compute_current_rate(&state, env.ledger().timestamp())?;
        shares_to_assets(shares, current_rate)
    }

    /// Funds the Testnet yield reserve so deterministic yield payouts are backed by token liquidity.
    pub fn fund_reserve(env: Env, from: Address, amount: i128) -> Result<(), VaultError> {
        from.require_auth();

        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        let state = read_state(&env)?;
        let vault_address = env.current_contract_address();
        let token_client = token::Client::new(&env, &state.token);
        token_client.transfer(&from, &vault_address, &amount);

        Ok(())
    }

    /// Returns the vault share balance for `owner`.
    pub fn get_balance_shares(env: Env, owner: Address) -> i128 {
        read_share_balance(&env, &owner)
    }

    /// Returns the current vault state.
    pub fn get_state(env: Env) -> Result<VaultState, VaultError> {
        read_state(&env)
    }
}

fn read_state(env: &Env) -> Result<VaultState, VaultError> {
    env.storage()
        .instance()
        .get(&VaultDataKey::State)
        .ok_or(VaultError::NotInitialized)
}

fn write_state(env: &Env, state: &VaultState) {
    env.storage().instance().set(&VaultDataKey::State, state);
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
}

fn read_share_balance(env: &Env, owner: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&VaultDataKey::ShareBalance(owner.clone()))
        .unwrap_or(0)
}

fn write_share_balance(env: &Env, owner: &Address, balance: i128) {
    let key = VaultDataKey::ShareBalance(owner.clone());
    env.storage().persistent().set(&key, &balance);
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
}

fn compute_current_rate(state: &VaultState, now: u64) -> Result<i128, VaultError> {
    let elapsed = now.saturating_sub(state.last_update_ts) as i128;
    if elapsed == 0 || state.apy_bps == 0 {
        return Ok(state.exchange_rate);
    }

    let denominator = BPS_DENOMINATOR
        .checked_mul(SECONDS_PER_YEAR)
        .ok_or(VaultError::Overflow)?;
    let rate_delta = state
        .exchange_rate
        .checked_mul(state.apy_bps as i128)
        .ok_or(VaultError::Overflow)?
        .checked_mul(elapsed)
        .ok_or(VaultError::Overflow)?
        .checked_div(denominator)
        .ok_or(VaultError::Overflow)?;

    state
        .exchange_rate
        .checked_add(rate_delta)
        .ok_or(VaultError::Overflow)
}

fn assets_to_shares(amount: i128, exchange_rate: i128) -> Result<i128, VaultError> {
    amount
        .checked_mul(RATE_SCALE)
        .ok_or(VaultError::Overflow)?
        .checked_div(exchange_rate)
        .ok_or(VaultError::Overflow)
}

fn shares_to_assets(shares: i128, exchange_rate: i128) -> Result<i128, VaultError> {
    shares
        .checked_mul(exchange_rate)
        .ok_or(VaultError::Overflow)?
        .checked_div(RATE_SCALE)
        .ok_or(VaultError::Overflow)
}
