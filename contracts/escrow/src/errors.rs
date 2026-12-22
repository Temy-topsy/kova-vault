use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum EscrowError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvoiceNotFound = 3,
    InvalidAmount = 4,
    InvalidStatus = 5,
    Unauthorized = 6,
    InvalidFeeBps = 7,
    Overflow = 8,
    InvalidDuration = 9,
    TimelockNotExpired = 10,
}
