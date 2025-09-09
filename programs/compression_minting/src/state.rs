use crate::*;

/**
 * Stores global state of the program
 */
#[account]
#[derive(Default)]
pub struct GlobalState {
    //  admin address of this program
    //pub admin: Pubkey,
    pub token_vault: Pubkey,    
    pub token_authority: Pubkey,
    pub beckend_authority: Pubkey,
    pub bumps: Bumps,
    pub stages_conditions: Vec<Stage>
}

impl GlobalState {
    pub const NUM_STAGES: usize = NUM_STAGES ;     
    pub const SIZE: usize = 8 + //Discriminator
    32 +32 + 32 +// token_vault, token_authority, beckend
    (1 + 1 + 1 + 1)+ //bumps
     4 + (Stage::SIZE) * GlobalState::NUM_STAGES; //Vec + (stage) * num_stages

}

#[derive(AnchorSerialize, AnchorDeserialize, Default, Clone)]
pub struct Bumps {
    pub global_state_bump: u8,
    pub vault_authority: u8,
    pub vault_token_account: u8,
    pub tree_authority: u8
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Stage {
    pub index: u8,
    pub tge_timestamp: u64,
    pub percent: u8,
    pub cliff_duration: u64,
    pub vesting_duration: u64
}

impl Stage {
    pub const SIZE: usize = 1 + 8 + 1 + 8 + 8;
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct UserStage{
    pub index: u8,
    pub amount: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
/// A struct representing a Usr state entry in the Merkle tree 
pub struct UserState {
    /// The leaf node hash generated from the note data.
    pub leaf_node: [u8; 32],
    /// The public key of the user
    pub user: Pubkey,
    /// The stages.
    pub stages: Vec<UserStage>,
    /// Claimed amount
    pub claimed: u64,
}

#[account]
pub struct IncomingUserState {
    /// The index of the user
    pub index: u64,
    /// The public key of the user
    pub user: Pubkey,
    /// The stages.
    pub stages: Vec<UserStage>,
    /// Claimed amount
    pub claimed: u64,
}