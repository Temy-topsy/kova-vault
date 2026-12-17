use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, Env};
use yield_vault::{VaultError, YieldVaultContract, YieldVaultContractClient};

const ONE_YEAR_SECS: u64 = 31_536_000;
const THIRTY_DAYS_SECS: u64 = 30 * 86_400;
const USDC_SCALE: i128 = 10_000_000; // 7 decimals (Stellar standard)

fn setup_vault(env: &Env, apy_bps: u32) -> (YieldVaultContractClient<'_>, Address, Address, Address) {
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });

    let admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_id = sac.address();

    let vault_id = env.register(YieldVaultContract, ());
    let client = YieldVaultContractClient::new(env, &vault_id);
    client.initialize(&admin, &token_id, &apy_bps);

    // Seed the vault with a Testnet yield reserve so deterministic yield payouts are funded.
    let sac_client = StellarAssetClient::new(env, &token_id);
    sac_client.mint(&vault_id, &(10_000 * USDC_SCALE));

    (client, vault_id, token_id, admin)
}

#[test]
fn test_deposit_accrual_and_withdraw_full_year() {
    let env = Env::default();
    let (vault, _vault_id, token_id, _admin) = setup_vault(&env, 450); // 4.50% APY

    let user = Address::generate(&env);
    let sac_client = StellarAssetClient::new(&env, &token_id);
    let token_client = TokenClient::new(&env, &token_id);

    let principal = 1_000 * USDC_SCALE; // 1,000 USDC
    sac_client.mint(&user, &principal);

    let shares = vault.deposit(&user, &principal);
    assert_eq!(shares, principal);
    assert_eq!(token_client.balance(&user), 0);
    assert_eq!(vault.get_balance_shares(&user), shares);
    assert_eq!(vault.accrued_yield(&shares), 0);

    // Advance ledger by 1 full year.
    env.ledger().with_mut(|li| {
        li.timestamp += ONE_YEAR_SECS;
    });

    // 4.50% of 1,000 USDC = 45 USDC.
    let expected_yield = 45 * USDC_SCALE;
    assert_eq!(vault.accrued_yield(&shares), expected_yield);
    assert_eq!(vault.preview_withdraw(&shares), principal + expected_yield);

    let withdrawn = vault.withdraw(&user, &shares);
    assert_eq!(withdrawn, principal + expected_yield);
    assert_eq!(token_client.balance(&user), principal + expected_yield);
    assert_eq!(vault.get_balance_shares(&user), 0);
}

#[test]
fn test_partial_year_yield_math_30_days() {
    let env = Env::default();
    let (vault, _vault_id, token_id, _admin) = setup_vault(&env, 450); // 4.50% APY

    let user = Address::generate(&env);
    let sac_client = StellarAssetClient::new(&env, &token_id);
    let principal = 2_000 * USDC_SCALE; // 2,000 USDC
    sac_client.mint(&user, &principal);

    let shares = vault.deposit(&user, &principal);

    env.ledger().with_mut(|li| {
        li.timestamp += THIRTY_DAYS_SECS;
    });

    // Expected rate delta: 1_000_000_000 * 450 * (30 * 86_400) / (10_000 * 31_536_000) = 3_698_630
    // Expected total: 20_000_000_000 * 1_003_698_630 / 1_000_000_000 = 20_073_972_600
    // Expected yield: 73_972_600 (~7.39726 USDC)
    let expected_rate_delta: i128 =
        (1_000_000_000i128 * 450 * (THIRTY_DAYS_SECS as i128)) / (10_000 * (ONE_YEAR_SECS as i128));
    let expected_total = (shares * (1_000_000_000i128 + expected_rate_delta)) / 1_000_000_000i128;
    let expected_yield = expected_total - principal;

    assert_eq!(vault.accrued_yield(&shares), expected_yield);
    let withdrawn = vault.withdraw(&user, &shares);
    assert_eq!(withdrawn, expected_total);
}

#[test]
fn test_vault_error_guards() {
    let env = Env::default();
    let (vault, _vault_id, token_id, admin) = setup_vault(&env, 450);

    // Double initialization must fail.
    assert_eq!(
        vault.try_initialize(&admin, &token_id, &450),
        Err(Ok(VaultError::AlreadyInitialized))
    );

    let user = Address::generate(&env);

    // Zero or negative deposits must fail.
    assert_eq!(
        vault.try_deposit(&user, &0),
        Err(Ok(VaultError::InvalidAmount))
    );
    assert_eq!(
        vault.try_deposit(&user, &-100),
        Err(Ok(VaultError::InvalidAmount))
    );

    // Withdrawing without shares must fail.
    assert_eq!(
        vault.try_withdraw(&user, &100),
        Err(Ok(VaultError::InsufficientShares))
    );
}
