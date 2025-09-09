import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { CompressionMinting } from "../target/types/compression_minting";
import { GLOBAL_SEED, TOKEN_VAULT_SEED, LAMPORTS_PER_SOL, TOKEN_AMOUNT, TRANSFER_TOKEN_AMOUNT, month, MAX_USERS, TOKEN_AUTHORITY_SEED, BATCH_MAX, NUM_STAGES } from "./constant";
import {
  Keypair, PublicKey,
  Transaction,
  sendAndConfirmTransaction,
  ConfirmOptions
} from "@solana/web3.js";
import {
  ValidDepthSizePair,
  createAllocTreeIx,
  SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
  SPL_NOOP_PROGRAM_ID,
  ConcurrentMerkleTreeAccount,
} from "@solana/spl-account-compression";
import { assert, expect } from "chai";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, createTransferInstruction, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {  getReturnLog } from "./utils";
import * as borsh from "borsh";

//const N = BATCH_MAX, tests shows it 4  
const N = 4;


describe("compression_minting", () => {
  // Read the provider from the configured environmnet.
  const provider = anchor.AnchorProvider.env();
  // Configure the client to use the local cluster.
  anchor.setProvider(provider);
  //Read program Idl
  const program = anchor.workspace.CompressionMinting as Program<CompressionMinting>;

  const airdropAmount = 500_000 * LAMPORTS_PER_SOL;
  const confirmOptions: ConfirmOptions = { commitment: "confirmed" };

  //Create reypairs 
  const admin = Keypair.generate();
  const tokenMint = Keypair.generate();
  // Test token Asociated Token Accounts
  let adminAta = null;
  let userAta = null;
  //Token vault for contract
  let contractVault = null;
  // Authority for beckend to use contact methods
  let beckendAuthority = Keypair.generate();

  // Generate a new keypair for the Merkle tree account
  const merkleTree = Keypair.generate();

  // Get MerkleTree params for node number
  const getMaxDepth = (itemCount: number) => {
    if (itemCount === 0) {
      return 0;
    }
    return Math.ceil(Math.log2(itemCount));
  };

  const depth = getMaxDepth(MAX_USERS);
  console.log(`Num users:${MAX_USERS} depth: ${depth}`);

  //Generate stages for TGE and Vesting
  const min = 1 * 1000 * 60;
  //Create stages conditions with some test params 
  const STAGES = [
    { index: 1, tgeTimestamp: new anchor.BN(Date.now() / 1000 - 30 + 0 * min), percent: 3, cliffDuration: new anchor.BN(10), vestingDuration: new anchor.BN(20) },
    { index: 2, tgeTimestamp: new anchor.BN(Date.now() / 1000 - 20 + 0 * min), percent: 3, cliffDuration: new anchor.BN(10), vestingDuration: new anchor.BN(20) },
    { index: 3, tgeTimestamp: new anchor.BN(Date.now() / 1000 - 10 * min), percent: 4, cliffDuration: new anchor.BN(10), vestingDuration: new anchor.BN(20) },
    { index: 4, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 0 * min), percent: 4, cliffDuration: new anchor.BN(10), vestingDuration: new anchor.BN(20) },
    { index: 5, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 5 * min), percent: 5, cliffDuration: new anchor.BN(2 * month), vestingDuration: new anchor.BN(9 * month) },
    { index: 6, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 6 * min), percent: 5, cliffDuration: new anchor.BN(1 * month), vestingDuration: new anchor.BN(9 * month) },
    { index: 7, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 7 * min), percent: 6, cliffDuration: new anchor.BN(1 * month), vestingDuration: new anchor.BN(8 * month) },
    { index: 8, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 8 * min), percent: 6, cliffDuration: new anchor.BN(1 * month), vestingDuration: new anchor.BN(8 * month) },
    { index: 9, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 9 * min), percent: 7, cliffDuration: new anchor.BN(1 * month), vestingDuration: new anchor.BN(8 * month) },
    { index: 10, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 10 * min), percent: 7, cliffDuration: new anchor.BN(0 * month), vestingDuration: new anchor.BN(7 * month) },
    { index: 11, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 11 * min), percent: 8, cliffDuration: new anchor.BN(0 * month), vestingDuration: new anchor.BN(7 * month) },
    { index: 12, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 12 * min), percent: 9, cliffDuration: new anchor.BN(0 * month), vestingDuration: new anchor.BN(7 * month) },
    { index: 13, tgeTimestamp: new anchor.BN(Date.now() / 1000 + 13 * min), percent: 10, cliffDuration: new anchor.BN(0 * month), vestingDuration: new anchor.BN(6 * month) },

  ]
  //Create types to provide stages to contact
  //Inner stage type for array
  type Stage = {
    index: anchor.BN,
    amount: anchor.BN,
  }
  // User state time that is provided to contract
  type User = {
    index: anchor.BN,
    user: PublicKey,
    stages: Stage[],
    claimed: anchor.BN
  }
  //Generate Users array for test
  let usersKP: Keypair[] = [];

  for (let i = 0; i < N; i++) {
    usersKP.push(Keypair.generate());
  }

  //Generate stages array for users state
  let stagesArr: Stage[] = [];

  for (let i = 0; i < NUM_STAGES; i++) {
    stagesArr.push({
      index: new anchor.BN(i + 1),
      amount: new anchor.BN(100)
    });
  }
  //Genearte users state
  let usersState: User[] = [];
  let userIndex = 0;

  for (let key of usersKP) {
    usersState.push({
      index: new anchor.BN(userIndex),
      user: key.publicKey,
      stages: stagesArr,
      claimed: new anchor.BN(0)
    })
  }  

  //Geting first user to claime
  const firstUserIndex = 0;
  let user = usersKP[firstUserIndex];

  //Find PDA for contact state
  const [globalStateAddr, _g] = PublicKey.findProgramAddressSync(
    [Buffer.from(GLOBAL_SEED)],
    program.programId
  );

  // Derive the PDA to use as the tree authority for the Merkle tree account
  const [treeAuthority, _t] = PublicKey.findProgramAddressSync(
    [merkleTree.publicKey.toBuffer()],
    program.programId,
  );

  //Find PDA for contract token vault
  const [vaultPDA, _v] = PublicKey.findProgramAddressSync(
    [Buffer.from(TOKEN_VAULT_SEED)],
    program.programId
  );

  //Find PDA for contract signer
  const [vaultSigner, _s] = PublicKey.findProgramAddressSync(
    [Buffer.from(TOKEN_AUTHORITY_SEED)],
    program.programId
  );

  // Prepare averything to contract init
  before(async () => {
    console.log(`Airdrop ${airdropAmount} lamports to admin`);

    const airdropAdmTx = await provider.connection.requestAirdrop(
      admin.publicKey,
      50 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropAdmTx, "confirmed");

    console.log(`Airdrop ${airdropAmount} lamports to beckend`);
    const airdropBeckTx = await provider.connection.requestAirdrop(
      beckendAuthority.publicKey,
      50 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropBeckTx, "confirmed");

    console.log(`Airdrop ${airdropAmount} lamports to user`);
    const airdropUserTx = await provider.connection.requestAirdrop(
      user.publicKey,
      50 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdropUserTx, "confirmed");

    //Create test Token Mint
    await createMint(
      provider.connection,
      admin, // payer
      admin.publicKey, // mint authority
      null, // freeze authority
      6, // decimals
      tokenMint // address of the mint
    );

    // Create Token ATA for admin to provide tokens to contract vault
    adminAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      admin, //payer
      tokenMint.publicKey,
      admin.publicKey //owner
    );
    // Create token ATA to user to claim
    userAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      user, //payer
      tokenMint.publicKey,
      user.publicKey //owner
    );

    // Mint Tokens to admin
    await mintTo(
      provider.connection,
      admin, //payer
      tokenMint.publicKey,
      adminAta.address,
      admin, //authority
      TOKEN_AMOUNT,
      []
    );
    //Check admin Balance
    const adminBalance = (await provider.connection.getTokenAccountBalance(adminAta.address))
      .value.amount;
    console.log(`Minted Token amount: ${adminBalance} `);
  });


  it("Is initialized!", async () => {
    // Initialize contract state and Vault Token account, beckend account, stages conditions
    const tx = await program.methods
      .initialize(
        beckendAuthority.publicKey,
        STAGES
      )
      .accounts({
        admin: admin.publicKey,
        mint: tokenMint.publicKey,
        globalState: globalStateAddr,
        vaultTokenAccount: vaultPDA,
        vaultAuthority: vaultSigner,
      })
      .signers([admin])
      .rpc();

    const globalStateAccount = await program.account.globalState.fetch(
      globalStateAddr
    );

    assert.isTrue(globalStateAccount.beckendAuthority.equals(beckendAuthority.publicKey));

    const balanceInit = (await provider.connection.getTokenAccountBalance(vaultPDA))
      .value.amount;

    console.log("Token Vault Balance after init", balanceInit);

    // Admin transfers some Tokens to Vault
    const transaction = new Transaction().add(
      createTransferInstruction(
        adminAta.address,
        vaultPDA,
        admin.publicKey,
        TRANSFER_TOKEN_AMOUNT,
      ),
    );

    // Sign transaction, broadcast, and confirm
    await sendAndConfirmTransaction(provider.connection, transaction, [admin]);

    const balanceAfter = (await provider.connection.getTokenAccountBalance(vaultPDA))
      .value.amount;

    console.log("Token Vault Balance after transfer", balanceAfter);
    assert.ok(Number(balanceAfter) == TRANSFER_TOKEN_AMOUNT);
  });

  it("Creates a new minting tree", async () => {

    const maxDepthSizePair: ValidDepthSizePair = {
      maxDepth: 16,
      maxBufferSize: 64,
    };
    const canopyDepth = 0;

    // Instruction to create a new account with the required space for the tree
    const allocTreeIx = await createAllocTreeIx(
      provider.connection,
      merkleTree.publicKey,
      beckendAuthority.publicKey,
      maxDepthSizePair,
      canopyDepth,
    );

    // Instruction to set tree
    const ix = await program.methods
      .setTree(maxDepthSizePair.maxDepth, maxDepthSizePair.maxBufferSize)
      .accounts({
        globalState: globalStateAddr,
        beckend: beckendAuthority.publicKey,
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .instruction();

    const tx = new Transaction().add(
      allocTreeIx,
      ix
    );

    await sendAndConfirmTransaction(provider.connection, tx, [beckendAuthority, merkleTree]);


    // Fetch the Merkle tree account to confirm it’s initialized
    const merkleTreeAccount =
      await ConcurrentMerkleTreeAccount.fromAccountAddress(
        provider.connection,
        merkleTree.publicKey,
      );
    assert(merkleTreeAccount, "Merkle tree should be initialized");
  });

  it("adds users to minting tree", async () => {

    // Instruction to add users to merkle tree
    const txSignature = await program.methods
      .appendUsers(usersState)
      .accounts({
        globalState: globalStateAddr,
        beckend: beckendAuthority.publicKey,
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .signers([beckendAuthority])
      .rpc();


    //TODO: Maybe make deserialization from blockchain to check state logged

  });

  it("Claim users amount", async () => {

    const userBalanceBefore = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceBefore amount: ${userBalanceBefore}`);

    const merkleTreeAccount =
      await ConcurrentMerkleTreeAccount.fromAccountAddress(
        provider.connection,
        merkleTree.publicKey,
      );

    const rootKey = merkleTreeAccount.tree.changeLogs[0].root;
    const root = Array.from(rootKey.toBuffer());

    // Instruction to claim 
    const tx = await program.methods
      .claim(
        usersState[firstUserIndex].index,
        root,
        usersState[firstUserIndex],
      )
      .accounts({
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        globalState: globalStateAddr,
        beckend: beckendAuthority.publicKey,
        vaultTokenAccount: vaultPDA,
        vaultAuthority: vaultSigner,
        userTokenAccount: userAta.address,

        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .signers([beckendAuthority])
      .rpc(confirmOptions);

    let t = await provider.connection.getTransaction(tx, {
      commitment: "confirmed",
    });

    const [_key, _data, buffer] = getReturnLog(t);    

    const reader = new borsh.BinaryReader(buffer);
    const returnedAmount = reader.readU64().toNumber();
    
    console.log("Returned claimed amount: ",returnedAmount )
    

    const userBalanceAfter = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceAfter amount: ${userBalanceAfter}`);

    assert(userBalanceAfter > userBalanceBefore);
    assert(Number(userBalanceAfter) == returnedAmount);
    // Update user state on beckend
    usersState[firstUserIndex].claimed=new anchor.BN(returnedAmount);
  });

  it("User view Claimable Token amount ", async () => {

    const userBalanceBefore = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceBefore amount: ${userBalanceBefore}`);

    const merkleTreeAccount =
      await ConcurrentMerkleTreeAccount.fromAccountAddress(
        provider.connection,
        merkleTree.publicKey,
      );

    const rootKey = merkleTreeAccount.tree.changeLogs[0].root;
    const root = Array.from(rootKey.toBuffer());

    // Instruction to claim the from Tree
    const tx = await program.methods
      .viewClaimable(
        usersState[firstUserIndex].index,
        root,
        usersState[firstUserIndex],
      )
      .accounts({
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        globalState: globalStateAddr,       
        beckend:beckendAuthority.publicKey,
        userTokenAccount: userAta.address,
        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .signers([beckendAuthority])
      .rpc(confirmOptions);

    let t = await provider.connection.getTransaction(tx, {
      commitment: "confirmed",
    });

    const [_key, _data, buffer] = getReturnLog(t);    

    const reader = new borsh.BinaryReader(buffer);
    const returnedClaimableAmount = reader.readU64().toNumber();
    
    console.log("Returned claimable amount: ",returnedClaimableAmount )
    

    const userBalanceAfter = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceAfter amount: ${userBalanceAfter}`);

    assert(userBalanceAfter == userBalanceBefore);
    
  });
});
