use crate::*;

#[derive(Accounts)]
pub struct AppendNumUsers<'info> {
    /// CHECK:  The Merkle tree account checked in tree_authority constraints
    #[account(mut)]
    pub merkle_tree: UncheckedAccount<'info>,
    // Merkle tree authority
    #[account(
        seeds = [merkle_tree.key().as_ref()],
        bump,
    )]
    pub tree_authority: SystemAccount<'info>,
    // Global state account
    #[account(
        seeds = [GLOBAL_SEED],
        bump,
        constraint = global_state.beckend_authority == *beckend.key
    )]
    pub global_state: Account<'info, GlobalState>,
    /// The beckend account to append users
    #[account(mut)]
    pub beckend: Signer<'info>,
    pub compression_program: Program<'info, SplAccountCompression>,
    pub log_wrapper: Program<'info, Noop>,
}

impl AppendNumUsers<'_> {
    pub fn process_instruction(
        ctx: Context<Self>,
        // num_users: usize,
        users_state: Vec<IncomingUserState>,
    ) -> Result<()> {
        // Check users number not more than BATCH_MAX
        require!(users_state.len() <= BATCH_MAX, MintingError::UsersNumber);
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

        for user in users_state {
            append_user_state(&ctx, user)?;
        }

        Ok(())
    }    
}

fn create_user_state(
    leaf_node: [u8; 32],
    user: Pubkey,
    stages: Vec<UserStage>,
    claimed: u64,
) -> UserState {
    UserState {
        leaf_node,
        user,
        stages,
        claimed,
    }
}

fn append_user_state(ctx: &Context<AppendNumUsers>, state: IncomingUserState) -> Result<()> {
    //Prepare uer stages state to hash in keccak
    let all_stages: Vec<String> =state.stages.iter().map(|s|{
        s.index.to_string() + &s.amount.to_string()
    }).collect();

    // Hash the user State to create a leaf node for the Merkle tree
    let leaf_node =
        keccak::hashv(
            &[state.claimed.to_string().as_bytes(),
                all_stages.concat().as_bytes(),
                state.user.as_ref()])
        .to_bytes();

    // Create a new UsersState instance containing the leaf node, user, stages and claimed amount
    let user_state = create_user_state(
        leaf_node.clone(),
        state.user.clone(),
        state.stages,
        state.claimed,
    );

    // Log the UserState data using the Noop program
    wrap_application_data_v1(user_state.try_to_vec()?, &ctx.accounts.log_wrapper)?;

    // Get the Merkle tree account key (address)
    let merkle_tree = ctx.accounts.merkle_tree.key();

    // The seeds for PDAs signing
    let signers_seeds: &[&[&[u8]]] = &[&[
        merkle_tree.as_ref(), // The address of the Merkle tree account as a seed
        &[*ctx.bumps.get("tree_authority").unwrap()], // The bump seed for the PDA
    ]];

    // Create a CPI (Cross-Program Invocation) context to modify the Merkle tree
    let cpi_ctx = CpiContext::new_with_signer(
        ctx.accounts.compression_program.to_account_info(), // SPL Account Compression program
        Modify {
            authority: ctx.accounts.tree_authority.to_account_info(), // The PDA authority for the Merkle tree
            merkle_tree: ctx.accounts.merkle_tree.to_account_info(), // The Merkle tree account to modify
            noop: ctx.accounts.log_wrapper.to_account_info(), // The Noop program for logging data
        },
        signers_seeds, // Seeds for PDAs with that will sign the transaction
    );

    // Append the leaf node to the Merkle tree using CPI
    append(cpi_ctx, leaf_node)?;

    Ok(())
}
