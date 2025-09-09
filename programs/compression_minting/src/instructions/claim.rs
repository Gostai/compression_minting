use anchor_spl::token::{transfer, Token, TokenAccount, Transfer};

use crate::*;

#[derive(Accounts)]
pub struct Claim<'info> {
    /// CHECK:  The Merkle tree account checked with tree_authority
    #[account(mut)]
    pub merkle_tree: UncheckedAccount<'info>,
    // Merkle tree authority
    #[account(
        mut,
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
    /// The beckend account.
    #[account(mut)]
    pub beckend: Signer<'info>,
    // Contract vault account
    #[account( 
        mut,      
        seeds = [TOKEN_VAULT_SEED],
        bump
    )]
    pub vault_token_account: Account<'info, TokenAccount>,  
    //Contract vault authority
    #[account(
        seeds = [TOKEN_AUTHORITY_SEED],
        bump
    )]
    vault_authority: SystemAccount<'info>,    
    // Users account to claim tokens into
    #[account(mut)]
    pub user_token_account: Account<'info, TokenAccount>,
    pub compression_program: Program<'info, SplAccountCompression>,
    pub log_wrapper: Program<'info, Noop>,
    pub clock: Sysvar<'info, Clock>,
    pub token_program: Program<'info, Token>,    
}

impl Claim<'_> {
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
        require!(
            ctx.accounts.global_state.bumps.vault_token_account
                == *ctx.bumps.get("vault_token_account").unwrap(),
            MintingError::WrongVaultTokenAccount
        );
        require!(
            ctx.accounts.global_state.bumps.vault_authority
                == *ctx.bumps.get("vault_authority").unwrap(),
            MintingError::WrongVaultAuthorityAccount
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

        if claim_amount == 0 {
            return Ok(0);
        }
        
         //Check that contract have enouph tokens for transfer
         require!(ctx.accounts.vault_token_account.amount >= claim_amount, MintingError::InsuficientContractFunds);

        let new_claimed_amount = user_state.claimed + claim_amount; 

        // Hash the new note to create the new leaf node
        let new_leaf = keccak::hashv(&[
            new_claimed_amount.to_string().as_bytes(),
            all_stages.concat().as_bytes(),
            user_state.user.as_ref(),
        ])
        .to_bytes();

        // Step 7: Create a NoteLog entry for the new note
        let new_user_state = create_user_state(
            new_leaf,
            user_state.user,
            user_state.stages,
            new_claimed_amount,
        );        

        // Log the User state data using the Noop program
        wrap_application_data_v1(new_user_state.try_to_vec()?, &ctx.accounts.log_wrapper)?;

        // Prepare to replace the old leaf node with the new one in the Merkle tree
        let modify_cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.compression_program.to_account_info(), // The SPL account compression program
            Modify {
                authority: ctx.accounts.tree_authority.to_account_info(), // The authority for the Merkle tree, using a PDA
                merkle_tree: ctx.accounts.merkle_tree.to_account_info(), // The Merkle tree account to be modified
                noop: ctx.accounts.log_wrapper.to_account_info(), // The Noop program to log data
            },
            signers_seeds, // The seeds for PDAs signing
        );

        // Replace the old leaf node with the new leaf node in the Merkle tree
         replace_leaf(modify_cpi_ctx, root, old_leaf, new_leaf, index as u32)?;


        // Transfer tokens to user         
        let vault_seeds = &[&TOKEN_AUTHORITY_SEED[..],
            &[ctx.accounts.global_state.bumps.vault_authority]];
        let vault_signer = &[&vault_seeds[..]];
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info().clone(),
            Transfer {
                from: ctx.accounts.vault_token_account.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            vault_signer,
        );
        transfer(cpi_ctx, claim_amount )?;    
        
        Ok(new_claimed_amount)

    }        
}