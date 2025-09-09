use anchor_spl::token::{Token, TokenAccount};

use crate::*;

#[derive(Accounts)]
pub struct ViewClaim<'info> {
    /// CHECK:  The Merkle tree account checked with tree_authority
    #[account()]
    pub merkle_tree: UncheckedAccount<'info>,
    // Merkle tree authority
    #[account(        
        seeds = [merkle_tree.key().as_ref()],
        bump,
    )]
    pub tree_authority: SystemAccount<'info>,
    // Global state
    #[account(
        seeds = [GLOBAL_SEED],
        bump,
        constraint = global_state.beckend_authority == *beckend.key
    )]
    pub global_state: Account<'info, GlobalState>,    
    pub beckend: Signer<'info>,
    // Users account to claim tokens into
    #[account()]
    pub user_token_account: Account<'info, TokenAccount>,
    pub compression_program: Program<'info, SplAccountCompression>,
    pub log_wrapper: Program<'info, Noop>,
    pub clock: Sysvar<'info, Clock>,
    pub token_program: Program<'info, Token>,    
}

impl ViewClaim<'_> {

pub fn process_instruction(
    ctx: Context<Self>,
    index: u64,
    root: [u8; 32],
    user_state: IncomingUserState,        
) -> Result<u64> {  

    // Check accounts bumps
    require!(
        ctx.accounts.global_state.bumps.global_state_bump
            == *ctx.bumps.get("global_state").unwrap(),
        MintingError::WrongGlobalStateAccount
    );
    require!(
        ctx.accounts.global_state.bumps.tree_authority
            == *ctx.bumps.get("tree_authority").unwrap(),
        MintingError::WrongTreeAuthorityAccount
    );    

    //Prepare user stages state to hash in keccak
    let all_stages: Vec<String> =user_state.stages.iter().map(|s|{
        s.index.to_string() + &s.amount.to_string()
    }).collect();       

    // Hash the old User State to generate the corresponding leaf node
    let old_leaf = keccak::hashv(&[
        user_state.claimed.to_string().as_bytes(),
        all_stages.concat().as_bytes(),
        user_state.user.as_ref(),
    ])
    .to_bytes();

    // Get the address of the Merkle tree account
    let merkle_tree = ctx.accounts.merkle_tree.key();

    // The seeds for PDAs signing
    let signers_seeds: &[&[&[u8]]] = &[&[
        merkle_tree.as_ref(), // The address of the Merkle tree account as a seed
        &[*ctx.bumps.get("tree_authority").unwrap()], // The bump seed for the PDA
    ]];

    // Verify the leaf node in the Merkle tree
    let verify_cpi_ctx = CpiContext::new_with_signer(
        ctx.accounts.compression_program.to_account_info(), // The SPL account compression program
        VerifyLeaf {
            merkle_tree: ctx.accounts.merkle_tree.to_account_info(), // The Merkle tree account to be modified
        },
        signers_seeds, // The seeds for PDAs signing
    );
    // Verify or fail
    verify_leaf(verify_cpi_ctx, root, old_leaf, index as u32)?;     

    //Check user token account
    require!(ctx.accounts.user_token_account.owner == user_state.user, MintingError::WrongUserAccount );  

    let claim_amount = get_claimable_amount(ctx.accounts.clock.unix_timestamp,&ctx.accounts.global_state.stages_conditions, &user_state);

    
    Ok(claim_amount)
}    
}

// fn get_stage_unlocked_amount(
//     ctx: &Context<ViewClaim>,
//     user_stage: &UserStage,
//     system_stage: &Stage,
// ) -> u64 {
//     msg!("ctx.accounts.clock.unix_timestamp:{}", ctx.accounts.clock.unix_timestamp);
//     msg!("system_stage.tge_timestamp:{}", system_stage.tge_timestamp);

//     if (ctx.accounts.clock.unix_timestamp as u64) < system_stage.tge_timestamp {
//         msg!("ret 0");
//         return 0;
//     }
//     //TODO CHECKED
//     let stage_tge_amount: u64 = user_stage.amount * system_stage.percent as u64 / 100;

//     msg!("stage_tge_amount:{}", stage_tge_amount);

//     let vesting_start = system_stage.tge_timestamp + system_stage.cliff_duration;
//     msg!("vesting_start:{}", vesting_start);


//     if (ctx.accounts.clock.unix_timestamp as u64) < vesting_start {
//         return stage_tge_amount;
//     }
//     let total_vested_amount = user_stage.amount - stage_tge_amount;

//     msg!("total_vested_amount:{}", total_vested_amount);

//     let elapsed = min(
//         (ctx.accounts.clock.unix_timestamp as u64) - vesting_start,
//         system_stage.vesting_duration,
//     );

//     msg!("elapsed:{}", elapsed);

//     let stage_vested_amount: u64 =
//         elapsed as u64 * total_vested_amount / system_stage.vesting_duration as u64;

//     msg!("stage_vested_amount:{}", stage_vested_amount);

//     msg!("all_amount:{}", stage_tge_amount + stage_vested_amount);

//     stage_tge_amount + stage_vested_amount    
// }

// fn get_unlocked_amount(
//     ctx: &Context<Claim>,
//     user_stage: &Vec<UserStage>,
//     stages: &Vec<Stage>,
// ) -> u64 {
//     let mut amount: u64 = 0;

//     for (i, system_stage) in stages.iter().enumerate() {
//         amount += get_stage_unlocked_amount(ctx, &user_stage[i], system_stage);
//     }

//     msg!("all from stages:{}", amount);

//     amount
// }

// fn get_claimable_amount(
//     ctx: &Context<Claim>,
//     user_state: &IncomingUserState,    
// ) -> u64 {
//     return get_unlocked_amount(ctx, &user_state.stages,&ctx.accounts.global_state.stages_conditions) - user_state.claimed;
// }

