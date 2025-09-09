use crate::*;

#[derive(Accounts)]
pub struct SetTree<'info> {
    /// CHECK:  The Merkle tree account.
    #[account(mut)]
    pub merkle_tree: UncheckedAccount<'info>,
    // Merkle tree authority
    #[account(
        mut,
        seeds = [merkle_tree.key().as_ref()],
        bump,
    )]
    pub tree_authority: SystemAccount<'info>,
    #[account(
        mut,
        seeds = [GLOBAL_SEED],
        bump,
        constraint = global_state.beckend_authority == *beckend.key
    )]
    pub global_state: Account<'info, GlobalState>,    
    /// The beckend account account.
    #[account(mut)]
    pub beckend: Signer<'info>,
    pub compression_program: Program<'info, SplAccountCompression>,
    pub log_wrapper: Program<'info, Noop>,
}

impl SetTree<'_> {
    pub fn process_instruction(
        ctx: Context<Self>,
        max_depth: u32,
        max_buffer_size: u32,
     ) -> Result<()> {     
        // Check accounts bumps
        require!(ctx.accounts.global_state.bumps.global_state_bump == *ctx.bumps.get("global_state").unwrap(), MintingError::WrongGlobalStateAccount);              
       
        // Save tree authority bump
        ctx.accounts.global_state.bumps.tree_authority = *ctx.bumps.get("tree_authority").unwrap();

        // Get the address for the Merkle tree account
        let merkle_tree = ctx.accounts.merkle_tree.key();
 
        // The seeds for PDAs signing
        let signers_seeds: &[&[&[u8]]] = &[&[
            merkle_tree.as_ref(), // The Merkle tree account address as the seed
            &[*ctx.bumps.get("tree_authority").unwrap()], // The bump seed for the tree authority PDA
        ]];
 
        // Create a CPI (Cross-Program Invocation) context for initializing the empty Merkle tree.
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.compression_program.to_account_info(),   // The SPL Account Compression program
            InitTree {
                authority: ctx.accounts.tree_authority.to_account_info(),  // PDA authority for the Merkle tree
                merkle_tree: ctx.accounts.merkle_tree.to_account_info(),   // The Merkle tree account
                noop: ctx.accounts.log_wrapper.to_account_info(),          // The Noop program for logging data
            },
            signers_seeds,                                   // The seeds for PDAs signing
        );
 
        // CPI call to initialize an empty Merkle tree with the specified depth and buffer size.
        init_empty_merkle_tree(cpi_ctx, max_depth, max_buffer_size)?;

        Ok(())
    }    
}

