use anchor_lang::{prelude::*, solana_program::keccak};

use spl_account_compression::{
    cpi::{
        accounts::{Initialize as InitTree, Modify, VerifyLeaf},
        append, init_empty_merkle_tree, replace_leaf, verify_leaf,
    },
    program::SplAccountCompression,
    wrap_application_data_v1, Noop,
};

pub mod constant;
pub mod error;
pub mod instructions;
pub mod state;
pub mod utils;
use constant::*;
use error::*;
use instructions::*;
use state::*;
use utils::*;

declare_id!("CX3PSnSX55d31ZfwKN4QHkeU5Xx3BXYRHEF1MstAYYRT");

#[program]
pub mod state_minting {

    use super::*;

    pub fn initialize(
        ctx: Context<Initialize>,
        beckend_authority: Pubkey,
        stages: Vec<Stage>,
    ) -> Result<()> {
        Initialize::process_instruction(ctx, beckend_authority, stages)
    }

    // pub fn set_tree(ctx: Context<SetTree>, max_depth: u32, max_buffer_size: u32) -> Result<()> {
    //     SetTree::process_instruction(ctx, max_depth, max_buffer_size)
    // }

    // pub fn append_users(
    //     ctx: Context<AppendNumUsers>,
    //     users_state: Vec<IncomingUserState>,
    // ) -> Result<()> {
    //     AppendNumUsers::process_instruction(
    //         ctx,
    //         users_state,
    //     )
    // }

    // pub fn append_user(
    //     ctx: Context<AppendNumUsers>,
    //     users_state: IncomingUserState,
    // ) -> Result<()> {
    //     AppendUser::process_instruction(
    //         ctx,
    //         users_state,
    //     )
    // }


    // pub fn claim(
    //     ctx: Context<Claim>,
    //     index: u64,
    //     root: [u8; 32],
    //     user_state: IncomingUserState,
    // ) -> Result<u64> {
    //     Claim::process_instruction(ctx, index, root, user_state)
    //    }

    //    pub fn view_claimable(
    //     ctx: Context<ViewClaim>,
    //     index: u64,
    //     root: [u8; 32],
    //     user_state: IncomingUserState,
    // ) -> Result<u64> {
    //     ViewClaim::process_instruction(ctx, index, root, user_state)
    //    }
}