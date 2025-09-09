use crate::*;

#[error_code]
pub enum MintingError {
    #[msg("The provided stage number is more than needed")]
    StagesNumber,
    #[msg("The provided users number is more than exposed by input")]
    UsersNumber,
    #[msg("The contact has not enouph token amount for claim")]
    InsuficientContractFunds,
    #[msg("Provided wrong global state account")]
    WrongGlobalStateAccount,
    #[msg("Provided wrong tree authority account")]
    WrongTreeAuthorityAccount,
    #[msg("Provided wrong vault token account")]
    WrongVaultTokenAccount,
    #[msg("Provided wrong vault authority account")]    
    WrongVaultAuthorityAccount,
    #[msg("Provided wrong user account")]       
    WrongUserAccount

}