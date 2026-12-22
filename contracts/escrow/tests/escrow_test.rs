use escrow::{EscrowContract, EscrowContractClient, EscrowError, InvoiceStatus};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, BytesN, Env};
use yield_vault::{YieldVaultContract, YieldVaultContractClient};

const ONE_YEAR_SECS: u64 = 31_536_000;
const THIRTY_DAYS_SECS: u64 = 30 * 86_400;
const SEVEN_DAYS_SECS: u64 = 7 * 86_400;
const THREE_DAYS_SECS: u64 = 3 * 86_400;
const USDC_SCALE: i128 = 10_000_000; // 7 decimals (Stellar standard)

struct TestContext<'a> {
    escrow: EscrowContractClient<'a>,
    escrow_id: Address,
    vault_id: Address,
    token_id: Address,
    admin: Address,
    treasury: Address,
    freelancer: Address,
    client: Address,
}

fn setup_env(env: &Env) -> TestContext<'_> {
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_000;
    });

    let admin = Address::generate(env);
    let treasury = Address::generate(env);
    let freelancer = Address::generate(env);
    let client = Address::generate(env);

    // Deploy Testnet-equivalent Stellar Asset Contract (USDC).
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token_id = sac.address();
    let sac_client = StellarAssetClient::new(env, &token_id);

    // Deploy and initialize deterministic yield vault at 4.50% APY (450 bps).
    let vault_id = env.register(YieldVaultContract, ());
    let vault_client = YieldVaultContractClient::new(env, &vault_id);
    vault_client.initialize(&admin, &token_id, &450);

    // Seed yield reserve so vault can pay deterministic yield on Testnet.
    sac_client.mint(&vault_id, &(10_000 * USDC_SCALE));

    // Deploy and initialize escrow contract: 1% platform fee (100 bps), 20% yield fee (2000 bps).
    let escrow_id = env.register(EscrowContract, ());
    let escrow = EscrowContractClient::new(env, &escrow_id);
    escrow.initialize(&admin, &treasury, &100, &2_000, &vault_id);

    TestContext {
        escrow,
        escrow_id,
        vault_id,
        token_id,
        admin,
        treasury,
        freelancer,
        client,
    }
}

fn sample_hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn test_happy_path_create_fund_accrue_and_release() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);

    let principal = 1_000 * USDC_SCALE; // 1,000 USDC
    sac_client.mint(&ctx.client, &principal);

    // 1. Freelancer creates confidential invoice with salted SHA-256 commitment and timelocks.
    let metadata_hash = sample_hash(&env, 0xAB);
    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &metadata_hash,
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    assert_eq!(invoice_id, 1);

    let created = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(created.status, InvoiceStatus::Created);
    assert_eq!(created.amount, principal);
    assert_eq!(created.client, None);
    assert_eq!(created.metadata_hash, metadata_hash);
    assert_eq!(created.delivery_hash, sample_hash(&env, 0x00));
    assert_eq!(created.delivery_deadline_secs, SEVEN_DAYS_SECS);
    assert_eq!(created.review_window_secs, THREE_DAYS_SECS);
    assert_eq!(created.funded_at, 0);
    assert_eq!(created.delivered_at, 0);

    // 2. Client funds escrow; principal is routed into the yield vault.
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    let funded = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(funded.status, InvoiceStatus::Funded);
    assert_eq!(funded.client, Some(ctx.client.clone()));
    assert_eq!(funded.yield_shares, principal);
    assert_eq!(funded.funded_at, 1_700_000_000);
    assert_eq!(token_client.balance(&ctx.client), 0);
    assert_eq!(token_client.balance(&ctx.escrow_id), 0);

    // 3. Advance ledger timestamp by 1 full year to accrue 4.50% APY (45 USDC).
    env.ledger().with_mut(|li| {
        li.timestamp += ONE_YEAR_SECS;
    });

    // 4. Client approves release.
    ctx.escrow.approve_release(&ctx.client, &invoice_id);

    // Expected math:
    // Principal: 1,000 USDC
    // Accrued yield (4.50%): 45 USDC -> Total withdrawn: 1,045 USDC
    // Platform fee (1% of principal): 10 USDC
    // Protocol yield share (20% of 45 USDC): 9 USDC
    // Treasury payout: 10 + 9 = 19 USDC
    // Freelancer payout: 1,045 - 19 = 1,026 USDC (990 net principal + 36 freelancer yield)
    let expected_treasury = 19 * USDC_SCALE;
    let expected_freelancer = 1_026 * USDC_SCALE;

    assert_eq!(token_client.balance(&ctx.treasury), expected_treasury);
    assert_eq!(token_client.balance(&ctx.freelancer), expected_freelancer);
    assert_eq!(token_client.balance(&ctx.escrow_id), 0);

    let released = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(released.status, InvoiceStatus::Released);
    assert_eq!(released.yield_shares, 0);
}

#[test]
fn test_submit_delivery_and_claim_auto_release() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);
    let attacker = Address::generate(&env);

    let principal = 1_000 * USDC_SCALE;
    sac_client.mint(&ctx.client, &principal);

    // Use a 1-year review window to verify exact yield split on auto-release.
    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0x11),
        &SEVEN_DAYS_SECS,
        &ONE_YEAR_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    // Auto-release cannot be called before delivery is submitted.
    assert_eq!(
        ctx.escrow
            .try_claim_auto_release(&ctx.freelancer, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // Non-freelancer cannot submit delivery.
    let delivery_hash = sample_hash(&env, 0xD1);
    assert_eq!(
        ctx.escrow
            .try_submit_delivery(&attacker, &invoice_id, &delivery_hash),
        Err(Ok(EscrowError::Unauthorized))
    );
    assert_eq!(
        ctx.escrow
            .try_submit_delivery(&ctx.client, &invoice_id, &delivery_hash),
        Err(Ok(EscrowError::Unauthorized))
    );

    // Freelancer submits cryptographic proof of delivery.
    ctx.escrow
        .submit_delivery(&ctx.freelancer, &invoice_id, &delivery_hash);

    let delivered = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(delivered.status, InvoiceStatus::Delivered);
    assert_eq!(delivered.delivery_hash, delivery_hash);
    assert_eq!(delivered.delivered_at, 1_700_000_000);

    // Cannot submit delivery twice.
    assert_eq!(
        ctx.escrow
            .try_submit_delivery(&ctx.freelancer, &invoice_id, &sample_hash(&env, 0xD2)),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // Auto-refund is blocked once delivery has been submitted.
    assert_eq!(
        ctx.escrow.try_claim_auto_refund(&ctx.client, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // Advance ledger to 1 second before the review window expires -> must fail.
    env.ledger().with_mut(|li| {
        li.timestamp += ONE_YEAR_SECS - 1;
    });
    assert_eq!(
        ctx.escrow
            .try_claim_auto_release(&ctx.freelancer, &invoice_id),
        Err(Ok(EscrowError::TimelockNotExpired))
    );

    // Advance final 1 second so timestamp == delivered_at + review_window_secs.
    env.ledger().with_mut(|li| {
        li.timestamp += 1;
    });

    // Non-freelancer cannot claim auto-release even after expiry.
    assert_eq!(
        ctx.escrow.try_claim_auto_release(&attacker, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );
    assert_eq!(
        ctx.escrow.try_claim_auto_release(&ctx.client, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );

    // Freelancer claims auto-release and receives exact payout math.
    ctx.escrow
        .claim_auto_release(&ctx.freelancer, &invoice_id);

    assert_eq!(token_client.balance(&ctx.treasury), 19 * USDC_SCALE);
    assert_eq!(token_client.balance(&ctx.freelancer), 1_026 * USDC_SCALE);
    assert_eq!(token_client.balance(&ctx.escrow_id), 0);

    let released = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(released.status, InvoiceStatus::Released);
    assert_eq!(released.yield_shares, 0);
}

#[test]
fn test_claim_auto_refund_when_freelancer_ghosts() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);
    let attacker = Address::generate(&env);

    let principal = 600 * USDC_SCALE;
    sac_client.mint(&ctx.client, &principal);

    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0x22),
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    // 1 second before deadline -> fails with TimelockNotExpired.
    env.ledger().with_mut(|li| {
        li.timestamp += SEVEN_DAYS_SECS - 1;
    });
    assert_eq!(
        ctx.escrow.try_claim_auto_refund(&ctx.client, &invoice_id),
        Err(Ok(EscrowError::TimelockNotExpired))
    );

    // Advance past deadline.
    env.ledger().with_mut(|li| {
        li.timestamp += 1;
    });

    // Only the funding client can claim the auto-refund.
    assert_eq!(
        ctx.escrow.try_claim_auto_refund(&attacker, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );
    assert_eq!(
        ctx.escrow
            .try_claim_auto_refund(&ctx.freelancer, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );

    // Client claims 100% refund + accrued yield with zero platform fee.
    ctx.escrow.claim_auto_refund(&ctx.client, &invoice_id);

    let refunded = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(refunded.status, InvoiceStatus::Refunded);
    assert_eq!(refunded.yield_shares, 0);

    assert!(token_client.balance(&ctx.client) > principal);
    assert_eq!(token_client.balance(&ctx.treasury), 0);
    assert_eq!(token_client.balance(&ctx.freelancer), 0);
    assert_eq!(token_client.balance(&ctx.escrow_id), 0);
}

#[test]
fn test_dispute_on_delivered_invoice_freezes_auto_release() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);

    let principal = 800 * USDC_SCALE;
    sac_client.mint(&ctx.client, &principal);

    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0x33),
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);
    ctx.escrow
        .submit_delivery(&ctx.freelancer, &invoice_id, &sample_hash(&env, 0x44));

    assert_eq!(
        ctx.escrow.get_invoice(&invoice_id).status,
        InvoiceStatus::Delivered
    );

    // Client raises dispute during the review window.
    ctx.escrow.raise_dispute(&ctx.client, &invoice_id);
    assert_eq!(
        ctx.escrow.get_invoice(&invoice_id).status,
        InvoiceStatus::Disputed
    );

    // Even after the review window expires, auto-release and approve_release are blocked.
    env.ledger().with_mut(|li| {
        li.timestamp += THREE_DAYS_SECS + 100;
    });
    assert_eq!(
        ctx.escrow
            .try_claim_auto_release(&ctx.freelancer, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );
    assert_eq!(
        ctx.escrow.try_approve_release(&ctx.client, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // Arbiter resolves dispute with refund to client.
    ctx.escrow
        .resolve_dispute(&ctx.admin, &invoice_id, &false);
    assert_eq!(
        ctx.escrow.get_invoice(&invoice_id).status,
        InvoiceStatus::Refunded
    );
    assert!(token_client.balance(&ctx.client) > principal);
    assert_eq!(token_client.balance(&ctx.treasury), 0);
}

#[test]
fn test_dispute_path_refund_to_client() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);

    let principal = 500 * USDC_SCALE; // 500 USDC
    sac_client.mint(&ctx.client, &principal);

    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0xCD),
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    // Advance ledger by 30 days while work is in progress.
    env.ledger().with_mut(|li| {
        li.timestamp += THIRTY_DAYS_SECS;
    });

    // Client raises dispute to freeze funds.
    ctx.escrow.raise_dispute(&ctx.client, &invoice_id);
    let disputed = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(disputed.status, InvoiceStatus::Disputed);

    // Normal client release is blocked while disputed.
    assert_eq!(
        ctx.escrow.try_approve_release(&ctx.client, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // Arbiter/admin resolves dispute in favor of client refund.
    ctx.escrow
        .resolve_dispute(&ctx.admin, &invoice_id, &false);

    let refunded = ctx.escrow.get_invoice(&invoice_id);
    assert_eq!(refunded.status, InvoiceStatus::Refunded);
    assert_eq!(refunded.yield_shares, 0);

    // Client receives principal plus any accrued yield; freelancer and treasury receive 0.
    let client_balance = token_client.balance(&ctx.client);
    assert!(client_balance > principal);
    assert_eq!(token_client.balance(&ctx.freelancer), 0);
    assert_eq!(token_client.balance(&ctx.treasury), 0);
    assert_eq!(token_client.balance(&ctx.escrow_id), 0);
}

#[test]
fn test_dispute_path_release_to_freelancer() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let token_client = TokenClient::new(&env, &ctx.token_id);

    let principal = 1_000 * USDC_SCALE;
    sac_client.mint(&ctx.client, &principal);

    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0xEF),
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    // Freelancer raises dispute.
    ctx.escrow.raise_dispute(&ctx.freelancer, &invoice_id);
    assert_eq!(
        ctx.escrow.get_invoice(&invoice_id).status,
        InvoiceStatus::Disputed
    );

    // Admin resolves in favor of freelancer (0 elapsed time -> 0 yield, 1% platform fee).
    ctx.escrow.resolve_dispute(&ctx.admin, &invoice_id, &true);

    assert_eq!(
        ctx.escrow.get_invoice(&invoice_id).status,
        InvoiceStatus::Released
    );
    assert_eq!(token_client.balance(&ctx.treasury), 10 * USDC_SCALE);
    assert_eq!(token_client.balance(&ctx.freelancer), 990 * USDC_SCALE);
}

#[test]
fn test_security_checks_and_access_control() {
    let env = Env::default();
    let ctx = setup_env(&env);

    let sac_client = StellarAssetClient::new(&env, &ctx.token_id);
    let attacker = Address::generate(&env);

    // 1. Reject double initialization.
    assert_eq!(
        ctx.escrow
            .try_initialize(&ctx.admin, &ctx.treasury, &100, &2_000, &ctx.vault_id),
        Err(Ok(EscrowError::AlreadyInitialized))
    );

    // 2. Reject invalid amounts (0 and negative).
    assert_eq!(
        ctx.escrow.try_create_invoice(
            &ctx.freelancer,
            &ctx.token_id,
            &0,
            &sample_hash(&env, 0x01),
            &SEVEN_DAYS_SECS,
            &THREE_DAYS_SECS,
        ),
        Err(Ok(EscrowError::InvalidAmount))
    );
    assert_eq!(
        ctx.escrow.try_create_invoice(
            &ctx.freelancer,
            &ctx.token_id,
            &-500,
            &sample_hash(&env, 0x02),
            &SEVEN_DAYS_SECS,
            &THREE_DAYS_SECS,
        ),
        Err(Ok(EscrowError::InvalidAmount))
    );

    // 3. Reject zero timelock durations.
    assert_eq!(
        ctx.escrow.try_create_invoice(
            &ctx.freelancer,
            &ctx.token_id,
            &(100 * USDC_SCALE),
            &sample_hash(&env, 0x04),
            &0,
            &THREE_DAYS_SECS,
        ),
        Err(Ok(EscrowError::InvalidDuration))
    );
    assert_eq!(
        ctx.escrow.try_create_invoice(
            &ctx.freelancer,
            &ctx.token_id,
            &(100 * USDC_SCALE),
            &sample_hash(&env, 0x05),
            &SEVEN_DAYS_SECS,
            &0,
        ),
        Err(Ok(EscrowError::InvalidDuration))
    );

    // Create and fund a valid invoice.
    let principal = 250 * USDC_SCALE;
    sac_client.mint(&ctx.client, &principal);
    sac_client.mint(&attacker, &principal);

    let invoice_id = ctx.escrow.create_invoice(
        &ctx.freelancer,
        &ctx.token_id,
        &principal,
        &sample_hash(&env, 0x03),
        &SEVEN_DAYS_SECS,
        &THREE_DAYS_SECS,
    );
    ctx.escrow.fund_escrow(&ctx.client, &invoice_id);

    // 4. Reject double funding.
    assert_eq!(
        ctx.escrow.try_fund_escrow(&attacker, &invoice_id),
        Err(Ok(EscrowError::InvalidStatus))
    );

    // 5. Reject unauthorized approve_release (attacker and freelancer).
    assert_eq!(
        ctx.escrow.try_approve_release(&attacker, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );
    assert_eq!(
        ctx.escrow
            .try_approve_release(&ctx.freelancer, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );

    // 6. Reject unauthorized raise_dispute by third party.
    assert_eq!(
        ctx.escrow.try_raise_dispute(&attacker, &invoice_id),
        Err(Ok(EscrowError::Unauthorized))
    );

    // Raise valid dispute, then reject non-admin resolve_dispute.
    ctx.escrow.raise_dispute(&ctx.client, &invoice_id);
    assert_eq!(
        ctx.escrow
            .try_resolve_dispute(&attacker, &invoice_id, &true),
        Err(Ok(EscrowError::Unauthorized))
    );
    assert_eq!(
        ctx.escrow
            .try_resolve_dispute(&ctx.freelancer, &invoice_id, &true),
        Err(Ok(EscrowError::Unauthorized))
    );
}

#[test]
fn test_reject_invalid_fee_bps_on_initialize() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let vault = Address::generate(&env);

    let escrow_id = env.register(EscrowContract, ());
    let escrow = EscrowContractClient::new(&env, &escrow_id);

    // Platform fee > 10% (1,000 bps) must be rejected.
    assert_eq!(
        escrow.try_initialize(&admin, &treasury, &1_500, &2_000, &vault),
        Err(Ok(EscrowError::InvalidFeeBps))
    );

    // Yield fee > 100% (10,000 bps) must be rejected.
    assert_eq!(
        escrow.try_initialize(&admin, &treasury, &100, &10_001, &vault),
        Err(Ok(EscrowError::InvalidFeeBps))
    );
}
